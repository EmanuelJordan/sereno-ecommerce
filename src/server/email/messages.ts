import { formatDateBR } from "@/lib/dates";
import { SHIP_SLA_BUSINESS_DAYS } from "@/lib/logistics";
import { formatBRL } from "@/lib/money";
import type { EmailMessage } from "./types";

/**
 * Montagem das mensagens transacionais (Fase 7): confirmação de pagamento e envio
 * com rastreio. Texto + HTML inline (clientes de e-mail exigem estilo inline).
 *
 * Cores da marca inline: fundo Areia, cartão Off-white, texto Azul Noite. O azul
 * NUNCA é cor de ação — o destaque (total, código de rastreio) é o Vermelho Lente,
 * coerente com a identidade. Todo dado do cliente/catálogo é escapado (o nome e o
 * conteúdo são atacáveis no checkout → sem escape, viraria injeção/phishing num
 * e-mail vindo do domínio da Sereno).
 *
 * Optou-se por HTML inline (e não react-email): o pacote `@react-email/components`
 * está descontinuado no upstream, e a política de dependências do projeto evita
 * dependência de runtime não mantida. O resultado é o mesmo — templates de marca
 * com alternativa em texto — sem superfície extra.
 */

// ── Paleta (só aqui, para os e-mails) ─────────────────────────────────────────
const AREIA = "#F1EBDD";
const OFFWHITE = "#FBF8F1";
const NOITE = "#16273B";
const LENTE = "#D9402F";
const LINHA = "#E5DCC8";

/**
 * Escapa texto para interpolar com segurança no corpo HTML. A versão em texto puro
 * não precisa disto.
 */
function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c] as string,
  );
}

/** Casca branded compartilhada: envelope Areia + cartão Off-white + rodapé. */
function shell(innerHtml: string): string {
  return `<div style="background:${AREIA};padding:24px;font-family:Inter,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:${OFFWHITE};border-radius:12px;padding:28px">
    ${innerHtml}
    <p style="color:${NOITE};margin:24px 0 0;font-size:13px">
      Obrigado por escolher a Sereno — o mundo na luz certa.
    </p>
  </div>
</div>`;
}

function greetingOf(customerName: string | null): string {
  return customerName ? `Olá, ${customerName}!` : "Olá!";
}

// ─────────────────────────────────────────────────────────────────────────────
// Confirmação de pagamento
// ─────────────────────────────────────────────────────────────────────────────
export interface OrderConfirmationData {
  orderNumber: string;
  email: string;
  customerName: string | null;
  subtotalCents: number;
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  couponCode?: string | null;
  items: Array<{
    productName: string;
    variantName: string | null;
    quantity: number;
    totalCents: number;
  }>;
}

function itemLabel(i: { productName: string; variantName: string | null; quantity: number }): string {
  const variant = i.variantName ? ` (${i.variantName})` : "";
  return `${i.quantity}× ${i.productName}${variant}`;
}

export function buildOrderConfirmationEmail(
  order: OrderConfirmationData,
): EmailMessage {
  const greeting = greetingOf(order.customerName);
  const shipping =
    order.shippingCents === 0 ? "grátis" : formatBRL(order.shippingCents);
  const discountLabel = order.couponCode
    ? `Desconto (${order.couponCode})`
    : "Desconto";

  const textLines = [
    greeting,
    "",
    `Recebemos o seu pedido ${order.orderNumber} e o pagamento foi confirmado.`,
    "",
    "Itens:",
    ...order.items.map((i) => `  • ${itemLabel(i)} — ${formatBRL(i.totalCents)}`),
    "",
    `Subtotal: ${formatBRL(order.subtotalCents)}`,
    order.discountCents > 0
      ? `${discountLabel}: -${formatBRL(order.discountCents)}`
      : null,
    `Frete: ${shipping}`,
    `Total: ${formatBRL(order.totalCents)}`,
    "",
    "Próximos passos:",
    "  1. Estamos embalando o seu pedido com cuidado.",
    `  2. Postamos nos Correios em até ${SHIP_SLA_BUSINESS_DAYS} dias úteis e você recebe o código de rastreio por e-mail.`,
    "  3. É só acompanhar a entrega pelo código quando ele chegar.",
    "",
    `Acompanhe o pedido pelo número ${order.orderNumber}.`,
  ].filter((l): l is string => l !== null);

  const rows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;color:${NOITE}">${escapeHtml(itemLabel(i))}</td>` +
        `<td style="padding:6px 0;text-align:right;color:${NOITE}">${formatBRL(i.totalCents)}</td></tr>`,
    )
    .join("");

  const discountRow =
    order.discountCents > 0
      ? `<tr><td style="color:${NOITE}">${escapeHtml(discountLabel)}</td><td style="text-align:right;color:${NOITE}">-${formatBRL(order.discountCents)}</td></tr>`
      : "";

  const inner = `<h1 style="font-size:20px;color:${NOITE};margin:0 0 8px">${escapeHtml(greeting)}</h1>
    <p style="color:${NOITE};margin:0 0 20px">
      Recebemos o seu pedido <strong>${escapeHtml(order.orderNumber)}</strong> e o pagamento foi confirmado.
    </p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 12px">${rows}</table>
    <hr style="border:none;border-top:1px solid ${LINHA};margin:12px 0" />
    <table style="width:100%;border-collapse:collapse">
      <tr><td style="color:${NOITE}">Subtotal</td><td style="text-align:right;color:${NOITE}">${formatBRL(order.subtotalCents)}</td></tr>
      ${discountRow}
      <tr><td style="color:${NOITE}">Frete</td><td style="text-align:right;color:${NOITE}">${shipping}</td></tr>
      <tr><td style="font-weight:600;color:${NOITE};padding-top:6px">Total</td><td style="text-align:right;font-weight:600;color:${LENTE};padding-top:6px">${formatBRL(order.totalCents)}</td></tr>
    </table>
    <div style="background:${AREIA};border-radius:10px;padding:16px 18px;margin:20px 0 0">
      <p style="margin:0 0 8px;color:${NOITE};font-weight:600">Próximos passos</p>
      <ol style="margin:0;padding-left:18px;color:${NOITE};font-size:14px;line-height:1.6">
        <li>Estamos embalando o seu pedido com cuidado.</li>
        <li>Postamos nos Correios em até ${SHIP_SLA_BUSINESS_DAYS} dias úteis e você recebe o código de rastreio por e-mail.</li>
        <li>É só acompanhar a entrega pelo código quando ele chegar.</li>
      </ol>
    </div>`;

  return {
    to: order.email,
    subject: `Pedido ${order.orderNumber} confirmado — Sereno`,
    text: textLines.join("\n"),
    html: shell(inner),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Envio com rastreio
// ─────────────────────────────────────────────────────────────────────────────
export interface OrderShippedData {
  orderNumber: string;
  email: string;
  customerName: string | null;
  shippingCarrier: string;
  trackingCode: string;
  items: Array<{
    productName: string;
    variantName: string | null;
    quantity: number;
  }>;
}

export function buildOrderShippedEmail(order: OrderShippedData): EmailMessage {
  const greeting = greetingOf(order.customerName);

  const textLines = [
    greeting,
    "",
    `Boas notícias: o seu pedido ${order.orderNumber} foi despachado!`,
    "",
    `Transportadora: ${order.shippingCarrier}`,
    `Código de rastreio: ${order.trackingCode}`,
    "",
    "Itens enviados:",
    ...order.items.map((i) => `  • ${itemLabel(i)}`),
    "",
    "Use o código de rastreio no site da transportadora para acompanhar a entrega.",
  ];

  const rows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;color:${NOITE}">${escapeHtml(itemLabel(i))}</td></tr>`,
    )
    .join("");

  const inner = `<h1 style="font-size:20px;color:${NOITE};margin:0 0 8px">${escapeHtml(greeting)}</h1>
    <p style="color:${NOITE};margin:0 0 20px">
      Boas notícias: o seu pedido <strong>${escapeHtml(order.orderNumber)}</strong> foi despachado!
    </p>
    <div style="background:${AREIA};border-radius:10px;padding:16px 18px;margin:0 0 20px">
      <p style="margin:0 0 4px;color:${NOITE};font-size:13px">Transportadora</p>
      <p style="margin:0 0 12px;color:${NOITE};font-weight:600">${escapeHtml(order.shippingCarrier)}</p>
      <p style="margin:0 0 4px;color:${NOITE};font-size:13px">Código de rastreio</p>
      <p style="margin:0;color:${LENTE};font-weight:700;font-size:18px;letter-spacing:0.5px">${escapeHtml(order.trackingCode)}</p>
    </div>
    <p style="color:${NOITE};margin:0 0 8px;font-weight:600">Itens enviados</p>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="color:${NOITE};margin:20px 0 0;font-size:13px">
      Use o código de rastreio no site da transportadora para acompanhar a entrega.
    </p>`;

  return {
    to: order.email,
    subject: `Pedido ${order.orderNumber} a caminho — Sereno`,
    text: textLines.join("\n"),
    html: shell(inner),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Aviso interno de novo pedido pago (para o responsável pela logística)
// ─────────────────────────────────────────────────────────────────────────────
export interface OpsShippingAddress {
  recipientName?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  cep?: string;
}

export interface OpsNewOrderData {
  to: string; // caixa de operações (env.OPS_EMAIL)
  orderNumber: string;
  customerName: string | null;
  customerEmail: string;
  totalCents: number;
  shipDeadlineAt: Date | null;
  shippingAddress: OpsShippingAddress | null;
  items: Array<{
    productName: string;
    variantName: string | null;
    quantity: number;
  }>;
}

function addressLines(addr: OpsShippingAddress | null): string[] {
  if (!addr) return [];
  const linha2 =
    [addr.street, addr.number].filter(Boolean).join(", ") +
    (addr.complement ? ` — ${addr.complement}` : "");
  const linha3 = [addr.district, [addr.city, addr.state].filter(Boolean).join("/")]
    .filter(Boolean)
    .join(" · ");
  return [
    addr.recipientName ?? "",
    linha2,
    linha3,
    addr.cep ? `CEP ${addr.cep}` : "",
  ].filter((l) => l.trim().length > 0);
}

/**
 * Aviso para a loja (não para o cliente): um pedido foi pago e precisa ser
 * postado até o prazo. Traz o endereço de entrega (o sócio precisa para postar) —
 * nunca o CPF. `to` é a caixa de operações; o `from` é o remetente do transporte.
 */
export function buildNewOrderOpsEmail(data: OpsNewOrderData): EmailMessage {
  const prazo = data.shipDeadlineAt ? formatDateBR(data.shipDeadlineAt) : "—";
  const cliente = data.customerName ?? data.customerEmail;
  const endereco = addressLines(data.shippingAddress);

  const textLines = [
    `Novo pedido pago: ${data.orderNumber}`,
    `Postar até: ${prazo}`,
    "",
    `Cliente: ${cliente} <${data.customerEmail}>`,
    "",
    "Itens para embalar:",
    ...data.items.map((i) => `  • ${itemLabel(i)}`),
    "",
    `Total: ${formatBRL(data.totalCents)}`,
    "",
    "Entrega:",
    ...endereco.map((l) => `  ${l}`),
  ];

  const rows = data.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;color:${NOITE}">${escapeHtml(itemLabel(i))}</td></tr>`,
    )
    .join("");
  const enderecoHtml = endereco
    .map((l) => `<span style="display:block">${escapeHtml(l)}</span>`)
    .join("");

  const inner = `<h1 style="font-size:20px;color:${NOITE};margin:0 0 4px">Novo pedido para postar</h1>
    <p style="color:${NOITE};margin:0 0 16px">
      <strong>${escapeHtml(data.orderNumber)}</strong> — postar até
      <strong style="color:${LENTE}">${escapeHtml(prazo)}</strong>.
    </p>
    <p style="color:${NOITE};margin:0 0 4px;font-size:13px">Cliente</p>
    <p style="color:${NOITE};margin:0 0 16px">${escapeHtml(cliente)} &lt;${escapeHtml(data.customerEmail)}&gt;</p>
    <p style="color:${NOITE};margin:0 0 6px;font-weight:600">Itens para embalar</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 12px">${rows}</table>
    <p style="color:${NOITE};margin:0 0 16px">Total: <strong>${formatBRL(data.totalCents)}</strong></p>
    <div style="background:${AREIA};border-radius:10px;padding:16px 18px">
      <p style="margin:0 0 6px;color:${NOITE};font-size:13px">Entrega</p>
      <div style="color:${NOITE};font-size:14px;line-height:1.6">${enderecoHtml}</div>
    </div>`;

  return {
    to: data.to,
    subject: `Novo pedido ${data.orderNumber} — postar até ${prazo}`,
    text: textLines.join("\n"),
    html: shell(inner),
  };
}
