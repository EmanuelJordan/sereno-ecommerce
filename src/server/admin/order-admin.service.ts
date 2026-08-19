import { Prisma } from "@/generated/prisma/client";
import {
  OrderStatus,
  PaymentStatus,
  StockMovementReason,
} from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { sendOrderShippedEmail } from "@/server/email/service";
import { logger } from "@/server/observability/logger";
import { getPaymentProvider, hasPaymentProvider } from "@/server/payments/registry";
import { adjustStockTx } from "@/server/services/inventory.service";
import { ORDER_NOT_FOUND, INVALID_TRANSITION } from "@/server/services/order.errors";
import { canTransition } from "@/server/services/order.state";
import { writeAudit } from "./audit";
import type { AdminActor } from "./context";
import { MANUAL_STATUS_FORBIDDEN, ORDER_NOT_SHIPPABLE } from "./errors";
import type {
  AdminOrderListItem,
  AdminOrderView,
  LogisticsQueue,
  LogisticsQueueItem,
} from "./dto";
import type { OrderShipInput, OrderTransitionInput } from "./schemas";

/**
 * Gestão de pedidos do admin (Fase 6): listagem, detalhe, transição de status
 * (guardada pela máquina de estados + auditada) e despacho (tracking).
 *
 * Regras centrais:
 *  - A transição usa a MESMA guarda `canTransition` da máquina de estados, com um
 *    CLAIM ATÔMICO (`updateMany where status = <atual>`) que serializa contra uma
 *    confirmação de pagamento concorrente (webhook) — o `findUnique` não é lock.
 *  - PAID e SHIPPED NÃO são alvos manuais: a confirmação de pagamento tem seu
 *    caminho próprio (baixa de estoque) e o envio exige tracking (endpoint ship).
 *  - Cancelar/estornar um pedido que já baixou estoque REPÕE exatamente o que foi
 *    baixado — revertendo os movimentos SALE do ledger (trata o caso de oversell/
 *    needsAttention, em que nem todo item foi decrementado).
 */

// Estados em que o estoque JÁ foi decrementado e a mercadoria PODE voltar à
// prateleira num cancelamento/estorno. EXTRAVIADO fica de fora de propósito: o
// pacote sumiu no transporte, não há o que repor.
const STOCK_DECREMENTED: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
]);

// Estados em que o DINHEIRO já foi capturado. É STOCK_DECREMENTED + EXTRAVIADO:
// um pacote extraviado foi pago e postado, logo estornar a partir dele devolve o
// dinheiro ao cliente — só que SEM repor estoque (a mercadoria não volta).
const MONEY_CAPTURED: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
  OrderStatus.EXTRAVIADO,
]);

const ORDER_ADMIN_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  email: true,
  customerName: true,
  subtotalCents: true,
  discountCents: true,
  shippingCents: true,
  totalCents: true,
  couponCode: true,
  shippingMethod: true,
  shippingCarrier: true,
  trackingCode: true,
  needsAttention: true,
  placedAt: true,
  paidAt: true,
  shipDeadlineAt: true,
  shippedAt: true,
  canceledAt: true,
  shippingAddress: true,
  items: {
    orderBy: { createdAt: "asc" },
    select: {
      productName: true,
      variantName: true,
      sku: true,
      unitPriceCents: true,
      quantity: true,
      totalCents: true,
    },
  },
  payments: {
    orderBy: { createdAt: "desc" },
    select: {
      method: true,
      status: true,
      installments: true,
      amountCents: true,
      externalId: true,
      cardBrand: true,
      cardLast4: true,
      failureReason: true,
      createdAt: true,
    },
  },
  statusHistory: {
    orderBy: { createdAt: "asc" },
    select: {
      fromStatus: true,
      toStatus: true,
      note: true,
      createdAt: true,
      createdByUser: { select: { email: true } },
    },
  },
} satisfies Prisma.OrderSelect;

type OrderAdminRow = Prisma.OrderGetPayload<{ select: typeof ORDER_ADMIN_SELECT }>;

function toAdminOrderView(o: OrderAdminRow): AdminOrderView {
  return {
    orderNumber: o.orderNumber,
    status: o.status,
    email: o.email,
    customerName: o.customerName,
    totalCents: o.totalCents,
    needsAttention: o.needsAttention,
    placedAt: o.placedAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    shipDeadlineAt: o.shipDeadlineAt?.toISOString() ?? null,
    subtotalCents: o.subtotalCents,
    discountCents: o.discountCents,
    shippingCents: o.shippingCents,
    couponCode: o.couponCode,
    shippingMethod: o.shippingMethod,
    shippingCarrier: o.shippingCarrier,
    trackingCode: o.trackingCode,
    shippedAt: o.shippedAt?.toISOString() ?? null,
    canceledAt: o.canceledAt?.toISOString() ?? null,
    shippingAddress: o.shippingAddress,
    items: o.items,
    payments: o.payments.map((p) => ({
      method: p.method,
      status: p.status,
      installments: p.installments,
      amountCents: p.amountCents,
      externalId: p.externalId,
      cardBrand: p.cardBrand,
      cardLast4: p.cardLast4,
      failureReason: p.failureReason,
      createdAt: p.createdAt.toISOString(),
    })),
    history: o.statusHistory.map((h) => ({
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      note: h.note,
      createdAt: h.createdAt.toISOString(),
      actorEmail: h.createdByUser?.email ?? null,
    })),
  };
}

// ── Leitura ───────────────────────────────────────────────────────────────────
export interface OrderListFilter {
  status?: OrderStatus;
  needsAttention?: boolean;
  page?: number;
  pageSize?: number;
}

export interface OrderListResult {
  orders: AdminOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listAdminOrders(
  filter: OrderListFilter = {},
): Promise<OrderListResult> {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));

  const where: Prisma.OrderWhereInput = {
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.needsAttention !== undefined
      ? { needsAttention: filter.needsAttention }
      : {}),
  };

  const [rows, total] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: { placedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        orderNumber: true,
        status: true,
        email: true,
        customerName: true,
        totalCents: true,
        needsAttention: true,
        placedAt: true,
        paidAt: true,
        shipDeadlineAt: true,
      },
    }),
    db.order.count({ where }),
  ]);

  return {
    orders: rows.map((o) => ({
      orderNumber: o.orderNumber,
      status: o.status,
      email: o.email,
      customerName: o.customerName,
      totalCents: o.totalCents,
      needsAttention: o.needsAttention,
      placedAt: o.placedAt.toISOString(),
      paidAt: o.paidAt?.toISOString() ?? null,
      shipDeadlineAt: o.shipDeadlineAt?.toISOString() ?? null,
    })),
    total,
    page,
    pageSize,
  };
}

export async function getAdminOrder(orderNumber: string): Promise<AdminOrderView> {
  const order = await db.order.findUnique({
    where: { orderNumber },
    select: ORDER_ADMIN_SELECT,
  });
  if (!order) throw ORDER_NOT_FOUND;
  return toAdminOrderView(order);
}

// ── Fila de logística ─────────────────────────────────────────────────────────
const LOGISTICS_SELECT = {
  orderNumber: true,
  status: true,
  customerName: true,
  email: true,
  paidAt: true,
  shipDeadlineAt: true,
  shippedAt: true,
  shippingCarrier: true,
  trackingCode: true,
  items: {
    orderBy: { createdAt: "asc" },
    select: { productName: true, variantName: true, quantity: true },
  },
} satisfies Prisma.OrderSelect;

function toLogisticsItem(
  o: Prisma.OrderGetPayload<{ select: typeof LOGISTICS_SELECT }>,
): LogisticsQueueItem {
  return {
    orderNumber: o.orderNumber,
    status: o.status,
    customerName: o.customerName,
    email: o.email,
    paidAt: o.paidAt?.toISOString() ?? null,
    shipDeadlineAt: o.shipDeadlineAt?.toISOString() ?? null,
    shippedAt: o.shippedAt?.toISOString() ?? null,
    shippingCarrier: o.shippingCarrier,
    trackingCode: o.trackingCode,
    items: o.items,
  };
}

/**
 * Fila de logística: os pedidos que exigem ação de envio. `toPost` (pagos, ainda
 * não postados) vem ordenado pelo PRAZO de postagem — mais urgentes primeiro, sem
 * prazo ao fim; `inTransit` (postados) pelos mais antigos a caminho. Só leitura.
 */
export async function listLogisticsQueue(): Promise<LogisticsQueue> {
  const [toPost, inTransit] = await Promise.all([
    db.order.findMany({
      where: { status: { in: [OrderStatus.PAID, OrderStatus.PROCESSING] } },
      orderBy: [
        { shipDeadlineAt: { sort: "asc", nulls: "last" } },
        { paidAt: "asc" },
      ],
      select: LOGISTICS_SELECT,
    }),
    db.order.findMany({
      where: { status: OrderStatus.SHIPPED },
      orderBy: { shippedAt: "asc" },
      select: LOGISTICS_SELECT,
    }),
  ]);
  return {
    toPost: toPost.map(toLogisticsItem),
    inTransit: inTransit.map(toLogisticsItem),
  };
}

// ── Transição de status ───────────────────────────────────────────────────────
/** Repõe no estoque exatamente o que foi baixado por este pedido (reverte os SALE). */
async function restockFromSales(
  tx: Prisma.TransactionClient,
  orderId: string,
  actorUserId: string,
  reason: StockMovementReason,
): Promise<void> {
  const sales = await tx.stockMovement.findMany({
    where: { orderId, reason: StockMovementReason.SALE },
    select: { variantId: true, delta: true },
  });
  for (const s of sales) {
    // delta de SALE é negativo; repor é o simétrico positivo. A variação pode ter
    // sido removida do catálogo — pula (não há saldo a repor).
    const variant = await tx.productVariant.findUnique({
      where: { id: s.variantId },
      select: { id: true },
    });
    if (!variant) continue;
    await adjustStockTx(tx, {
      variantId: s.variantId,
      delta: -s.delta,
      reason,
      orderId,
      createdByUserId: actorUserId,
      note: `Reposição por ${reason === StockMovementReason.RETURN ? "estorno" : "cancelamento"} do pedido.`,
    });
  }
}

export async function adminTransitionOrder(
  actor: AdminActor,
  orderNumber: string,
  input: OrderTransitionInput,
): Promise<AdminOrderView> {
  // PAID e SHIPPED têm caminhos próprios (pagamento / ship) e não são alvos manuais.
  if (input.to === OrderStatus.PAID || input.to === OrderStatus.SHIPPED) {
    throw MANUAL_STATUS_FORBIDDEN;
  }

  const order = await db.order.findUnique({
    where: { orderNumber },
    select: { id: true, status: true, payments: { select: { id: true, provider: true, externalId: true, status: true } } },
  });
  if (!order) throw ORDER_NOT_FOUND;
  if (!canTransition(order.status, input.to)) throw INVALID_TRANSITION;

  const fromStatus = order.status;
  const isCancel = input.to === OrderStatus.CANCELED;
  const isRefund = input.to === OrderStatus.REFUNDED;
  const wantsReversal = isCancel || isRefund;
  // Desfazer uma venda tem DUAS pernas independentes (cancelar um pago sem estornar
  // deixaria o dinheiro retido no pedido morto → cancelar-após-pago = estorno):
  //  - `restock`: repõe estoque, só quando a mercadoria pode voltar (não em extravio).
  //  - `refundMoney`: devolve o dinheiro, sempre que sai de um estado que já capturou
  //    pagamento — INCLUSIVE EXTRAVIADO (pacote perdido, pago, sem estoque a repor).
  // Para todo estado atual (não-EXTRAVIADO) as duas pernas coincidem → comportamento
  // idêntico ao de antes; o único caminho novo é EXTRAVIADO→REFUNDED.
  const restock = STOCK_DECREMENTED.has(fromStatus) && wantsReversal;
  const refundMoney = MONEY_CAPTURED.has(fromStatus) && wantsReversal;

  await db.$transaction(async (tx) => {
    // CLAIM ATÔMICO: serializa contra uma confirmação de pagamento concorrente.
    const claim = await tx.order.updateMany({
      where: { id: order.id, status: fromStatus },
      data: {
        status: input.to,
        ...(isCancel ? { canceledAt: new Date() } : {}),
      },
    });
    if (claim.count === 0) {
      // O status mudou sob nós (ex.: webhook confirmou o pagamento) — a transição
      // pré-validada não vale mais. Aborta como transição inválida.
      throw INVALID_TRANSITION;
    }

    if (restock) {
      await restockFromSales(
        tx,
        order.id,
        actor.userId,
        isRefund ? StockMovementReason.RETURN : StockMovementReason.CANCELLATION,
      );
    }

    if (refundMoney) {
      // Marca os pagamentos pagos como estornados (o efeito no gateway é pós-commit).
      // Vale para REFUNDED, CANCELED-após-pago e o estorno de um pedido EXTRAVIADO.
      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentStatus.PAID },
        data: { status: PaymentStatus.REFUNDED },
      });
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus,
        toStatus: input.to,
        note: input.note ?? null,
        createdByUserId: actor.userId,
      },
    });

    await writeAudit(tx, actor, {
      action: `order.${input.to.toLowerCase()}`,
      entityType: "Order",
      entityId: order.id,
      metadata: {
        orderNumber,
        from: fromStatus,
        to: input.to,
        restocked: restock,
        refundedPayment: refundMoney,
      },
    });
  });

  // Estorno no gateway — pós-commit, best-effort, sempre que houve devolução de
  // dinheiro (cancelamento/estorno de pedido pago, ou estorno de um extraviado). O
  // mock é no-op; um gateway real pode falhar → sinaliza needsAttention para
  // reconciliação manual (nunca some silenciosamente). Não desfaz o estado gravado.
  if (refundMoney) {
    const paid = order.payments.find(
      (p) => p.status === PaymentStatus.PAID && p.externalId,
    );
    if (paid?.externalId && hasPaymentProvider(paid.provider)) {
      try {
        await getPaymentProvider(paid.provider).refund(paid.externalId);
      } catch (err) {
        logger.error({ err, orderNumber }, "admin: estorno no gateway falhou");
        // Sinaliza para reconciliação manual E deixa rastro na auditoria (na mesma
        // transação) — é a única mutação de estado da fase que não parte de um
        // campo editado pelo admin, mas ainda assim precisa aparecer no log.
        await db.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: order.id },
            data: { needsAttention: true },
          });
          await writeAudit(tx, actor, {
            action: "order.refund_gateway_failed",
            entityType: "Order",
            entityId: order.id,
            metadata: { orderNumber, provider: paid.provider },
          });
        });
      }
    }
  }

  return getAdminOrder(orderNumber);
}

// ── Despacho (ship) ─────────────────────────────────────────────────────────
export async function shipOrder(
  actor: AdminActor,
  orderNumber: string,
  input: OrderShipInput,
): Promise<AdminOrderView> {
  const order = await db.order.findUnique({
    where: { orderNumber },
    select: { id: true, status: true },
  });
  if (!order) throw ORDER_NOT_FOUND;

  // Só um pedido pago ou em separação pode ser despachado.
  if (
    order.status !== OrderStatus.PAID &&
    order.status !== OrderStatus.PROCESSING
  ) {
    throw ORDER_NOT_SHIPPABLE;
  }
  const fromStatus = order.status;

  await db.$transaction(async (tx) => {
    const claim = await tx.order.updateMany({
      where: { id: order.id, status: fromStatus },
      data: {
        status: OrderStatus.SHIPPED,
        shippingCarrier: input.shippingCarrier,
        trackingCode: input.trackingCode,
        shippedAt: new Date(),
      },
    });
    if (claim.count === 0) throw ORDER_NOT_SHIPPABLE;

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus,
        toStatus: OrderStatus.SHIPPED,
        note:
          input.note ??
          `Despachado via ${input.shippingCarrier} (${input.trackingCode}).`,
        createdByUserId: actor.userId,
      },
    });

    await writeAudit(tx, actor, {
      action: "order.ship",
      entityType: "Order",
      entityId: order.id,
      metadata: {
        orderNumber,
        carrier: input.shippingCarrier,
        trackingCode: input.trackingCode,
      },
    });
  });

  // E-mail de envio com rastreio — pós-commit, best-effort (uma falha de e-mail
  // não desfaz o despacho já registrado). Ver Fase 7.
  await sendOrderShippedEmail(order.id).catch((err) => {
    logger.error({ err, orderNumber }, "admin: falha ao enviar e-mail de envio");
  });

  // Rastreio no gateway — pós-commit, best-effort (espelho do padrão de
  // estorno acima). Na Appmax, sem rastreio registrado o SAQUE do lojista fica
  // retido (§11.6) — falha nunca some silenciosamente: needsAttention + audit.
  const paid = await db.payment.findFirst({
    where: {
      orderId: order.id,
      status: PaymentStatus.PAID,
      externalId: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: { provider: true, externalId: true },
  });
  if (paid?.externalId && hasPaymentProvider(paid.provider)) {
    const provider = getPaymentProvider(paid.provider);
    if (provider.registerTracking) {
      try {
        await provider.registerTracking(paid.externalId, input.trackingCode);
      } catch (err) {
        logger.error(
          { err, orderNumber, provider: paid.provider },
          "admin: envio de rastreio ao gateway falhou",
        );
        await db.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: order.id },
            data: { needsAttention: true },
          });
          await writeAudit(tx, actor, {
            action: "order.tracking_gateway_failed",
            entityType: "Order",
            entityId: order.id,
            metadata: { orderNumber, provider: paid.provider },
          });
        });
      }
    }
  }

  return getAdminOrder(orderNumber);
}
