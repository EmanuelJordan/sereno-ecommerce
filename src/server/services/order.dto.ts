import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from "@/generated/prisma/enums";

/**
 * Projeção segura de pedido para o cliente. NÃO vaza ids internos, `userId`, nem o
 * CPF cifrado — só o snapshot que o titular do pedido já conhece. Inclui os dados
 * do pagamento (pix/boleto) para um pedido pendente poder ser pago.
 */

export interface OrderItemView {
  productName: string;
  variantName: string | null;
  sku: string;
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
}

export interface OrderPaymentView {
  method: PaymentMethod;
  status: PaymentStatus;
  installments: number;
  pix?: {
    qrCode: string | null;
    /** Base64 PNG (sem prefixo `data:`) — validado no adapter antes de persistir. */
    qrImage: string | null;
    expiresAt: string | null;
  };
  boleto?: { url: string | null; barcode: string | null; expiresAt: string | null };
  card?: { brand: string | null; last4: string | null };
}

export interface OrderView {
  orderNumber: string;
  status: OrderStatus;
  placedAt: string;
  paidAt: string | null;
  customerName: string | null;
  email: string;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  couponCode: string | null;
  shippingMethod: string | null;
  shippingAddress: unknown;
  items: OrderItemView[];
  payment: OrderPaymentView | null;
}

/** Shape carregado do Prisma que `toOrderView` consome (select explícito). */
export interface OrderRow {
  orderNumber: string;
  status: OrderStatus;
  placedAt: Date;
  paidAt: Date | null;
  customerName: string | null;
  email: string;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  couponCode: string | null;
  shippingMethod: string | null;
  shippingAddress: unknown;
  items: OrderItemView[];
  payments: Array<{
    method: PaymentMethod;
    status: PaymentStatus;
    installments: number;
    pixQrCode: string | null;
    pixQrImage: string | null;
    pixExpiresAt: Date | null;
    boletoUrl: string | null;
    boletoBarcode: string | null;
    boletoExpiresAt: Date | null;
    cardBrand: string | null;
    cardLast4: string | null;
  }>;
}

function toPaymentView(
  p: OrderRow["payments"][number],
): OrderPaymentView {
  const base = {
    method: p.method,
    status: p.status,
    installments: p.installments,
  };
  if (p.method === "PIX") {
    return {
      ...base,
      pix: {
        qrCode: p.pixQrCode,
        qrImage: p.pixQrImage,
        expiresAt: p.pixExpiresAt?.toISOString() ?? null,
      },
    };
  }
  if (p.method === "BOLETO") {
    return {
      ...base,
      boleto: {
        url: p.boletoUrl,
        barcode: p.boletoBarcode,
        expiresAt: p.boletoExpiresAt?.toISOString() ?? null,
      },
    };
  }
  return { ...base, card: { brand: p.cardBrand, last4: p.cardLast4 } };
}

export function toOrderView(order: OrderRow): OrderView {
  const payment = order.payments[0]; // o mais recente (query ordena desc, take 1)
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    placedAt: order.placedAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    customerName: order.customerName,
    email: order.email,
    subtotalCents: order.subtotalCents,
    discountCents: order.discountCents,
    shippingCents: order.shippingCents,
    totalCents: order.totalCents,
    couponCode: order.couponCode,
    shippingMethod: order.shippingMethod,
    shippingAddress: order.shippingAddress,
    items: order.items,
    payment: payment ? toPaymentView(payment) : null,
  };
}
