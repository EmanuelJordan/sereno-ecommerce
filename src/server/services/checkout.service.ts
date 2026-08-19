import { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { findCartId } from "@/server/cart/service";
import type { CartOwner } from "@/server/cart/types";
import { notifyOrderPaid } from "@/server/email/service";
import { ChargeValidationError } from "@/server/payments/errors";
import { getPaymentProvider } from "@/server/payments/registry";
import type { ChargeResult } from "@/server/payments/types";
import { logger } from "@/server/observability/logger";
import { encrypt } from "@/server/security/crypto";
import { resolveShippingOption } from "@/server/shipping/service";
import { validateCoupon } from "./coupon.service";
import type { CheckoutInput } from "./checkout.schemas";
import { ServiceError } from "./errors";
import {
  CART_EMPTY,
  ITEM_UNAVAILABLE,
  PAYMENT_DECLINED,
  PAYMENT_PROVIDER_ERROR,
} from "./order.errors";
import {
  markOrderPaid,
  markOrderPaymentFailed,
  nextOrderNumber,
} from "./order.service";

/**
 * Serviço de checkout — o fluxo de negócio central (arquivo crítico do PLANO).
 *
 * Passos: (1) transação que revalida o carrinho DO BANCO — preço, disponibilidade
 * e estoque nunca vêm do cliente — calcula subtotal/frete/total no servidor, gera
 * o número do pedido e cria Order PENDING_PAYMENT + itens + Payment PENDING, e
 * consome o carrinho; (2) `createCharge` no provedor FORA da transação; (3) cartão
 * resolve na hora (aprova → `markOrderPaid`, o MESMO caminho do webhook; recusa →
 * `markOrderPaymentFailed` + 402); pix/boleto ficam PENDING até o webhook assinado.
 *
 * Estoque: SEM reserva. A baixa atômica acontece só na confirmação do pagamento
 * (`markOrderPaid`). Entre o checkout e o pagamento o saldo pode cair — tratado lá.
 */

export interface CheckoutResult {
  orderNumber: string;
  status: OrderStatus;
  subtotalCents: number;
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  payment: {
    method: CheckoutInput["paymentMethod"];
    status: PaymentStatus;
    installments: number;
    pix?: { qrCode: string; qrImage: string | null; expiresAt: string };
    boleto?: { url: string; barcode: string; expiresAt: string };
    card?: { brand: string; last4: string };
  };
}

export interface CheckoutContext {
  /** IP do cliente (repassado ao gateway — a Appmax o exige no cadastro). */
  clientIp?: string | null;
}

/**
 * Guard CEDO de dados do cliente: CPF e telefone com DDD são obrigatórios em
 * TODO pedido (nota fiscal + contato de entrega), independentemente do gateway.
 * Rejeitar ANTES de qualquer escrita evita pedido órfão persistindo PII
 * (nome/endereço/CPF cifrado) de uma tentativa inválida — minimização de dados
 * (LGPD) além de UX. O telefone é validado por contagem de dígitos (DDD + número
 * ⇒ >= 10). Pura e exportada para teste.
 */
export function customerDataGuardError(
  input: Pick<CheckoutInput, "cpf" | "shippingAddress">,
): ServiceError | null {
  const phoneDigits = (input.shippingAddress.phone ?? "").replace(/\D/g, "");
  if (input.cpf && phoneDigits.length >= 10) return null;
  return new ServiceError(
    "charge_invalid",
    "CPF e telefone com DDD são obrigatórios para concluir o pagamento.",
    422,
  );
}

export async function checkout(
  owner: CartOwner,
  input: CheckoutInput,
  ctx: CheckoutContext = {},
): Promise<CheckoutResult> {
  const provider = getPaymentProvider();
  const method = input.paymentMethod;

  // Guard CEDO de dados do cliente — antes de QUALQUER escrita (ver função).
  const guardError = customerDataGuardError(input);
  if (guardError) throw guardError;

  // Identidade autoritativa: usuário logado usa o e-mail da CONTA (não deixa
  // forjar o dono do pedido pelo corpo); convidado usa o e-mail do formulário.
  let userId: string | null = null;
  let email = input.email;
  if (owner.kind === "user") {
    const user = await db.user.findUnique({
      where: { id: owner.userId },
      select: { id: true, email: true },
    });
    if (user) {
      userId = user.id;
      email = user.email;
    }
  }

  const cpfEncrypted = input.cpf ? encrypt(input.cpf) : null;
  const addr = input.shippingAddress;

  // ── (1) Cria o pedido PENDING_PAYMENT numa transação ────────────────────────
  const created = await db.$transaction(async (tx) => {
    const cartId = await findCartId(tx, owner);
    if (!cartId) throw CART_EMPTY;

    const items = await tx.cartItem.findMany({
      where: { cartId },
      orderBy: { createdAt: "asc" },
      include: {
        variant: {
          select: {
            id: true,
            sku: true,
            name: true,
            priceCents: true,
            stockQuantity: true,
            active: true,
            product: {
              select: {
                name: true,
                active: true,
                category: { select: { active: true } },
              },
            },
          },
        },
      },
    });
    if (items.length === 0) throw CART_EMPTY;

    // Revalida CADA linha do banco (nunca confia no cliente). Ainda sem baixa —
    // só recusa se algo saiu do catálogo ou o saldo não cobre a quantidade.
    let subtotalCents = 0;
    const orderItemsData = items.map((it) => {
      const v = it.variant;
      const purchasable =
        v.active && v.product.active && v.product.category.active;
      if (!purchasable || v.stockQuantity < it.quantity) throw ITEM_UNAVAILABLE;

      const totalCents = v.priceCents * it.quantity;
      subtotalCents += totalCents;
      return {
        variantId: v.id,
        productName: v.product.name,
        variantName: v.name,
        sku: v.sku,
        unitPriceCents: v.priceCents,
        quantity: it.quantity,
        totalCents,
      };
    });

    // Cupom: se o carrinho tem um aplicado, REVALIDA do banco (regras completas)
    // contra o subtotal autoritativo. Um cupom que deixou de valer entre aplicar e
    // pagar FALHA o checkout (ServiceError → envelope) — o cliente remove e refaz.
    const cart = await tx.cart.findUnique({
      where: { id: cartId },
      select: { coupon: { select: { code: true } } },
    });
    let discountCents = 0;
    let couponCode: string | null = null;
    if (cart?.coupon) {
      const validated = await validateCoupon({
        code: cart.coupon.code,
        subtotalCents,
        userId,
        client: tx,
      });
      discountCents = validated.discountCents;
      couponCode = validated.code;
    }

    // Frete: RE-COTAÇÃO server-side pelo CEP + subtotal (nunca o valor do cliente).
    // O mock é local/puro, então cotar aqui é só CPU; um carrier real (I/O de rede)
    // deve ser cotado ANTES da transação e ter o preço travado passado para cá.
    const shippingOption = await resolveShippingOption({
      cep: addr.cep,
      subtotalCents,
      method: input.shippingMethod,
    });
    const shippingCents = shippingOption.priceCents;

    const totalCents = subtotalCents - discountCents + shippingCents;
    const orderNumber = await nextOrderNumber(tx);

    const order = await tx.order.create({
      data: {
        orderNumber,
        userId,
        email,
        status: OrderStatus.PENDING_PAYMENT,
        subtotalCents,
        discountCents,
        shippingCents,
        totalCents,
        couponCode,
        shippingMethod: shippingOption.method,
        customerName: input.customerName,
        customerCpfEncrypted: cpfEncrypted,
        shippingAddress: {
          recipientName: addr.recipientName,
          phone: addr.phone ?? null,
          cep: addr.cep,
          street: addr.street,
          number: addr.number,
          complement: addr.complement ?? null,
          district: addr.district,
          city: addr.city,
          state: addr.state,
          country: "BR",
        },
        items: { create: orderItemsData },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: OrderStatus.PENDING_PAYMENT,
            note: "Pedido criado.",
          },
        },
      },
      select: { id: true, orderNumber: true },
    });

    const payment = await tx.payment.create({
      data: {
        orderId: order.id,
        provider: provider.name,
        method,
        status: PaymentStatus.PENDING,
        amountCents: totalCents,
        installments: input.installments,
      },
      select: { id: true },
    });

    // Consome o carrinho: a partir daqui o pedido é a fonte de verdade.
    await tx.cart.delete({ where: { id: cartId } });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: payment.id,
      subtotalCents,
      shippingCents,
      discountCents,
      totalCents,
      chargeItems: orderItemsData.map((item) => ({
        sku: item.sku,
        name: item.variantName
          ? `${item.productName} — ${item.variantName}`
          : item.productName,
        quantity: item.quantity,
      })),
    };
  });

  // ── (2) Cria a cobrança no provedor (FORA da transação) ─────────────────────
  let charge: ChargeResult;
  try {
    charge = await provider.createCharge({
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      amountCents: created.totalCents,
      subtotalCents: created.subtotalCents,
      discountCents: created.discountCents,
      shippingCents: created.shippingCents,
      method,
      installments: input.installments,
      cardToken: input.cardToken ?? null,
      customer: {
        name: input.customerName,
        email,
        cpf: input.cpf ?? null,
        phone: addr.phone ?? null,
      },
      ip: ctx.clientIp ?? null,
      address: {
        cep: addr.cep,
        street: addr.street,
        number: addr.number,
        complement: addr.complement ?? null,
        district: addr.district,
        city: addr.city,
        state: addr.state,
      },
      items: created.chargeItems,
    });
  } catch (err) {
    // Entrada corrigível pelo cliente (ex.: Appmax exige CPF/telefone) → 422
    // com a mensagem; qualquer outra falha → 502 genérico. Nos dois casos o
    // pedido permanece PENDING_PAYMENT; o sweep reconcilia/expira.
    if (err instanceof ChargeValidationError) {
      throw new ServiceError(err.code, err.message, err.status);
    }
    logger.error(
      { err, orderNumber: created.orderNumber, provider: provider.name },
      "checkout: falha ao criar cobrança no provedor",
    );
    throw PAYMENT_PROVIDER_ERROR;
  }

  // Persiste os ARTEFATOS da cobrança no Payment (externalId, pix/boleto/cartão).
  // O STATUS do Payment NÃO é escrito aqui: a transição para PAID/FAILED acontece
  // só dentro de markOrderPaid/markOrderPaymentFailed, ATÔMICA com o pedido — assim
  // uma falha entre commits nunca deixa Payment PAID com Order PENDING. Pix/boleto
  // seguem PENDING (da criação) até o webhook.
  await db.payment.update({
    where: { id: created.paymentId },
    data: {
      externalId: charge.externalId,
      // 3x–6x na Appmax: o valor cobrado inclui os juros calculados via rota
      // de parcelas — o Payment reflete o cobrado; o Order mantém o total base.
      ...(charge.chargedAmountCents
        ? { amountCents: charge.chargedAmountCents }
        : {}),
      pixQrCode: charge.pix?.qrCode ?? null,
      pixQrImage: charge.pix?.qrImageBase64 ?? null,
      pixExpiresAt: charge.pix?.expiresAt ?? null,
      boletoUrl: charge.boleto?.url ?? null,
      boletoBarcode: charge.boleto?.barcode ?? null,
      boletoExpiresAt: charge.boleto?.expiresAt ?? null,
      cardBrand: charge.card?.brand ?? null,
      cardLast4: charge.card?.last4 ?? null,
      failureReason: charge.failureReason ?? null,
    },
  });

  // ── (3) Resolve o resultado ─────────────────────────────────────────────────
  let finalStatus: OrderStatus = OrderStatus.PENDING_PAYMENT;

  if (charge.status === PaymentStatus.PAID) {
    // Cartão aprovado: MESMO caminho do webhook (baixa de estoque + PAID).
    const result = await db.$transaction((tx) =>
      markOrderPaid(tx, {
        orderId: created.orderId,
        paymentId: created.paymentId,
      }),
    );
    finalStatus = result.status;
    if (result.newlyPaid) {
      await notifyOrderPaid(created.orderId);
    }
  } else if (charge.status === PaymentStatus.FAILED) {
    // Cartão recusado: registra a falha (auditoria) e responde 402.
    await db.$transaction((tx) =>
      markOrderPaymentFailed(tx, {
        orderId: created.orderId,
        paymentId: created.paymentId,
        reason: charge.failureReason ?? null,
      }),
    );
    throw PAYMENT_DECLINED;
  }

  return {
    orderNumber: created.orderNumber,
    status: finalStatus,
    subtotalCents: created.subtotalCents,
    shippingCents: created.shippingCents,
    discountCents: created.discountCents,
    totalCents: created.totalCents,
    payment: {
      method,
      status: charge.status,
      installments: input.installments,
      pix: charge.pix
        ? {
            qrCode: charge.pix.qrCode,
            qrImage: charge.pix.qrImageBase64 ?? null,
            expiresAt: charge.pix.expiresAt.toISOString(),
          }
        : undefined,
      boleto: charge.boleto
        ? {
            url: charge.boleto.url,
            barcode: charge.boleto.barcode,
            expiresAt: charge.boleto.expiresAt.toISOString(),
          }
        : undefined,
      card: charge.card
        ? { brand: charge.card.brand, last4: charge.card.last4 }
        : undefined,
    },
  };
}
