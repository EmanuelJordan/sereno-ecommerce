import type {
  DiscountType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StockMovementReason,
} from "@/generated/prisma/enums";

/**
 * DTOs do admin. Diferente dos DTOs públicos, o admin PODE ver estoque exato,
 * ids internos e o histórico completo — mas mantemos projeções explícitas (nunca
 * devolvemos a entidade Prisma crua) para não vazar campos por acidente (ex.: o
 * CPF cifrado do snapshot do pedido nunca entra aqui).
 */

/**
 * Limiar de "estoque baixo": alimenta o alarme do painel e o destaque visual das
 * listas. Um único número para os dois — o admin nunca deve ver um produto em
 * vermelho numa tela e neutro na outra.
 */
export const LOW_STOCK_THRESHOLD = 5;

export interface AdminVariantView {
  id: string;
  sku: string;
  name: string | null;
  color: string | null;
  size: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockQuantity: number;
  active: boolean;
  position: number;
}

export interface AdminProductView {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  active: boolean;
  featured: boolean;
  images: string[];
  category: { id: string; slug: string; name: string };
  variants: AdminVariantView[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminOrderListItem {
  orderNumber: string;
  status: OrderStatus;
  email: string;
  customerName: string | null;
  totalCents: number;
  needsAttention: boolean;
  placedAt: string;
  paidAt: string | null;
  shipDeadlineAt: string | null;
}

export interface AdminOrderStatusEvent {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: string;
  actorEmail: string | null;
}

export interface AdminOrderPaymentView {
  method: PaymentMethod;
  status: PaymentStatus;
  installments: number;
  amountCents: number;
  externalId: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface AdminOrderView extends AdminOrderListItem {
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  couponCode: string | null;
  shippingMethod: string | null;
  shippingCarrier: string | null;
  trackingCode: string | null;
  shippedAt: string | null;
  canceledAt: string | null;
  shippingAddress: unknown;
  items: Array<{
    productName: string;
    variantName: string | null;
    sku: string;
    unitPriceCents: number;
    quantity: number;
    totalCents: number;
  }>;
  payments: AdminOrderPaymentView[];
  history: AdminOrderStatusEvent[];
}

export interface AdminCouponView {
  id: string;
  code: string;
  description: string | null;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountCents: number | null;
  minOrderCents: number | null;
  maxRedemptions: number | null;
  maxRedemptionsPerUser: number | null;
  timesRedeemed: number;
  firstOrderOnly: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
}

export interface StockMovementView {
  id: string;
  delta: number;
  reason: StockMovementReason;
  note: string | null;
  createdAt: string;
}

/**
 * Item da fila de logística. Projeção enxuta para o painel do responsável pelo
 * envio: o que embalar, para quem, e até quando postar.
 */
export interface LogisticsQueueItem {
  orderNumber: string;
  status: OrderStatus;
  customerName: string | null;
  email: string;
  paidAt: string | null;
  shipDeadlineAt: string | null;
  shippedAt: string | null;
  shippingCarrier: string | null;
  trackingCode: string | null;
  items: Array<{
    productName: string;
    variantName: string | null;
    quantity: number;
  }>;
}

export interface LogisticsQueue {
  /** Pagos e ainda não postados (PAID + PROCESSING), mais urgentes primeiro. */
  toPost: LogisticsQueueItem[];
  /** Postados, a caminho (SHIPPED) — aguardando entrega ou sinal de extravio. */
  inTransit: LogisticsQueueItem[];
}
