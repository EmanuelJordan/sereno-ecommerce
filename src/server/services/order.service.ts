import { Prisma } from "@/generated/prisma/client";
import {
  OrderStatus,
  PaymentStatus,
  StockMovementReason,
} from "@/generated/prisma/enums";
import { saoPauloYear } from "@/lib/dates";
import { computeShipDeadline } from "@/lib/logistics";
import { db } from "@/server/db";
import { redeemCouponForPaidOrder } from "./coupon.service";
import { type OrderView, toOrderView } from "./order.dto";
import { INVALID_TRANSITION, ORDER_NOT_FOUND } from "./order.errors";
import { canTransition } from "./order.state";

/**
 * Máquina de estados do pedido + o caminho COMPARTILHADO de confirmação de
 * pagamento (`markOrderPaid`) — usado tanto pela aprovação síncrona de cartão
 * (checkout.service) quanto pelo webhook assíncrono de pix/boleto.
 *
 * Regras centrais:
 *  - Estoque NÃO é reservado no checkout; a baixa acontece AQUI, na confirmação,
 *    com decremento condicional atômico (anti-oversell). Ver docs/PLANO.md.
 *  - `markOrderPaid` é IDEMPOTENTE: se o pedido já está PAID, é no-op (replay de
 *    webhook / dupla confirmação não decrementa estoque duas vezes).
 *  - Corrida de oversell num pedido JÁ pago nunca desfaz o pagamento — sinaliza
 *    `needsAttention` para tratamento manual.
 */

// Aceita o client normal ou um de transação (o PrismaClient é estruturalmente
// compatível com o TransactionClient).
type DbClient = Prisma.TransactionClient;

/**
 * Gera o próximo número de pedido "SRN-YYYY-NNNNNN". `nextval` da sequence é
 * atômico (único sob concorrência, sem linha de contador). Roda dentro da mesma
 * transação da criação do pedido. O ano é o de emissão; NNNNNN é o contador global.
 */
export async function nextOrderNumber(tx: DbClient): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ nextval: bigint }>>`
    SELECT nextval('order_number_seq')
  `;
  const seq = Number(rows[0]!.nextval);
  return `SRN-${saoPauloYear()}-${String(seq).padStart(6, "0")}`;
}

/** Grava uma linha no histórico de status (append-only). */
async function recordStatusChange(
  tx: DbClient,
  args: {
    orderId: string;
    from: OrderStatus | null;
    to: OrderStatus;
    note?: string | null;
    createdByUserId?: string | null;
  },
): Promise<void> {
  await tx.orderStatusHistory.create({
    data: {
      orderId: args.orderId,
      fromStatus: args.from,
      toStatus: args.to,
      note: args.note ?? null,
      createdByUserId: args.createdByUserId ?? null,
    },
  });
}

/**
 * Transição genérica guardada pela máquina de estados (usada pelo admin na Fase 6).
 * O pagamento tem seu próprio caminho (`markOrderPaid`) por causa da baixa de estoque.
 */
export async function transitionOrder(
  tx: DbClient,
  args: {
    orderId: string;
    to: OrderStatus;
    note?: string | null;
    createdByUserId?: string | null;
  },
) {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: { id: true, status: true },
  });
  if (!order) throw ORDER_NOT_FOUND;
  if (!canTransition(order.status, args.to)) throw INVALID_TRANSITION;

  const updated = await tx.order.update({
    where: { id: order.id },
    data: { status: args.to },
  });
  await recordStatusChange(tx, {
    orderId: order.id,
    from: order.status,
    to: args.to,
    note: args.note,
    createdByUserId: args.createdByUserId,
  });
  return updated;
}

export interface MarkPaidResult {
  orderId: string;
  status: OrderStatus;
  /** true só na transição PENDING_PAYMENT → PAID (dispara e-mail 1x). */
  newlyPaid: boolean;
  needsAttention: boolean;
}

/**
 * Confirma o pagamento de um pedido: baixa o estoque atomicamente, transita para
 * PAID e marca o Payment como pago. IDEMPOTENTE. Roda DENTRO da transação do
 * chamador (webhook ou checkout de cartão) — não abre transação própria, para não
 * aninhar (o Prisma não faz transação aninhada real).
 */
export async function markOrderPaid(
  tx: DbClient,
  args: { orderId: string; paymentId?: string | null },
): Promise<MarkPaidResult> {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      needsAttention: true,
      userId: true,
      couponCode: true,
      discountCents: true,
      items: { select: { variantId: true, quantity: true } },
    },
  });
  if (!order) throw ORDER_NOT_FOUND;

  // Já pago → replay/dupla confirmação: nada a fazer (nunca decrementa 2x).
  if (order.status === OrderStatus.PAID) {
    return {
      orderId: order.id,
      status: order.status,
      newlyPaid: false,
      needsAttention: order.needsAttention,
    };
  }

  // Pagamento chegando para um pedido não-pendente (falho/cancelado): não
  // "ressuscita" o pedido nem mexe no estoque — sinaliza para atenção manual.
  if (order.status !== OrderStatus.PENDING_PAYMENT) {
    await tx.order.update({
      where: { id: order.id },
      data: { needsAttention: true },
    });
    return {
      orderId: order.id,
      status: order.status,
      newlyPaid: false,
      needsAttention: true,
    };
  }

  // CLAIM ATÔMICO da transição PENDING_PAYMENT → PAID. O `findUnique` acima NÃO é
  // um lock: sob READ COMMITTED, dois confirmadores concorrentes (webhook duplicado
  // com id de evento distinto, OU webhook + aprovação síncrona de cartão) leriam
  // ambos "PENDING" e baixariam o estoque duas vezes. Este `updateMany` condicional
  // serializa a transição — o segundo bloqueia no lock da linha, re-avalia o WHERE
  // contra o valor já commitado (PAID) e afeta 0 linhas → sai como no-op idempotente
  // (sem baixar estoque de novo nem reenviar e-mail).
  const paidAt = new Date();
  const claim = await tx.order.updateMany({
    where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
    data: {
      status: OrderStatus.PAID,
      paidAt,
      // Prazo máximo de postagem (2 dias úteis) fixado na confirmação do pagamento.
      shipDeadlineAt: computeShipDeadline(paidAt),
    },
  });
  if (claim.count === 0) {
    return {
      orderId: order.id,
      status: OrderStatus.PAID,
      newlyPaid: false,
      needsAttention: order.needsAttention,
    };
  }

  // Ganhou o claim: baixa condicional atômica de cada item.
  let needsAttention = false;
  for (const item of order.items) {
    if (!item.variantId) {
      // Variante removida do catálogo entre o pedido e o pagamento.
      needsAttention = true;
      continue;
    }
    const decremented = await tx.productVariant.updateMany({
      where: { id: item.variantId, stockQuantity: { gte: item.quantity } },
      data: { stockQuantity: { decrement: item.quantity } },
    });
    if (decremented.count === 0) {
      // Oversell: o saldo caiu abaixo do necessário depois do checkout. Um pedido
      // pago NUNCA é cancelado automaticamente — sinaliza e segue.
      needsAttention = true;
      continue;
    }
    await tx.stockMovement.create({
      data: {
        variantId: item.variantId,
        delta: -item.quantity,
        reason: StockMovementReason.SALE,
        orderId: order.id,
        note: `Baixa por venda (pedido ${order.orderNumber}).`,
      },
    });
  }

  if (needsAttention) {
    await tx.order.update({
      where: { id: order.id },
      data: { needsAttention: true },
    });
  }

  // Resgata o cupom SÓ agora (na confirmação) — carrinho abandonado / cartão
  // recusado nunca queima um cupom. Roda uma vez por pedido (só o claim vencedor
  // chega aqui). Ver coupon.service.
  await redeemCouponForPaidOrder(tx, {
    id: order.id,
    userId: order.userId,
    couponCode: order.couponCode,
    discountCents: order.discountCents,
  });

  await recordStatusChange(tx, {
    orderId: order.id,
    from: OrderStatus.PENDING_PAYMENT,
    to: OrderStatus.PAID,
    note: needsAttention
      ? "Pagamento confirmado; estoque insuficiente para algum item (atenção manual)."
      : "Pagamento confirmado.",
  });

  if (args.paymentId) {
    await tx.payment.update({
      where: { id: args.paymentId },
      data: { status: PaymentStatus.PAID, paidAt: new Date() },
    });
  }

  return {
    orderId: order.id,
    status: OrderStatus.PAID,
    newlyPaid: true,
    needsAttention,
  };
}

export interface MarkFailedResult {
  orderId: string;
  status: OrderStatus;
  newlyFailed: boolean;
}

/**
 * Marca a falha de pagamento (cartão recusado, pix/boleto expirado). IDEMPOTENTE.
 * Nunca toca o estoque (nada foi decrementado) e nunca rebaixa um pedido já pago.
 */
export async function markOrderPaymentFailed(
  tx: DbClient,
  args: {
    orderId: string;
    paymentId?: string | null;
    reason?: string | null;
    /** Status a gravar no Payment (FAILED para recusa, EXPIRED para pix/boleto vencido). */
    paymentStatus?: PaymentStatus;
  },
): Promise<MarkFailedResult> {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: { id: true, status: true },
  });
  if (!order) throw ORDER_NOT_FOUND;

  // Só um pedido pendente pode falhar. Já-falho é no-op; qualquer outro estado
  // (inclusive PAID) é ignorado — um "failed" tardio não rebaixa pedido pago.
  if (order.status !== OrderStatus.PENDING_PAYMENT) {
    return { orderId: order.id, status: order.status, newlyFailed: false };
  }

  // Claim atômico (como em markOrderPaid): o `findUnique` não é lock. Se uma
  // confirmação (PAID) ganhar a corrida, este `updateMany` afeta 0 linhas e NÃO
  // rebaixa o pedido pago.
  const claim = await tx.order.updateMany({
    where: { id: order.id, status: OrderStatus.PENDING_PAYMENT },
    data: { status: OrderStatus.PAYMENT_FAILED },
  });
  if (claim.count === 0) {
    return { orderId: order.id, status: order.status, newlyFailed: false };
  }

  await recordStatusChange(tx, {
    orderId: order.id,
    from: OrderStatus.PENDING_PAYMENT,
    to: OrderStatus.PAYMENT_FAILED,
    note: args.reason ?? "Pagamento não aprovado.",
  });

  if (args.paymentId) {
    await tx.payment.update({
      where: { id: args.paymentId },
      data: {
        status: args.paymentStatus ?? PaymentStatus.FAILED,
        failureReason: args.reason ?? null,
      },
    });
  }

  return {
    orderId: order.id,
    status: OrderStatus.PAYMENT_FAILED,
    newlyFailed: true,
  };
}

/**
 * Lê um pedido para exibição com autorização anti-IDOR: o dono logado (por
 * `userId`) OU quem informa o e-mail correto do pedido (convidado). Qualquer outra
 * combinação responde `ORDER_NOT_FOUND` — nunca confirma a existência do pedido a
 * quem não é o titular (anti-IDOR / anti-enumeração). Roda fora de transação.
 */
export async function getOrderForView(args: {
  orderNumber: string;
  userId?: string | null;
  email?: string | null;
}): Promise<OrderView> {
  const order = await db.order.findUnique({
    where: { orderNumber: args.orderNumber },
    select: {
      orderNumber: true,
      status: true,
      placedAt: true,
      paidAt: true,
      customerName: true,
      email: true,
      userId: true,
      subtotalCents: true,
      discountCents: true,
      shippingCents: true,
      totalCents: true,
      couponCode: true,
      shippingMethod: true,
      shippingAddress: true,
      items: {
        select: {
          productName: true,
          variantName: true,
          sku: true,
          unitPriceCents: true,
          quantity: true,
          totalCents: true,
        },
        orderBy: { createdAt: "asc" },
      },
      payments: {
        select: {
          method: true,
          status: true,
          installments: true,
          pixQrCode: true,
          pixQrImage: true,
          pixExpiresAt: true,
          boletoUrl: true,
          boletoBarcode: true,
          boletoExpiresAt: true,
          cardBrand: true,
          cardLast4: true,
        },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!order) throw ORDER_NOT_FOUND;

  const byOwner = args.userId != null && order.userId === args.userId;
  const byEmail =
    args.email != null && order.email === args.email.trim().toLowerCase();
  if (!byOwner && !byEmail) throw ORDER_NOT_FOUND;

  return toOrderView(order);
}
