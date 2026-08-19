import { env, isTest } from "@/env";
import { db } from "@/server/db";
import { logger } from "@/server/observability/logger";
import {
  buildNewOrderOpsEmail,
  buildOrderConfirmationEmail,
  buildOrderShippedEmail,
  type OpsNewOrderData,
} from "./messages";
import { MemoryEmailProvider } from "./memory.provider";
import { SmtpEmailProvider } from "./smtp.provider";
import type { EmailProvider } from "./types";

/**
 * Ponto de entrada do e-mail. Seleciona o provider por ambiente: em teste, a caixa
 * em memória (hermética — não depende de SMTP no CI); em dev/prod, SMTP (Mailpit em
 * dev). O envio é sempre BEST-EFFORT nos chamadores (uma falha de e-mail nunca
 * derruba um pagamento já confirmado).
 */
export function getEmailProvider(): EmailProvider {
  return isTest ? MemoryEmailProvider : SmtpEmailProvider;
}

/** Carrega o pedido e envia o e-mail de confirmação de pagamento. */
export async function sendOrderConfirmationEmail(orderId: string): Promise<void> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      email: true,
      customerName: true,
      subtotalCents: true,
      shippingCents: true,
      discountCents: true,
      totalCents: true,
      couponCode: true,
      items: {
        select: {
          productName: true,
          variantName: true,
          quantity: true,
          totalCents: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!order) return; // pedido sumiu — nada a enviar

  const message = buildOrderConfirmationEmail(order);
  await getEmailProvider().send(message);
}

/**
 * Aviso interno de novo pedido pago para o responsável pela logística. No-op se
 * `OPS_EMAIL` não estiver configurado (recurso opt-in). Traz o endereço de
 * entrega — nunca o CPF (o select não o busca).
 */
export async function sendNewOrderOpsEmail(orderId: string): Promise<void> {
  const to = env.OPS_EMAIL;
  if (!to) return;

  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      email: true,
      customerName: true,
      totalCents: true,
      shipDeadlineAt: true,
      shippingAddress: true,
      items: {
        select: { productName: true, variantName: true, quantity: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!order) return;

  const message = buildNewOrderOpsEmail({
    to,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerEmail: order.email,
    totalCents: order.totalCents,
    shipDeadlineAt: order.shipDeadlineAt,
    shippingAddress:
      order.shippingAddress as unknown as OpsNewOrderData["shippingAddress"],
    items: order.items,
  });
  await getEmailProvider().send(message);
}

/**
 * Notifica sobre um pedido recém-pago: confirmação ao CLIENTE e aviso ao SÓCIO da
 * logística. Isolado e best-effort — a falha de um e-mail (ou dos dois) nunca
 * derruba o fluxo de confirmação (o pagamento já está commitado). É o gancho único
 * pós-commit de cartão (checkout), pix/boleto (webhook) e reconciliação (sweep).
 */
export async function notifyOrderPaid(orderId: string): Promise<void> {
  await Promise.allSettled([
    sendOrderConfirmationEmail(orderId).catch((err) =>
      logger.error({ err, orderId }, "e-mail: falha na confirmação ao cliente"),
    ),
    sendNewOrderOpsEmail(orderId).catch((err) =>
      logger.error({ err, orderId }, "e-mail: falha no aviso de novo pedido (ops)"),
    ),
  ]);
}

/**
 * Carrega o pedido e envia o e-mail de ENVIO com rastreio (Fase 7). Chamado
 * best-effort pelo despacho no admin (post-commit). Sem tracking/carrier ⇒ no-op.
 */
export async function sendOrderShippedEmail(orderId: string): Promise<void> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      email: true,
      customerName: true,
      shippingCarrier: true,
      trackingCode: true,
      items: {
        select: { productName: true, variantName: true, quantity: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!order || !order.shippingCarrier || !order.trackingCode) return;

  const message = buildOrderShippedEmail({
    orderNumber: order.orderNumber,
    email: order.email,
    customerName: order.customerName,
    shippingCarrier: order.shippingCarrier,
    trackingCode: order.trackingCode,
    items: order.items,
  });
  await getEmailProvider().send(message);
}
