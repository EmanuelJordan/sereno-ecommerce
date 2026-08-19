import { isProd } from "@/env";
import { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { logger } from "@/server/observability/logger";
import { constantTimeEqual } from "@/server/security/crypto";
import {
  ChargeValidationError,
  WebhookPayloadError,
  WebhookSignatureError,
} from "../errors";
import type {
  ChargeResult,
  CreateChargeInput,
  PaymentProvider,
  WebhookContext,
  WebhookEvent,
} from "../types";
import { AppmaxApiError, merchantRequest } from "./client";
import { getAppmaxAppUuid, getAppmaxWebhookSecret } from "./config";
import { getInstallmentOptions, getInstallmentTotal } from "./installments";
import { scrubWebhookPayload } from "./scrub";
import {
  APPMAX_EVENT_CANDIDATE,
  eventRequiresConfirmation,
  mapAppmaxOrderStatus,
} from "./status";

/**
 * Adapter Appmax — implementa `PaymentProvider` sobre a API oficial
 * (a integração Appmax; LEIA antes de mexer aqui).
 *
 * Pontos que diferem do mock e definem o desenho:
 *  - TODO pagamento é assíncrono, inclusive cartão (§7.4): o 201 devolve
 *    `autorizado` (antifraude em andamento) → retornamos PENDING e a
 *    confirmação vem SÓ pelo webhook/reconciliação (`markOrderPaid` único).
 *  - Webhook NÃO tem assinatura (§11.1): a defesa é o segredo do path (tempo
 *    constante) + cross-check de `app_id` + reconsulta na fonte de verdade
 *    (`confirmWebhookEvent`). O corpo é gatilho, nunca verdade.
 *  - Juros de 3x–6x são calculados POR NÓS via rota de parcelas (§8): o
 *    pedido já nasce com o total inflado (`chargedAmountCents`).
 *  - Nenhuma rota de escrita tem idempotência (§7): nunca re-tentamos
 *    cegamente; timeout deixa o pedido PENDING e o sweep reconcilia.
 */

const SOFT_DESCRIPTOR = "SERENO";
const SP_UTC_OFFSET = "-03:00"; // America/Sao_Paulo é UTC-3 fixo desde 2019
const PIX_FALLBACK_TTL_MS = 30 * 60 * 1000;

/**
 * Datas da Appmax vêm como "YYYY-MM-DD HH:MM:SS" SEM timezone documentado
 * (§7.5) — presumimos America/Sao_Paulo até o sandbox confirmar. `due_date`
 * de boleto vem só como data → fim do dia.
 */
function parseAppmaxDate(value: unknown, fallbackMs: number): Date {
  if (typeof value === "string" && value) {
    const iso = value.includes(" ")
      ? `${value.replace(" ", "T")}${SP_UTC_OFFSET}`
      : `${value}T23:59:59${SP_UTC_OFFSET}`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  logger.warn({ value }, "appmax: data não parseável — usando fallback");
  return new Date(Date.now() + fallbackMs);
}

function onlyDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

// Teto generoso p/ o PNG do QR (o real tem ~1,1 KB; 64 KB já é anomalia).
const QR_IMAGE_MAX_CHARS = 64 * 1024;
const BASE64_STRICT = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Aceita a imagem do QR só se for base64 estrito e de tamanho plausível.
 * Alguns retornos vêm com prefixo `data:image/...;base64,` — removido antes.
 * Inválido ⇒ null (a UI cai no copia-e-cola; nunca propagamos lixo do gateway).
 */
function sanitizeQrImageBase64(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const raw = value.startsWith("data:")
    ? (value.split("base64,")[1] ?? "")
    : value;
  if (!raw || raw.length > QR_IMAGE_MAX_CHARS || !BASE64_STRICT.test(raw)) {
    logger.warn(
      { length: raw.length },
      "appmax: pix_qrcode fora do formato esperado — ignorando imagem",
    );
    return null;
  }
  return raw;
}

function splitName(full: string | null): { first: string; last: string } {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "Cliente", last: "Sereno" };
  const first = parts[0]!;
  // Appmax exige last_name; sem sobrenome, repetir o nome é o fallback padrão.
  const last = parts.length > 1 ? parts.slice(1).join(" ") : first;
  return { first, last };
}

interface AppmaxOrderRef {
  id?: number;
  status?: string;
}

async function fetchOrderStatus(externalId: string): Promise<string | null> {
  const response = await merchantRequest<{
    data?: { order?: AppmaxOrderRef; status?: string };
  }>(`/v1/orders/${encodeURIComponent(externalId)}`, { method: "GET" });
  // Tolerante a envelope `data.order.status` (documentado) e `data.status`.
  const status = response.data?.order?.status ?? response.data?.status;
  return typeof status === "string" ? status : null;
}

async function createAppmaxCustomer(input: CreateChargeInput): Promise<number> {
  const { first, last } = splitName(input.customer.name);
  const phone = onlyDigits(input.customer.phone).slice(0, 11);
  if (!phone) {
    throw new ChargeValidationError(
      "Telefone com DDD é obrigatório para pagar com Appmax.",
    );
  }
  // IP faz parte da identidade do cliente na Appmax e é obrigatório (§7.1).
  // Em produção sem IP algo está errado na cadeia de proxy — falha explícita.
  const ip = input.ip?.trim();
  if (!ip && isProd) {
    throw new ChargeValidationError(
      "Não foi possível identificar o IP do cliente para o pagamento.",
    );
  }

  const cpf = onlyDigits(input.customer.cpf);
  const response = await merchantRequest<{
    data?: { customer?: { id?: number } };
  }>("/v1/customers", {
    body: {
      first_name: first,
      last_name: last,
      email: input.customer.email,
      phone,
      ip: ip || "127.0.0.1", // aceito só em sandbox (§4); em prod falhou acima
      ...(cpf ? { document_number: cpf } : {}),
      ...(input.address
        ? {
            address: {
              postcode: onlyDigits(input.address.cep),
              street: input.address.street,
              number: input.address.number,
              complement: input.address.complement ?? "",
              district: input.address.district,
              city: input.address.city,
              state: input.address.state,
            },
          }
        : {}),
      // `products`/`tracking` ficam de fora de propósito: alimentam a
      // recuperação de carrinho da Appmax (exporta navegação sem necessidade).
    },
  });
  const customerId = response.data?.customer?.id;
  if (typeof customerId !== "number") {
    throw new Error("Appmax /v1/customers não devolveu customer.id.");
  }
  return customerId;
}

export const AppmaxPaymentProvider: PaymentProvider = {
  name: "appmax",

  async createCharge(input: CreateChargeInput): Promise<ChargeResult> {
    const cpf = onlyDigits(input.customer.cpf);
    // CPF é obrigatório nos três métodos (payment_data.*.document_number no
    // Pix/boleto; holder_document_number no cartão).
    if (!cpf) {
      throw new ChargeValidationError(
        "CPF é obrigatório para pagar com Appmax.",
      );
    }
    if (input.method === PaymentMethod.CREDIT_CARD && !input.cardToken) {
      throw new ChargeValidationError("Token do cartão ausente.");
    }

    // Juros 3x–6x: total já inflado pela rota de parcelas — a Appmax NÃO
    // calcula juros (§7.2/§8.3). 1x–2x: base (absorvemos — D6).
    const baseTotal = input.amountCents;
    let chargedTotal = baseTotal;
    if (input.method === PaymentMethod.CREDIT_CARD) {
      try {
        chargedTotal = await getInstallmentTotal(baseTotal, input.installments);
      } catch (err) {
        // Nº de parcelas fora do que a conta oferece agora (ex.: guarda D6
        // ativou entre o seletor e o submit). 422 acionável, não 502 — e sem
        // nenhuma escrita na Appmax até aqui.
        logger.warn(
          { orderNumber: input.orderNumber, installments: input.installments, err },
          "appmax: parcelamento solicitado indisponível",
        );
        throw new ChargeValidationError(
          "Parcelamento indisponível para este valor — escolha outra opção.",
        );
      }
    }

    const customerId = await createAppmaxCustomer(input);

    // products_value é o "resto" do total: base = subtotal − desconto + frete
    // ⇒ products_value = chargedTotal − frete + desconto (juros embutido).
    const productsValue =
      chargedTotal - input.shippingCents + input.discountCents;
    const orderResponse = await merchantRequest<{
      data?: { order?: AppmaxOrderRef };
    }>("/v1/orders", {
      body: {
        customer_id: customerId,
        products_value: productsValue,
        discount_value: input.discountCents,
        shipping_value: input.shippingCents,
        products: input.items.map((item) => ({
          sku: item.sku,
          name: item.name,
          quantity: item.quantity,
          type: "physical",
        })),
      },
    });
    const appmaxOrderId = orderResponse.data?.order?.id;
    if (typeof appmaxOrderId !== "number") {
      throw new Error("Appmax /v1/orders não devolveu order.id.");
    }
    const externalId = String(appmaxOrderId);

    const base: Pick<ChargeResult, "externalId" | "method"> &
      Partial<ChargeResult> = {
      externalId,
      method: input.method,
      ...(chargedTotal !== baseTotal
        ? { chargedAmountCents: chargedTotal }
        : {}),
    };

    if (input.method === PaymentMethod.CREDIT_CARD) {
      try {
        await merchantRequest<{ data?: { order?: AppmaxOrderRef } }>(
          "/v1/payments/credit-card",
          {
            body: {
              order_id: appmaxOrderId,
              customer_id: customerId,
              payment_data: {
                credit_card: {
                  token: input.cardToken,
                  holder_name: input.customer.name ?? "",
                  holder_document_number: cpf,
                  installments: input.installments,
                  soft_descriptor: SOFT_DESCRIPTOR,
                },
              },
            },
          },
        );
      } catch (err) {
        // Recusa SÍNCRONA do emissor (4xx) → FAILED na hora. Timeout/5xx são
        // ambíguos: propaga (pedido fica PENDING; o sweep reconcilia — §7).
        if (
          err instanceof AppmaxApiError &&
          (err.status === 400 || err.status === 402 || err.status === 422)
        ) {
          logger.info(
            { orderNumber: input.orderNumber, status: err.status },
            "appmax: cartão recusado sincronamente",
          );
          return {
            ...base,
            status: PaymentStatus.FAILED,
            failureReason: "card_declined",
          } as ChargeResult;
        }
        throw err;
      }
      // 201 = `autorizado` (antifraude em andamento) — NUNCA PAID aqui (§7.4).
      // A confirmação vem pelo webhook `order_approved`/reconciliação.
      return { ...base, status: PaymentStatus.PENDING } as ChargeResult;
    }

    if (input.method === PaymentMethod.PIX) {
      // ⚠ Dois shapes possíveis: o DOCUMENTADO (`data.pix.emv_code`) e o
      // padrão REAL observado no sandbox para boleto (`data.payment.boleto_*`),
      // cujos nomes de Pix devem seguir o do webhook (`pix_emv` etc. — §11.2).
      const pixResponse = await merchantRequest<{
        data?: {
          pix?: { qr_code?: string; emv_code?: string; expires_at?: string };
          payment?: {
            pix_emv?: string;
            pix_qrcode?: string;
            pix_expiration_date?: string;
          };
        };
      }>("/v1/payments/pix", {
        body: {
          order_id: appmaxOrderId,
          payment_data: { pix: { document_number: cpf } },
        },
      });
      const pix = pixResponse.data?.pix;
      const pixAlt = pixResponse.data?.payment;
      const emv = pix?.emv_code ?? pixAlt?.pix_emv;
      if (!emv) {
        throw new Error("Appmax /v1/payments/pix não devolveu o código EMV.");
      }
      // Imagem do QR (base64 PNG cru — shape real confirmado 2026-08-04).
      // Validação estrita antes de repassar: não persistimos payload arbitrário
      // do gateway (a UI renderiza como `data:` URI em <img src>).
      const qrImage = sanitizeQrImageBase64(
        pixAlt?.pix_qrcode ?? pix?.qr_code,
      );
      return {
        ...base,
        status: PaymentStatus.PENDING,
        pix: {
          // Copia-e-cola: sempre o payload EMV (o texto que o cliente cola).
          qrCode: emv,
          ...(qrImage ? { qrImageBase64: qrImage } : {}),
          expiresAt: parseAppmaxDate(
            pix?.expires_at ?? pixAlt?.pix_expiration_date,
            PIX_FALLBACK_TTL_MS,
          ),
        },
      } as ChargeResult;
    }

    // BOLETO — a doc mostra `data.boleto.{pdf_url,digitable_line,due_date}`,
    // mas o sandbox REAL (2026-07-31) responde
    // `data.payment.{boleto_link_pdf,boleto_digitable_line,boleto_expiration_date}`.
    // Tolerar os dois: doc primeiro, realidade como fallback.
    const boletoResponse = await merchantRequest<{
      data?: {
        boleto?: {
          pdf_url?: string;
          digitable_line?: string;
          due_date?: string;
        };
        payment?: {
          boleto_link_pdf?: string;
          boleto_digitable_line?: string;
          boleto_payment_code?: string;
          boleto_expiration_date?: string;
        };
      };
    }>("/v1/payments/boleto", {
      body: {
        order_id: appmaxOrderId,
        payment_data: { boleto: { document_number: cpf } },
      },
    });
    const boleto = boletoResponse.data?.boleto;
    const boletoAlt = boletoResponse.data?.payment;
    const boletoUrl = boleto?.pdf_url ?? boletoAlt?.boleto_link_pdf;
    const digitableLine =
      boleto?.digitable_line ??
      boletoAlt?.boleto_digitable_line ??
      boletoAlt?.boleto_payment_code;
    if (!boletoUrl || !digitableLine) {
      throw new Error("Appmax /v1/payments/boleto não devolveu o boleto.");
    }
    return {
      ...base,
      status: PaymentStatus.PENDING,
      boleto: {
        url: boletoUrl,
        barcode: digitableLine,
        expiresAt: parseAppmaxDate(
          boleto?.due_date ?? boletoAlt?.boleto_expiration_date,
          3 * 24 * 60 * 60 * 1000,
        ),
      },
    } as ChargeResult;
  },

  async getChargeStatus(externalId: string): Promise<PaymentStatus> {
    const status = await fetchOrderStatus(externalId);
    const mapped = mapAppmaxOrderStatus(status);
    if (mapped === undefined) {
      logger.warn({ externalId, status }, "appmax: status de pedido desconhecido");
      return PaymentStatus.PENDING;
    }
    // Status sem transição (chargeback etc.) não muda nada na reconciliação.
    return mapped ?? PaymentStatus.PENDING;
  },

  async refund(externalId: string, amountCents?: number): Promise<void> {
    // Fire-and-forget documentado (§7.6): 201 = solicitação ACEITA; a
    // confirmação chega pelo webhook `order_refund`/`order_partial_refund`.
    await merchantRequest("/v1/orders/refund-request", {
      body: {
        order_id: Number(externalId),
        type: amountCents ? "partial" : "total",
        ...(amountCents ? { value: amountCents } : {}),
      },
    });
  },

  // Seletor de parcelas do checkout (D6 + guarda de coerência ficam no módulo).
  listInstallmentOptions: getInstallmentOptions,

  async registerTracking(externalId: string, trackingCode: string): Promise<void> {
    // §11.6: sem rastreio registrado, o saque do lojista fica RETIDO. 201 = ok;
    // 400 = pedido inexistente (não 404 — pegadinha da doc). ⚠ A doc diverge no
    // nome do campo (body de exemplo `shipping_tracking_code`, mensagem de 422
    // cita `delivery_tracking_code`) — usamos o do exemplo; se o sandbox
    // devolver 422 apontando o outro nome, trocar aqui.
    await merchantRequest("/v1/orders/shipping-tracking-code", {
      body: {
        order_id: Number(externalId),
        shipping_tracking_code: trackingCode,
      },
    });
  },

  // FASE A, SEM I/O: segredo do path em tempo constante + cross-check do
  // app_id do envelope. A Appmax não assina webhooks (§11.1) — esta camada só
  // corta varredura barata; a verdade vem da reconsulta na fase B.
  async verifyWebhook(rawBody: string, ctx: WebhookContext): Promise<void> {
    const secret = getAppmaxWebhookSecret();
    // Fail-closed: sem segredo configurado, o endpoint está FECHADO.
    if (!secret || !ctx.pathSecret || !constantTimeEqual(ctx.pathSecret, secret)) {
      throw new WebhookSignatureError();
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new WebhookPayloadError("Corpo do webhook não é JSON válido.");
    }
    const appUuid = getAppmaxAppUuid();
    const receivedAppId = (payload as { app_id?: unknown } | null)?.app_id;
    if (!appUuid || receivedAppId !== appUuid) {
      logger.warn(
        { receivedAppId: typeof receivedAppId },
        "appmax: webhook com app_id divergente/ausente — rejeitado",
      );
      throw new WebhookSignatureError();
    }
  },

  parseWebhookPayload(payload: unknown): WebhookEvent {
    const body = payload as
      | {
          event?: unknown;
          data?: {
            order_id?: unknown;
            id?: unknown;
            order?: { id?: unknown };
          } | null;
        }
      | null;
    const event = body?.event;
    if (typeof event !== "string" || !event) {
      throw new WebhookPayloadError("Webhook Appmax sem campo `event`.");
    }

    // Shape do `data` varia na própria doc (flat × aninhado — §11.2):
    // tolerar os dois. O corpo é gatilho; a verdade vem da reconsulta.
    const data = body?.data;
    const orderId = data?.order_id ?? data?.order?.id ?? data?.id;
    if (typeof orderId !== "number" && typeof orderId !== "string") {
      throw new WebhookPayloadError("Webhook Appmax sem order_id.");
    }
    const externalId = String(orderId);

    // Evento desconhecido não é erro (§11.3: a doc anuncia mais eventos do
    // que documenta) — candidato PENDING = registrado sem transição.
    const candidate = APPMAX_EVENT_CANDIDATE[event] ?? PaymentStatus.PENDING;

    return {
      // Sem id de evento no payload (§11.1) — chave sintética recomendada
      // pela própria doc. Não distingue duas ocorrências legítimas do mesmo
      // evento (aceitável: transição é claim atômico; reprocessar é no-op).
      externalEventId: `appmax:${externalId}:${event}`,
      type: event,
      externalId,
      status: candidate,
      // LGPD: persiste-se APENAS a versão sem PII (§11.2).
      raw: scrubWebhookPayload(body),
    };
  },

  // FASE B: o status que transiciona é o da API, nunca o do corpo (§11.4).
  async confirmWebhookEvent(event: WebhookEvent): Promise<PaymentStatus | null> {
    // Eventos de rastro (autorizado/chargeback) e desconhecidos: sem
    // transição e SEM gastar quota em reconsulta.
    if (!eventRequiresConfirmation(event.type)) return null;

    const status = await fetchOrderStatus(event.externalId);
    const mapped = mapAppmaxOrderStatus(status);
    if (mapped === undefined) {
      logger.warn(
        { externalId: event.externalId, status },
        "appmax: confirmação com status desconhecido — sem transição",
      );
      return null;
    }
    if (mapped === null) return null;

    // `cancelado` na API cobre recusa E expiração — o evento gatilho refina
    // (pix_expired/billet_overdue ⇒ EXPIRED em vez de FAILED).
    if (
      mapped === PaymentStatus.FAILED &&
      event.status === PaymentStatus.EXPIRED
    ) {
      return PaymentStatus.EXPIRED;
    }
    return mapped;
  },
};
