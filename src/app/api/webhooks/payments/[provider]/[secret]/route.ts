import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { readCappedRawBody } from "@/server/http/body";
import { runAfterResponse } from "@/server/http/defer";
import { getClientIp } from "@/server/http/request";
import { rateLimited } from "@/server/http/responses";
import {
  WebhookPayloadError,
  WebhookSignatureError,
} from "@/server/payments/errors";
import { isWebhookProviderEnabled } from "@/server/payments/registry";
import {
  processPaymentEvent,
  recordWebhookEvent,
} from "@/server/payments/webhook-handler";
import { logger } from "@/server/observability/logger";
import { webhookRateLimiter } from "@/server/security/rate-limit";

/**
 * POST /api/webhooks/payments/[provider]/[secret] — notificações de pagamento.
 *
 * Fluxo em duas fases (gateways reais têm timeout de ~5s e DESCARTAM eventos
 * após poucos retries):
 *  1. autentica no provider (mock: HMAC do corpo cru; appmax: [secret] em tempo
 *     constante + app_id/site_id) → grava o evento durável → responde 200 JÁ;
 *  2. o processamento (reconsulta na fonte de verdade + transição) roda depois
 *     da resposta (`after()`), com o sweep como backstop.
 *
 * Respostas: 401 autenticação · 400 payload · 404 provider · 413 corpo gigante ·
 * 429 flood · 200 gravado/duplicado (o provedor NÃO deve re-tentar) ·
 * 500 erro real (o provedor re-tenta).
 */
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;

type RouteContext = { params: Promise<{ provider: string; secret: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  const { provider, secret } = await ctx.params;

  const limit = await webhookRateLimiter.check(`webhook:${getClientIp(req)}`);
  if (!limit.ok) return rateLimited(limit);

  // Em produção o provider mock não é superfície válida (fail-closed, mesmo
  // envelope de provedor desconhecido — ver registry.isWebhookProviderEnabled).
  if (!isWebhookProviderEnabled(provider)) {
    return fail("unknown_provider", "Provedor de pagamento desconhecido.", 404);
  }

  // Teto de corpo aplicado no STREAM (não confia no Content-Length): o endpoint
  // não tem sessão — a autenticação só acontece depois de ler o corpo.
  const rawBody = await readCappedRawBody(req, MAX_BODY_BYTES);
  if (rawBody === null) {
    return fail("payload_too_large", "Corpo do webhook excede o limite.", 413);
  }

  try {
    const recorded = await recordWebhookEvent(provider, rawBody, {
      headers: req.headers,
      pathSecret: secret,
    });

    if (recorded.outcome === "recorded" && recorded.eventId) {
      const eventId = recorded.eventId;
      runAfterResponse(() => processPaymentEvent(eventId));
    }
    return ok({ outcome: recorded.outcome });
  } catch (err) {
    if (
      err instanceof WebhookSignatureError ||
      err instanceof WebhookPayloadError
    ) {
      return fail(err.code, err.message, err.status);
    }
    // Erro real (DB etc.) → 500 → o provedor re-tenta; nada foi confirmado.
    // Via pino (scrub de PII) — nunca console.* em servidor: o `err` de um erro
    // de banco pode carregar parâmetros/PII, e console escapa da redação.
    logger.error({ err, provider }, "webhook: erro ao registrar o evento");
    return fail("webhook_error", "Erro ao processar o webhook.", 500);
  }
}
