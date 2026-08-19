import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

/**
 * Contrato provider-agnóstico de pagamento (arquivo crítico — ver docs/PLANO.md).
 *
 * O gateway real ainda não foi escolhido; toda a aplicação fala com esta interface
 * e nunca com um SDK específico. Plugar Pagar.me/Mercado Pago/etc. depois = escrever
 * um adapter que implemente `PaymentProvider` e registrá-lo no registry via env.
 *
 * Princípios embutidos aqui:
 *  - PAN (número do cartão) NUNCA toca o servidor — recebemos só um token opaco
 *    (escopo PCI SAQ-A). O provedor tokeniza no cliente.
 *  - Webhook é autenticado por ASSINATURA sobre o corpo cru (HMAC), não por sessão.
 *  - Dinheiro sempre em centavos inteiros.
 */

/** Dados do cliente repassados ao gateway (CPF em claro, transitório — nunca logado). */
export interface ChargeCustomer {
  name: string | null;
  email: string;
  cpf?: string | null;
  /** Telefone com DDD (Appmax exige; vem do endereço de entrega do checkout). */
  phone?: string | null;
}

/** Endereço repassado ao gateway (antifraude). Snapshot do endereço de entrega. */
export interface ChargeAddress {
  cep: string;
  street: string;
  number: string;
  complement?: string | null;
  district: string;
  city: string;
  state: string;
}

/** Linha do pedido repassada ao gateway (sem valores — o total é autoritativo). */
export interface ChargeItem {
  sku: string;
  name: string;
  quantity: number;
}

export interface CreateChargeInput {
  orderId: string;
  orderNumber: string;
  /** Total base (subtotal − desconto + frete). Em 3x–6x o provider pode cobrar mais (juros) — ver `ChargeResult.chargedAmountCents`. */
  amountCents: number;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  method: PaymentMethod;
  installments: number;
  /** Token opaco do cartão (só CREDIT_CARD). O PAN nunca chega ao servidor. */
  cardToken?: string | null;
  customer: ChargeCustomer;
  /** IP do cliente (Appmax exige em `/v1/customers`; parte da identidade). */
  ip?: string | null;
  address?: ChargeAddress | null;
  items: ChargeItem[];
}

export interface PixDetails {
  qrCode: string; // payload copia-e-cola
  /**
   * Imagem do QR como o gateway devolve (base64 PNG, sem prefixo `data:`).
   * Opcional — sem ela a UI mostra só o copia-e-cola. O adapter valida
   * (base64 estrito + teto de tamanho) antes de repassar.
   */
  qrImageBase64?: string;
  expiresAt: Date;
}

export interface BoletoDetails {
  url: string;
  barcode: string;
  expiresAt: Date;
}

export interface CardDetails {
  brand: string;
  last4: string;
}

/**
 * Resultado de criar uma cobrança. Pix/boleto nascem PENDING. Cartão depende
 * do provedor: o mock resolve na hora; na Appmax TODO pagamento é assíncrono
 * (cartão volta "autorizado" = antifraude em andamento → PENDING, e a
 * confirmação vem só pelo webhook/reconciliação — a integração Appmax).
 */
export interface ChargeResult {
  externalId: string; // id da cobrança no provedor
  status: PaymentStatus; // PENDING | PAID | FAILED
  method: PaymentMethod;
  /** Valor efetivamente cobrado quando difere do base (juros de 3x–6x). */
  chargedAmountCents?: number;
  pix?: PixDetails;
  boleto?: BoletoDetails;
  card?: CardDetails;
  failureReason?: string;
}

/** Contexto da requisição de webhook entregue ao provider para autenticação. */
export interface WebhookContext {
  /** Headers da requisição (o provider extrai o que lhe interessa, ex.: assinatura). */
  headers: Headers;
  /** Segmento de segredo do path da URL (`/[provider]/[secret]`). */
  pathSecret: string | null;
}

/**
 * Evento de webhook normalizado. `status` é o status CANDIDATO indicado pelo
 * evento: quando o provider implementa `confirmWebhookEvent`, o candidato é
 * apenas gatilho — a transição usa o status confirmado na fonte de verdade.
 */
export interface WebhookEvent {
  externalEventId: string; // id do evento no provedor → idempotência (unique)
  type: string; // ex.: "charge.paid", "order_approved"
  externalId: string; // id da cobrança referenciada (casa com Payment.externalId)
  status: PaymentStatus; // status CANDIDATO (ver confirmWebhookEvent)
  raw: unknown; // payload parseado, persistido em PaymentEvent.payload
}

/**
 * Opção de parcelamento exibida no checkout. `totalCents` é AUTORITATIVO
 * (vem da fonte do provedor — nunca `parcela × n` calculado no cliente).
 */
export interface InstallmentOption {
  installments: number;
  totalCents: number;
  /** Valor exibido por parcela (arredondado p/ baixo; o total manda). */
  installmentCents: number;
  interestCents: number;
}

export interface PaymentProvider {
  readonly name: string;

  /** Cria a cobrança no provedor. Chamada FORA de qualquer transação de banco. */
  createCharge(input: CreateChargeInput): Promise<ChargeResult>;

  /** Consulta o status atual de uma cobrança (reconciliação/sweep). */
  getChargeStatus(externalId: string): Promise<PaymentStatus>;

  /** Estorna (total ou parcial). */
  refund(externalId: string, amountCents?: number): Promise<void>;

  /**
   * Opções de parcelamento para o seletor do checkout, a partir do total base
   * em centavos. Ausente ⇒ a UI oferece só 1x.
   */
  listInstallmentOptions?(baseTotalCents: number): Promise<InstallmentOption[]>;

  /**
   * Registra o código de rastreio no gateway após o despacho (na Appmax, sem
   * rastreio o saque do lojista fica retido). Ausente ⇒ no-op.
   */
  registerTracking?(externalId: string, trackingCode: string): Promise<void>;

  /**
   * FASE A (pré-resposta, SEM I/O externo): autentica a REQUISIÇÃO de webhook.
   * Mock: HMAC sobre o corpo cru (header). Appmax: segredo do path em tempo
   * constante + `app_id`/`site_id` do payload. Lança `WebhookSignatureError`
   * (→ 401) se a autenticação falhar. Nada é gravado antes desta checagem.
   */
  verifyWebhook(rawBody: string, ctx: WebhookContext): Promise<void>;

  /**
   * Normalização PURA do payload já parseado (sem contexto de requisição), para
   * poder reprocessar um `PaymentEvent` persistido. Lança `WebhookPayloadError`
   * (→ 400) se o corpo for malformado.
   */
  parseWebhookPayload(payload: unknown): WebhookEvent;

  /**
   * FASE B (pós-resposta): confirma o evento na FONTE DE VERDADE do provedor
   * (ex.: `GET /orders/{id}` na Appmax). O status retornado SUBSTITUI o
   * candidato do evento; `null` = nenhuma transição deve ser aplicada.
   * Ausente ⇒ o evento é confiável por si (caso do mock, autenticado por HMAC).
   */
  confirmWebhookEvent?(event: WebhookEvent): Promise<PaymentStatus | null>;
}
