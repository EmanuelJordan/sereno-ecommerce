import { Prisma } from "@/generated/prisma/client";
import { DiscountType, OrderStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import {
  COUPON_FIRST_ORDER_ONLY,
  COUPON_LIMIT_REACHED,
  COUPON_MIN_ORDER,
  COUPON_NOT_ACTIVE,
  COUPON_NOT_FOUND,
} from "./coupon.errors";

/**
 * Aplicação das regras de cupom (Fase 7) — o CRUD de cupom é o do admin (Fase 6).
 *
 * Duas partes:
 *  - funções PURAS (`computeCouponDiscount`, `assertCouponUsable`) que carregam a
 *    lógica de desconto/janela/limite global e são testáveis em unidade sem banco;
 *  - `validateCoupon`, que lê o cupom e aplica também as regras que dependem do
 *    usuário (limite por usuário, primeira compra).
 *
 * `redeemCouponForPaidOrder` registra o resgate SÓ na confirmação do pagamento —
 * um carrinho abandonado nunca queima um cupom. Dinheiro sempre em centavos.
 */

type DbClient = Prisma.TransactionClient;

// Estados que caracterizam uma compra concluída (para `firstOrderOnly`): o pedido
// chegou a ser pago em algum momento. REFUNDED continua contando (houve 1ª compra).
const PURCHASED_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
  OrderStatus.REFUNDED,
];

/** Regras do cupom que não dependem do usuário (para as funções puras). */
export interface CouponRules {
  discountType: DiscountType;
  discountValue: number;
  maxDiscountCents: number | null;
  minOrderCents: number | null;
  maxRedemptions: number | null;
  timesRedeemed: number;
  startsAt: Date | null;
  expiresAt: Date | null;
  active: boolean;
}

export interface ValidatedCoupon {
  couponId: string;
  code: string;
  discountCents: number;
}

/**
 * Desconto em centavos para um subtotal. PERCENTAGE aplica o percentual (com teto
 * opcional `maxDiscountCents`); FIXED é o valor em centavos. Nunca passa do
 * subtotal — o total do pedido jamais fica negativo. Função pura.
 */
export function computeCouponDiscount(
  coupon: Pick<CouponRules, "discountType" | "discountValue" | "maxDiscountCents">,
  subtotalCents: number,
): number {
  let discount: number;
  if (coupon.discountType === DiscountType.PERCENTAGE) {
    discount = Math.floor((subtotalCents * coupon.discountValue) / 100);
    if (coupon.maxDiscountCents != null) {
      discount = Math.min(discount, coupon.maxDiscountCents);
    }
  } else {
    discount = coupon.discountValue;
  }
  return Math.max(0, Math.min(discount, subtotalCents));
}

/**
 * Valida as regras do cupom que NÃO dependem do usuário: ativo, janela de datas,
 * subtotal mínimo e limite global de resgates. Lança `ServiceError` na 1ª violação.
 * Função pura (recebe o cupom + contexto) — testável sem banco.
 */
export function assertCouponUsable(
  coupon: CouponRules,
  ctx: { subtotalCents: number; now: Date },
): void {
  if (!coupon.active) throw COUPON_NOT_ACTIVE;
  if (coupon.startsAt && coupon.startsAt > ctx.now) throw COUPON_NOT_ACTIVE;
  if (coupon.expiresAt && coupon.expiresAt <= ctx.now) throw COUPON_NOT_ACTIVE;
  if (coupon.minOrderCents != null && ctx.subtotalCents < coupon.minOrderCents) {
    throw COUPON_MIN_ORDER;
  }
  if (coupon.maxRedemptions != null && coupon.timesRedeemed >= coupon.maxRedemptions) {
    throw COUPON_LIMIT_REACHED;
  }
}

const COUPON_SELECT = {
  id: true,
  code: true,
  discountType: true,
  discountValue: true,
  maxDiscountCents: true,
  minOrderCents: true,
  maxRedemptions: true,
  maxRedemptionsPerUser: true,
  timesRedeemed: true,
  firstOrderOnly: true,
  startsAt: true,
  expiresAt: true,
  active: true,
} satisfies Prisma.CouponSelect;

/**
 * Valida um cupom para um carrinho/checkout e devolve o desconto calculado. Aplica
 * TODAS as regras (globais + por usuário). Lança `ServiceError` na 1ª violação.
 *
 * Regras por usuário (limite por conta, primeira-compra) só valem para usuário
 * LOGADO — o convidado não tem histórico rastreável de forma confiável (documentado
 * no PLANO; reforço por e-mail fica para depois). Aceita um client de transação
 * para rodar no MESMO snapshot do checkout.
 */
export async function validateCoupon(args: {
  code: string;
  subtotalCents: number;
  userId: string | null;
  now?: Date;
  client?: DbClient;
}): Promise<ValidatedCoupon> {
  const client = args.client ?? db;
  const now = args.now ?? new Date();
  const code = args.code.trim().toUpperCase();

  const coupon = await client.coupon.findUnique({
    where: { code },
    select: COUPON_SELECT,
  });
  if (!coupon) throw COUPON_NOT_FOUND;

  assertCouponUsable(coupon, { subtotalCents: args.subtotalCents, now });

  if (args.userId) {
    if (coupon.maxRedemptionsPerUser != null) {
      const used = await client.couponRedemption.count({
        where: { couponId: coupon.id, userId: args.userId },
      });
      if (used >= coupon.maxRedemptionsPerUser) throw COUPON_LIMIT_REACHED;
    }
    if (coupon.firstOrderOnly) {
      const prior = await client.order.count({
        where: { userId: args.userId, status: { in: [...PURCHASED_STATUSES] } },
      });
      if (prior > 0) throw COUPON_FIRST_ORDER_ONLY;
    }
  }

  const discountCents = computeCouponDiscount(coupon, args.subtotalCents);
  // Cupom que não gera desconto (ex.: FIXED sobre subtotal já zerado) não deveria
  // travar o pedido — mas o subtotal mínimo já barra os casos de negócio reais.
  if (discountCents <= 0) throw COUPON_MIN_ORDER;

  return { couponId: coupon.id, code: coupon.code, discountCents };
}

/**
 * Registra o resgate de um cupom na confirmação do pagamento (chamado de dentro de
 * `markOrderPaid`, no ramo que efetivou a transição PENDING→PAID — portanto uma vez
 * só por pedido). Incrementa o contador e cria a `CouponRedemption` (unique por
 * pedido). Best-effort quanto ao cupom: se ele foi removido entre o checkout e o
 * pagamento, o pedido pago é honrado sem registrar resgate.
 */
export async function redeemCouponForPaidOrder(
  tx: DbClient,
  order: {
    id: string;
    userId: string | null;
    couponCode: string | null;
    discountCents: number;
  },
): Promise<void> {
  if (!order.couponCode) return;

  const coupon = await tx.coupon.findUnique({
    where: { code: order.couponCode },
    select: { id: true },
  });
  if (!coupon) return;

  await tx.coupon.update({
    where: { id: coupon.id },
    data: { timesRedeemed: { increment: 1 } },
  });
  await tx.couponRedemption.create({
    data: {
      couponId: coupon.id,
      userId: order.userId,
      orderId: order.id,
      amountCents: order.discountCents,
    },
  });
}
