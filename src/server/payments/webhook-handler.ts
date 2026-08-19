import { Prisma } from "@/generated/prisma/client";
import { PaymentStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { notifyOrderPaid } from "@/server/email/service";
import { logger } from "@/server/observability/logger";
import {
  markOrderPaid,
  markOrderPaymentFailed,
} from "@/server/services/order.service";
import { WebhookPayloadError } from "./errors";
import { getPaymentProvider } from "./registry";
import type { WebhookContext } from "./types";

/**
 * Webhook de pagamento em DUAS FASES — a superfície de maior risco.
 *
 * Gateways reais (Appmax) exigem resposta em <5s e re-tentam poucas vezes antes
 * de DESCARTAR o evento para sempre. Por isso o fluxo é:
 *
 *  FASE A — `recordWebhookEvent` (dentro do ciclo da resposta): autentica a
 *  requisição no provider (HMAC do mock / segredo de path + app_id da Appmax),
 *  valida o payload e PERSISTE o evento com `processedAt: null`. Rápido e
 *  durável: mesmo que o processo caia depois do 200, o evento não se perde.
 *
 *  FASE B — `processPaymentEvent` (fora do ciclo da resposta; disparada por
 *  `after()` na rota e re-tentada pelo sweep): confirma o evento na FONTE DE
 *  VERDADE quando o provider implementa `confirmWebhookEvent` (o corpo do
 *  webhook é gatilho, nunca verdade), e aplica a transição pelo MESMO
 *  `markOrderPaid`/`markOrderPaymentFailed` do cartão síncrono.
 *
 * Idempotência em três camadas: unique `(provider, externalEventId)` no INSERT
 * da fase A (corrida → P2002 → duplicata); claim atômico da máquina de estados
 * na fase B (reprocessar é no-op); `processedAt` como marcador de conclusão.
 */

export type WebhookOutcome =
  | "recorded"
  | "processed"
  | "duplicate"
  | "ignored";

export interface RecordWebhookResult {
  outcome: "recorded" | "duplicate";
  eventId?: string;
}

export interface ProcessWebhookResult {
  outcome: WebhookOutcome;
  orderId?: string;
  newlyPaid: boolean;
}

/**
 * FASE A. Lança `WebhookSignatureError` (401) / `WebhookPayloadError` (400) —
 * nesses casos NADA é gravado. Replay legítimo → `{ outcome: "duplicate" }`.
 */
export async function recordWebhookEvent(
  providerName: string,
  rawBody: string,
  ctx: WebhookContext,
): Promise<RecordWebhookResult> {
  const provider = getPaymentProvider(providerName);

  // Autenticação ANTES de qualquer efeito. Falhou → 401, banco intocado.
  await provider.verifyWebhook(rawBody, ctx);

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new WebhookPayloadError("Corpo do webhook não é JSON válido.");
  }

  // Normaliza (e valida o shape) antes de gravar — payload inválido → 400.
  const event = provider.parseWebhookPayload(payload);

  // Caminho rápido: evento já visto → replay é sucesso (nada a fazer).
  const seen = await db.paymentEvent.findUnique({
    where: {
      provider_externalEventId: {
        provider: providerName,
        externalEventId: event.externalEventId,
      },
    },
    select: { id: true },
  });
  if (seen) return { outcome: "duplicate" };

  try {
    const created = await db.paymentEvent.create({
      data: {
        provider: providerName,
        externalEventId: event.externalEventId,
        type: event.type,
        payload: event.raw as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return { outcome: "recorded", eventId: created.id };
  } catch (err) {
    // Corrida: outra requisição inseriu o mesmo evento primeiro → duplicata.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return { outcome: "duplicate" };
    }
    throw err;
  }
}

/**
 * FASE B. Reprocessável: se falhar, `processedAt` permanece null e o sweep
 * re-tenta. Concorrência (after() + sweep) é inofensiva — o claim atômico de
 * `markOrderPaid` garante um único `newlyPaid` (e um único e-mail).
 */
export async function processPaymentEvent(
  eventId: string,
): Promise<ProcessWebhookResult> {
  const stored = await db.paymentEvent.findUnique({
    where: { id: eventId },
    select: { id: true, provider: true, payload: true, processedAt: true },
  });
  if (!stored) return { outcome: "ignored", newlyPaid: false };
  if (stored.processedAt) return { outcome: "duplicate", newlyPaid: false };

  const provider = getPaymentProvider(stored.provider);

  let event;
  try {
    event = provider.parseWebhookPayload(stored.payload);
  } catch (err) {
    // O payload foi validado na fase A; falhar aqui é anomalia (ex.: mudança de
    // parser entre deploys). Marca processado para não re-tentar para sempre.
    logger.error(
      { err, eventId, provider: stored.provider },
      "webhook: payload persistido inválido ao reprocessar",
    );
    await db.paymentEvent.update({
      where: { id: eventId },
      data: { processedAt: new Date() },
    });
    return { outcome: "ignored", newlyPaid: false };
  }

  // Fonte de verdade: com `confirmWebhookEvent`, o status do corpo é apenas
  // gatilho — quem decide é a reconsulta autenticada na API do provedor.
  let effectiveStatus: PaymentStatus | null = event.status;
  if (provider.confirmWebhookEvent) {
    effectiveStatus = await provider.confirmWebhookEvent(event);
  }

  const result = await db.$transaction(
    async (tx): Promise<ProcessWebhookResult> => {
      const payment = await tx.payment.findUnique({
        where: {
          provider_externalId: {
            provider: stored.provider,
            externalId: event.externalId,
          },
        },
        select: { id: true, orderId: true },
      });

      if (!payment || effectiveStatus === null) {
        // Cobrança desconhecida ou confirmação negada: registra como processado
        // e ignora (não força retry infinito por evento sem par/sem transição).
        await tx.paymentEvent.update({
          where: { id: eventId },
          data: { paymentId: payment?.id ?? null, processedAt: new Date() },
        });
        return { outcome: "ignored", newlyPaid: false };
      }

      let newlyPaid = false;
      let orderId: string | undefined = payment.orderId;

      if (effectiveStatus === PaymentStatus.PAID) {
        const paid = await markOrderPaid(tx, {
          orderId: payment.orderId,
          paymentId: payment.id,
        });
        newlyPaid = paid.newlyPaid;
      } else if (
        effectiveStatus === PaymentStatus.FAILED ||
        effectiveStatus === PaymentStatus.EXPIRED
      ) {
        await markOrderPaymentFailed(tx, {
          orderId: payment.orderId,
          paymentId: payment.id,
          reason:
            effectiveStatus === PaymentStatus.EXPIRED
              ? "Cobrança expirada sem pagamento."
              : "Pagamento não aprovado.",
          paymentStatus: effectiveStatus,
        });
      } else {
        // Outros status (ex.: REFUNDED) não têm ação automática; o evento fica
        // registrado como processado.
        orderId = undefined;
      }

      await tx.paymentEvent.update({
        where: { id: eventId },
        data: { paymentId: payment.id, processedAt: new Date() },
      });

      return { outcome: "processed", orderId, newlyPaid };
    },
  );

  // Notificação pós-commit (cliente + logística) — best-effort, só na transição
  // para PAID. `notifyOrderPaid` isola e loga cada falha; nunca lança.
  if (result.newlyPaid && result.orderId) {
    await notifyOrderPaid(result.orderId);
  }
  return result;
}

/**
 * Backstop da fase B: reprocessa eventos gravados e nunca concluídos (o
 * `after()` pode não rodar se o processo cair logo após o 200; a Appmax
 * DESCARTA eventos após ~6,5h de retries — este é o nosso seguro). Serial de
 * propósito: reconsultas respeitam o rate limit do gateway. Chamado pelo sweep
 * e, nos testes, explicitamente (hook determinístico).
 */
export async function processPendingPaymentEvents(opts?: {
  olderThanMinutes?: number;
  now?: Date;
}): Promise<number> {
  const olderThanMinutes = opts?.olderThanMinutes ?? 0;
  const now = opts?.now ?? new Date();
  const cutoff = new Date(now.getTime() - olderThanMinutes * 60 * 1000);

  const pending = await db.paymentEvent.findMany({
    where: { processedAt: null, createdAt: { lt: cutoff } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  let processed = 0;
  for (const event of pending) {
    try {
      await processPaymentEvent(event.id);
      processed += 1;
    } catch (err) {
      // Falha isolada não derruba a varredura; o evento continua pendente e a
      // próxima rodada re-tenta.
      logger.error({ err, eventId: event.id }, "webhook: falha ao reprocessar evento");
    }
  }
  return processed;
}

/**
 * Conveniência: fases A+B em sequência, no mesmo ciclo. Uso: rota de simulação
 * em dev e testes que querem o efeito completo numa chamada.
 */
export async function processWebhook(
  providerName: string,
  rawBody: string,
  ctx: WebhookContext,
): Promise<ProcessWebhookResult> {
  const recorded = await recordWebhookEvent(providerName, rawBody, ctx);
  if (recorded.outcome === "duplicate" || !recorded.eventId) {
    return { outcome: "duplicate", newlyPaid: false };
  }
  return processPaymentEvent(recorded.eventId);
}
