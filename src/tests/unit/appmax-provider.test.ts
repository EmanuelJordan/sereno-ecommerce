import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import {
  ChargeValidationError,
  WebhookPayloadError,
  WebhookSignatureError,
} from "@/server/payments/errors";

/**
 * Adapter Appmax como função pura: o módulo `client` (HTTP + banco) e o
 * `config` (env) são mockados — a suíte prova o CONTRATO do adapter:
 *  - cartão NUNCA resolve PAID síncrono (tudo é assíncrono na Appmax — §7.4);
 *  - webhook: segredo de path + app_id, corpo é gatilho (reconsulta decide);
 *  - juros 3x–6x vêm da rota de parcelas e inflam o pedido (§8.3);
 *  - PII é scrubada antes de qualquer persistência (§11.2).
 */

const APP_UUID = "11111111-2222-3333-4444-555555555555";
const WEBHOOK_SECRET = "s3gr3do-webhook-unitario-000000";

vi.mock("@/server/payments/appmax/config", () => ({
  getAppmaxHosts: () => ({
    authUrl: "https://auth.test",
    apiUrl: "https://api.test",
    adminUrl: "https://admin.test",
  }),
  getAppmaxAppCredentials: () => ({
    uuid: "11111111-2222-3333-4444-555555555555",
    numericalId: 123,
    clientId: "app-client-id",
    clientSecret: "app-client-secret",
  }),
  getAppmaxAppUuid: () => "11111111-2222-3333-4444-555555555555",
  getAppmaxAppNumericalId: () => 123,
  getAppmaxWebhookSecret: () => "s3gr3do-webhook-unitario-000000",
  getAppmaxInstallSecret: () => "s3gr3do-install-unitario-000000",
}));

vi.mock("@/server/payments/appmax/client", () => {
  class AppmaxApiError extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly retryAfterSeconds?: number,
    ) {
      super(message);
      this.name = "AppmaxApiError";
    }
  }
  return {
    AppmaxApiError,
    merchantRequest: vi.fn(),
    appmaxRequest: vi.fn(),
    getAccessToken: vi.fn(),
    getAppToken: vi.fn(),
    getMerchantCredentials: vi.fn(),
    resetAppmaxTokenCache: vi.fn(),
  };
});

import { AppmaxApiError, merchantRequest } from "@/server/payments/appmax/client";
import { resetInstallmentsCache } from "@/server/payments/appmax/installments";
import { AppmaxPaymentProvider } from "@/server/payments/appmax/provider";

const mockedRequest = vi.mocked(merchantRequest);

const baseInput = {
  orderId: "ord_1",
  orderNumber: "SRN-2026-000001",
  amountCents: 24900, // subtotal 22900 − desconto 0 + frete 2000
  subtotalCents: 22900,
  discountCents: 0,
  shippingCents: 2000,
  installments: 1,
  customer: {
    name: "Alice da Silva",
    email: "alice@example.com",
    cpf: "529.982.247-25",
    phone: "(51) 99365-5100",
  },
  ip: "203.0.113.7",
  address: {
    cep: "91520-270",
    street: "Rua Exemplo",
    number: "582",
    complement: null,
    district: "Bairro",
    city: "Porto Alegre",
    state: "RS",
  },
  items: [{ sku: "CRUISER-AMBAR", name: "Cruiser — Âmbar", quantity: 1 }],
};

/** Enfileira respostas do merchantRequest por sufixo de path. */
function mockApi(handlers: Record<string, unknown>) {
  mockedRequest.mockImplementation(async (path: string) => {
    for (const [suffix, response] of Object.entries(handlers)) {
      if (path.startsWith(suffix)) {
        if (response instanceof Error) throw response;
        return response;
      }
    }
    throw new Error(`merchantRequest sem mock para ${path}`);
  });
}

beforeEach(() => {
  mockedRequest.mockReset();
  resetInstallmentsCache();
});

describe("AppmaxPaymentProvider — createCharge", () => {
  it("pix: cria cliente + pedido + cobrança; PENDING com copia-e-cola", async () => {
    mockApi({
      "/v1/customers": { data: { customer: { id: 407 } } },
      "/v1/orders": { data: { order: { id: 789, status: "pendente" } } },
      "/v1/payments/pix": {
        data: {
          order: { id: 789, status: "pendente" },
          pix: {
            qr_code: "data:image/png;base64,xxx",
            emv_code: "00020126trecho-emv",
            expires_at: "2026-07-31 18:30:00",
          },
        },
      },
    });

    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.PIX,
    });
    expect(r.status).toBe(PaymentStatus.PENDING);
    expect(r.externalId).toBe("789");
    expect(r.pix?.qrCode).toBe("00020126trecho-emv");
    expect(r.pix!.expiresAt.getTime()).toBeGreaterThan(0);

    // O pedido vai decomposto: products_value = subtotal (sem juros em pix).
    const ordersCall = mockedRequest.mock.calls.find(
      ([path]) => path === "/v1/orders",
    );
    expect(ordersCall?.[1]?.body).toMatchObject({
      customer_id: 407,
      products_value: 22900,
      discount_value: 0,
      shipping_value: 2000,
    });
  });

  it("boleto: tolera o shape REAL do sandbox (data.payment.boleto_*)", async () => {
    mockApi({
      "/v1/customers": { data: { customer: { id: 407 } } },
      "/v1/orders": { data: { order: { id: 800, status: "pendente" } } },
      "/v1/payments/boleto": {
        // Shape observado no sandbox em 2026-07-31 (difere do documentado).
        data: {
          payment: {
            cashback: 0,
            pay_reference: "6a6ce9fbb4abc250c85092e9",
            boleto_expiration_date: "2026-08-03",
            boleto_digitable_line: "34191570070010568150600520610007286380000010001",
            boleto_payment_code: "34191570070010568150600520610007286380000010001",
            boleto_link_pdf: "https://dev-boletos.appmax.com.br/boleto/6a6ce9fbb4abc250c85092e9",
          },
        },
      },
    });

    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.BOLETO,
    });
    expect(r.status).toBe(PaymentStatus.PENDING);
    expect(r.boleto?.url).toContain("dev-boletos.appmax.com.br");
    expect(r.boleto?.barcode).toBe("34191570070010568150600520610007286380000010001");
    expect(r.boleto!.expiresAt.getTime()).toBeGreaterThan(0);
  });

  it("⚠ cartão aprovado (autorizado) fica PENDING — nunca PAID síncrono", async () => {
    mockApi({
      "/v1/customers": { data: { customer: { id: 407 } } },
      "/v1/orders": { data: { order: { id: 790, status: "pendente" } } },
      "/v1/payments/credit-card": {
        data: { order: { id: 790, status: "autorizado" } },
      },
    });

    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.CREDIT_CARD,
      cardToken: "tok_opaco_da_cdn",
    });
    expect(r.status).toBe(PaymentStatus.PENDING);
    expect(r.chargedAmountCents).toBeUndefined(); // 1x: sem juros
  });

  it("cartão recusado sincronamente (4xx) → FAILED", async () => {
    mockApi({
      "/v1/customers": { data: { customer: { id: 407 } } },
      "/v1/orders": { data: { order: { id: 791, status: "pendente" } } },
      "/v1/payments/credit-card": new AppmaxApiError("recusada", 400),
    });

    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.CREDIT_CARD,
      cardToken: "tok_ruim",
    });
    expect(r.status).toBe(PaymentStatus.FAILED);
    expect(r.failureReason).toBe("card_declined");
  });

  it("cartão em 3x: total inflado pela rota de parcelas (juros do cliente — D6)", async () => {
    mockApi({
      "/v1/payments/installments": {
        data: {
          installments: { "1": { total: 24900 }, "2": { total: 24900 }, "3": { total: 26400 } },
          settings: { modality: "PP", max_installments: 12, min_installment_value: 500 },
        },
      },
      "/v1/customers": { data: { customer: { id: 407 } } },
      "/v1/orders": { data: { order: { id: 792, status: "pendente" } } },
      "/v1/payments/credit-card": {
        data: { order: { id: 792, status: "autorizado" } },
      },
    });

    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.CREDIT_CARD,
      installments: 3,
      cardToken: "tok_opaco",
    });
    expect(r.status).toBe(PaymentStatus.PENDING);
    expect(r.chargedAmountCents).toBe(26400);

    // products_value = total com juros − frete + desconto (§8.3).
    const ordersCall = mockedRequest.mock.calls.find(
      ([path]) => path === "/v1/orders",
    );
    expect(ordersCall?.[1]?.body).toMatchObject({
      products_value: 24400,
      shipping_value: 2000,
    });

    // A cobrança leva o nº de parcelas escolhido.
    const cardCall = mockedRequest.mock.calls.find(
      ([path]) => path === "/v1/payments/credit-card",
    );
    expect(cardCall?.[1]?.body).toMatchObject({
      payment_data: { credit_card: expect.objectContaining({ installments: 3 }) },
    });
  });

  it("sem CPF → ChargeValidationError (422, corrigível pelo cliente)", async () => {
    await expect(
      AppmaxPaymentProvider.createCharge({
        ...baseInput,
        method: PaymentMethod.PIX,
        customer: { ...baseInput.customer, cpf: null },
      }),
    ).rejects.toThrow(ChargeValidationError);
    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it("sem telefone → ChargeValidationError", async () => {
    await expect(
      AppmaxPaymentProvider.createCharge({
        ...baseInput,
        method: PaymentMethod.PIX,
        customer: { ...baseInput.customer, phone: null },
      }),
    ).rejects.toThrow(ChargeValidationError);
  });
});

// Helper: contexto de webhook com segredo de path (como a rota monta).
function ctxWith(pathSecret: string | null) {
  return { headers: new Headers(), pathSecret };
}

const validEnvelope = {
  event: "order_approved",
  event_type: "order",
  app_id: APP_UUID,
  site_id: "site-1",
  data: { order_id: 789, status: "aprovado" },
};

describe("AppmaxPaymentProvider — verifyWebhook (segredo de path + app_id)", () => {
  it("aceita segredo correto + app_id do nosso app", async () => {
    await expect(
      AppmaxPaymentProvider.verifyWebhook(
        JSON.stringify(validEnvelope),
        ctxWith(WEBHOOK_SECRET),
      ),
    ).resolves.toBeUndefined();
  });

  it("rejeita segredo ausente/errado (fail-closed)", async () => {
    await expect(
      AppmaxPaymentProvider.verifyWebhook(
        JSON.stringify(validEnvelope),
        ctxWith(null),
      ),
    ).rejects.toThrow(WebhookSignatureError);
    await expect(
      AppmaxPaymentProvider.verifyWebhook(
        JSON.stringify(validEnvelope),
        ctxWith("segredo-errado"),
      ),
    ).rejects.toThrow(WebhookSignatureError);
  });

  it("rejeita app_id de outro app (forja com o segredo vazado)", async () => {
    await expect(
      AppmaxPaymentProvider.verifyWebhook(
        JSON.stringify({ ...validEnvelope, app_id: "outro-uuid" }),
        ctxWith(WEBHOOK_SECRET),
      ),
    ).rejects.toThrow(WebhookSignatureError);
  });

  it("segredo ok mas corpo não-JSON → WebhookPayloadError (400)", async () => {
    await expect(
      AppmaxPaymentProvider.verifyWebhook("não é json", ctxWith(WEBHOOK_SECRET)),
    ).rejects.toThrow(WebhookPayloadError);
  });
});

describe("AppmaxPaymentProvider — parseWebhookPayload (tolerante + scrub)", () => {
  it("shape FLAT (webhooks.md): data.order_id", () => {
    const event = AppmaxPaymentProvider.parseWebhookPayload(validEnvelope);
    expect(event.externalEventId).toBe("appmax:789:order_approved");
    expect(event.externalId).toBe("789");
    expect(event.status).toBe(PaymentStatus.PAID);
  });

  it("shape ANINHADO (guia): data.order.id", () => {
    const event = AppmaxPaymentProvider.parseWebhookPayload({
      event: "order_paid",
      app_id: APP_UUID,
      data: { order: { id: 555, status: "aprovado" }, customer: { email: "x@x" } },
    });
    expect(event.externalId).toBe("555");
    expect(event.status).toBe(PaymentStatus.PAID);
  });

  it("evento desconhecido não é erro: candidato PENDING (registra sem transição)", () => {
    const event = AppmaxPaymentProvider.parseWebhookPayload({
      event: "evento_novo_da_appmax",
      app_id: APP_UUID,
      data: { order_id: 1 },
    });
    expect(event.status).toBe(PaymentStatus.PENDING);
  });

  it("sem event ou sem order_id → WebhookPayloadError", () => {
    expect(() =>
      AppmaxPaymentProvider.parseWebhookPayload({ data: { order_id: 1 } }),
    ).toThrow(WebhookPayloadError);
    expect(() =>
      AppmaxPaymentProvider.parseWebhookPayload({ event: "order_paid", data: {} }),
    ).toThrow(WebhookPayloadError);
  });

  it("LGPD: o `raw` persistível sai SEM PII", () => {
    const event = AppmaxPaymentProvider.parseWebhookPayload({
      event: "order_approved",
      app_id: APP_UUID,
      data: {
        order_id: 789,
        status: "aprovado",
        customer: { email: "alice@x.com", cpf: "52998224725" },
      },
      partner_merchant: { merchant_email: "socio@x.com" },
    });
    const raw = event.raw as {
      data: { customer: unknown };
      partner_merchant: unknown;
    };
    expect(raw.data.customer).toBe("[pii removida]");
    expect(raw.partner_merchant).toBe("[pii removida]");
  });
});

describe("AppmaxPaymentProvider — confirmWebhookEvent (fonte de verdade)", () => {
  function paidEvent(type = "order_approved") {
    return {
      externalEventId: `appmax:789:${type}`,
      type,
      externalId: "789",
      status: PaymentStatus.PAID,
      raw: {},
    };
  }

  it("evento de rastro (order_authorized): null SEM reconsulta (quota)", async () => {
    const result = await AppmaxPaymentProvider.confirmWebhookEvent!({
      ...paidEvent("order_authorized"),
      status: PaymentStatus.PENDING,
    });
    expect(result).toBeNull();
    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it("webhook diz pago e a API confirma aprovado → PAID", async () => {
    mockApi({
      "/v1/orders/789": { data: { order: { id: 789, status: "aprovado" } } },
    });
    await expect(
      AppmaxPaymentProvider.confirmWebhookEvent!(paidEvent()),
    ).resolves.toBe(PaymentStatus.PAID);
  });

  it("⚠ webhook FORJADO diz pago mas a API diz autorizado → PENDING (nunca PAID)", async () => {
    mockApi({
      "/v1/orders/789": { data: { order: { id: 789, status: "autorizado" } } },
    });
    await expect(
      AppmaxPaymentProvider.confirmWebhookEvent!(paidEvent()),
    ).resolves.toBe(PaymentStatus.PENDING);
  });

  it("pix expirado: API `cancelado` + gatilho EXPIRED → EXPIRED (refino)", async () => {
    mockApi({
      "/v1/orders/789": { data: { order: { id: 789, status: "cancelado" } } },
    });
    await expect(
      AppmaxPaymentProvider.confirmWebhookEvent!({
        ...paidEvent("order_pix_expired"),
        status: PaymentStatus.EXPIRED,
      }),
    ).resolves.toBe(PaymentStatus.EXPIRED);
  });

  it("status desconhecido na API → null (sem transição)", async () => {
    mockApi({
      "/v1/orders/789": { data: { order: { id: 789, status: "status_alienigena" } } },
    });
    await expect(
      AppmaxPaymentProvider.confirmWebhookEvent!(paidEvent()),
    ).resolves.toBeNull();
  });
});

describe("AppmaxPaymentProvider — pix com imagem de QR (shape real 2026-08-04)", () => {
  const pixBase = {
    "/v1/customers": { data: { customer: { id: 407 } } },
    "/v1/orders": { data: { order: { id: 900, status: "pendente" } } },
  };

  it("captura payment.pix_qrcode válido como qrImageBase64", async () => {
    mockApi({
      ...pixBase,
      "/v1/payments/pix": {
        data: {
          payment: {
            pay_reference: "ref",
            pix_qrcode: "iVBORw0KGgoAAAANSUhEUgAA", // base64 plausível
            pix_emv: "00020101021126950014BR.GOV.BCB.PIX",
            pix_expiration_date: "2026-08-04 14:44:00",
          },
        },
      },
    });
    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.PIX,
    });
    expect(r.pix?.qrCode).toBe("00020101021126950014BR.GOV.BCB.PIX");
    expect(r.pix?.qrImageBase64).toBe("iVBORw0KGgoAAAANSUhEUgAA");
  });

  it("remove o prefixo data: quando o gateway o envia", async () => {
    mockApi({
      ...pixBase,
      "/v1/payments/pix": {
        data: {
          payment: {
            pix_qrcode: "data:image/png;base64,iVBORw0KGgo=",
            pix_emv: "00020101EMV",
          },
        },
      },
    });
    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.PIX,
    });
    expect(r.pix?.qrImageBase64).toBe("iVBORw0KGgo=");
  });

  it("descarta base64 inválido (lixo do gateway nunca chega à UI)", async () => {
    mockApi({
      ...pixBase,
      "/v1/payments/pix": {
        data: {
          payment: {
            pix_qrcode: "<svg onload=alert(1)>", // não-base64 → fora
            pix_emv: "00020101EMV",
          },
        },
      },
    });
    const r = await AppmaxPaymentProvider.createCharge({
      ...baseInput,
      method: PaymentMethod.PIX,
    });
    expect(r.pix?.qrCode).toBe("00020101EMV"); // EMV segue normal
    expect(r.pix?.qrImageBase64).toBeUndefined();
  });
});

describe("AppmaxPaymentProvider — parcelamento indisponível no createCharge", () => {
  it("getInstallmentTotal falhando → ChargeValidationError (422, nunca 502)", async () => {
    mockApi({
      // Rota de parcelas com resposta INVÁLIDA (sem 3x) → getInstallmentTotal lança.
      "/v1/payments/installments": {
        data: { installments: { "1": { total: 24900 } }, settings: {} },
      },
    });
    await expect(
      AppmaxPaymentProvider.createCharge({
        ...baseInput,
        method: PaymentMethod.CREDIT_CARD,
        installments: 3,
        cardToken: "tok_x",
      }),
    ).rejects.toBeInstanceOf(ChargeValidationError);
    // Nada foi escrito na Appmax: nenhum POST de cliente/pedido aconteceu.
    const paths = mockedRequest.mock.calls.map(([p]) => p);
    expect(paths).not.toContain("/v1/customers");
    expect(paths).not.toContain("/v1/orders");
  });
});

describe("AppmaxPaymentProvider — registerTracking (§11.6)", () => {
  it("POST /v1/orders/shipping-tracking-code com order_id numérico", async () => {
    mockApi({ "/v1/orders/shipping-tracking-code": { data: { message: "tracking accepted" } } });
    await AppmaxPaymentProvider.registerTracking!("17507", "EE123456789BR");
    const call = mockedRequest.mock.calls.find(
      ([p]) => p === "/v1/orders/shipping-tracking-code",
    );
    expect(call?.[1]?.body).toEqual({
      order_id: 17507,
      shipping_tracking_code: "EE123456789BR",
    });
  });

  it("propaga AppmaxApiError (400 = pedido inexistente — caller decide)", async () => {
    mockApi({
      "/v1/orders/shipping-tracking-code": new AppmaxApiError("fail", 400),
    });
    await expect(
      AppmaxPaymentProvider.registerTracking!("999", "EE1BR"),
    ).rejects.toBeInstanceOf(AppmaxApiError);
  });
});
