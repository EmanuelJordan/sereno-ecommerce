import { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { notifyOrderPaid } from "@/server/email/service";
import { logger } from "@/server/observability/logger";
import {
  getPaymentProvider,
  hasPaymentProvider,
} from "@/server/payments/registry";
import { processPendingPaymentEvents } from "@/server/payments/webhook-handler";
import { markOrderPaid } from "@/server/services/order.service";

/**
 * Rotinas de manutenção (varredura periódica) — pensadas para um cron na VPS
 * batendo em `POST /api/cron/sweep`.
 *
 *  1. Eventos de webhook gravados e nunca processados → reprocessados (backstop
 *     da fase B; o gateway descarta retries após algumas horas).
 *  2. Pedidos PENDING_PAYMENT vencidos → RECONCILIADOS com o gateway antes de
 *     qualquer cancelamento: se o gateway diz PAGO (webhook perdido), o pedido
 *     vira PAID pelo caminho único (`markOrderPaid`); se a consulta falha, o
 *     pedido é PULADO nesta rodada (nunca cancelar às cegas — fail-safe); só
 *     então os demais são cancelados. Estoque NÃO é reservado no checkout,
 *     então cancelar não repõe nada — só encerra o pedido.
 *  3. Carrinhos de convidado abandonados → apagados. Cada `add` sem cookie cria
 *     uma linha `Cart`; sem limpeza elas se acumulam. Só convidado (userId
 *     nulo); o carrinho do usuário logado é durável (segue a conta).
 */

// Um pix/boleto vence bem antes disso; 3 dias dá folga a webhooks atrasados.
const PENDING_ORDER_TTL_DAYS = 3;
// Carrinho de convidado sem toque por 30 dias é abandono.
const GUEST_CART_TTL_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PendingOrderSweepResult {
  canceledOrders: number;
  /** Pedidos que o gateway confirmou como pagos durante a varredura. */
  reconciledPaidOrders: number;
  /** Pedidos pulados porque a consulta ao gateway falhou (ficam p/ a próxima). */
  skippedOrders: number;
}

export interface SweepResult extends PendingOrderSweepResult {
  processedPaymentEvents: number;
  deletedGuestCarts: number;
}

/**
 * Seam de teste/injeção: consulta o status de uma cobrança no gateway.
 * `null` = provedor desconhecido/sem consulta possível (segue o fluxo padrão).
 */
export interface SweepDeps {
  getStatus(provider: string, externalId: string): Promise<PaymentStatus | null>;
}

const defaultDeps: SweepDeps = {
  async getStatus(provider, externalId) {
    if (!hasPaymentProvider(provider)) return null;
    return getPaymentProvider(provider).getChargeStatus(externalId);
  },
};

/**
 * Reconciliação + cancelamento de pedidos PENDING_PAYMENT vencidos.
 *
 * Regras de segurança (integridade financeira):
 *  - Consulta ao gateway ANTES de cancelar; erro na consulta ⇒ pula o pedido
 *    (nunca cancela às cegas — pode ser um pedido pago com webhook perdido).
 *  - Só confirma pagamento com PAID explícito, e mesmo assim via `markOrderPaid`
 *    (claim atômico, idempotente — corrida com webhook não paga em dobro).
 *  - O cancelamento usa CLAIM ATÔMICO (`updateMany where status=PENDING_PAYMENT`):
 *    se um webhook confirmar no intervalo entre listar e cancelar, o claim afeta
 *    0 linhas e o pedido pago é preservado.
 */
export async function sweepExpiredPendingOrders(opts?: {
  now?: Date;
  olderThanDays?: number;
  deps?: SweepDeps;
}): Promise<PendingOrderSweepResult> {
  const now = opts?.now ?? new Date();
  const days = opts?.olderThanDays ?? PENDING_ORDER_TTL_DAYS;
  const deps = opts?.deps ?? defaultDeps;
  const cutoff = new Date(now.getTime() - days * DAY_MS);

  const stale = await db.order.findMany({
    where: { status: OrderStatus.PENDING_PAYMENT, placedAt: { lt: cutoff } },
    select: {
      id: true,
      orderNumber: true,
      payments: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, provider: true, externalId: true },
      },
    },
  });

  const result: PendingOrderSweepResult = {
    canceledOrders: 0,
    reconciledPaidOrders: 0,
    skippedOrders: 0,
  };

  for (const order of stale) {
    const payment = order.payments[0];

    // ── Reconciliação: o gateway conhece essa cobrança? ─────────────────────
    let gatewayStatus: PaymentStatus | null = null;
    let consulted = false;
    if (payment?.externalId) {
      try {
        gatewayStatus = await deps.getStatus(payment.provider, payment.externalId);
        consulted = gatewayStatus !== null;
      } catch (err) {
        // Fail-safe: sem resposta confiável, NÃO cancelamos — pode ser um
        // pedido pago cujo webhook se perdeu. Fica para a próxima varredura.
        logger.warn(
          { err, orderNumber: order.orderNumber, provider: payment.provider },
          "sweep: consulta ao gateway falhou — pedido pulado nesta rodada",
        );
        result.skippedOrders++;
        continue;
      }
    }

    if (gatewayStatus === PaymentStatus.PAID && payment) {
      // Webhook perdido: confirma pelo caminho ÚNICO (idempotente, claim
      // atômico, baixa de estoque, cupom) — espelho da fase B do webhook.
      const paid = await db.$transaction((tx) =>
        markOrderPaid(tx, { orderId: order.id, paymentId: payment.id }),
      );
      if (paid.newlyPaid) {
        logger.info(
          { orderNumber: order.orderNumber },
          "sweep: pedido reconciliado como PAGO (webhook perdido)",
        );
        await notifyOrderPaid(order.id);
      }
      result.reconciledPaidOrders++;
      continue;
    }

    // ── Cancelamento (comportamento original, com claim atômico) ────────────
    const failedAtGateway = gatewayStatus === PaymentStatus.FAILED;
    const didCancel = await db.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
        data: { status: OrderStatus.CANCELED, canceledAt: now },
      });
      if (claim.count === 0) return false; // pago/alterado no meio → preserva

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.PENDING_PAYMENT,
          toStatus: OrderStatus.CANCELED,
          note: consulted
            ? "Cancelado automaticamente: pagamento não confirmado no prazo (reconciliado com o gateway)."
            : "Cancelado automaticamente: pagamento não confirmado no prazo.",
        },
      });
      // Pagamentos ainda pendentes → EXPIRED (ou FAILED se o gateway o disse).
      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentStatus.PENDING },
        data: {
          status: failedAtGateway ? PaymentStatus.FAILED : PaymentStatus.EXPIRED,
        },
      });
      return true;
    });
    if (didCancel) result.canceledOrders++;
  }
  return result;
}

/**
 * Apaga carrinhos de CONVIDADO (userId nulo) inativos há `olderThanDays`.
 *
 * IMPORTANTE: `Cart.updatedAt` NÃO é tocado quando um item muda (add/update/remove
 * escrevem só `CartItem`), então ele sozinho não mede inatividade — usá-lo
 * apagaria o carrinho de quem está comprando ativamente. Medimos a atividade real:
 * o carrinho só é apagado se ele PRÓPRIO está velho E não tem NENHUM item recente.
 * Carrinho vazio e velho (sem itens) também cai (o `none` é verdadeiro no conjunto
 * vazio). CartItem tem onDelete: Cascade → some junto com o carrinho.
 */
export async function sweepAbandonedGuestCarts(opts?: {
  now?: Date;
  olderThanDays?: number;
}): Promise<number> {
  const now = opts?.now ?? new Date();
  const days = opts?.olderThanDays ?? GUEST_CART_TTL_DAYS;
  const cutoff = new Date(now.getTime() - days * DAY_MS);

  const res = await db.cart.deleteMany({
    where: {
      userId: null,
      updatedAt: { lt: cutoff },
      items: { none: { updatedAt: { gte: cutoff } } },
    },
  });
  return res.count;
}

/** Roda todas as varreduras e devolve o resumo (logado para observabilidade). */
export async function runSweep(now?: Date): Promise<SweepResult> {
  // Backstop da fase B ANTES da reconciliação: um evento gravado e não
  // processado pode confirmar o pedido localmente sem gastar consulta externa.
  const processedPaymentEvents = await processPendingPaymentEvents({ now });
  const pending = await sweepExpiredPendingOrders({ now });
  const deletedGuestCarts = await sweepAbandonedGuestCarts({ now });
  const result: SweepResult = {
    processedPaymentEvents,
    ...pending,
    deletedGuestCarts,
  };
  logger.info(result, "manutenção: sweep concluído");
  return result;
}
