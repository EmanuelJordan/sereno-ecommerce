import { describe, expect, it } from "vitest";
import { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import {
  WebhookPayloadError,
  WebhookSignatureError,
} from "@/server/payments/errors";
import { MockPaymentProvider } from "@/server/payments/mock/provider";
import { signMockPayload } from "@/server/payments/mock/signature";

/**
 * Provedor mock (Fase 5): aprovação/recusa de cartão e verificação de assinatura de
 * webhook. A suíte de forja (sem/errada/adulterada) prova que o mock recusa como um
 * gateway real recusaria.
 */

const base = {
  orderId: "ord_1",
  orderNumber: "SRN-2026-000001",
  amountCents: 24900,
  subtotalCents: 24900,
  discountCents: 0,
  shippingCents: 0,
  installments: 1,
  customer: { name: "Alice", email: "alice@example.com", cpf: null },
  items: [{ sku: "SKU-TESTE", name: "Produto de teste", quantity: 1 }],
};

describe("MockPaymentProvider — createCharge", () => {
  it("cartão tok_approved aprova na hora, com últimos 4 dígitos", async () => {
    const r = await MockPaymentProvider.createCharge({
      ...base,
      method: PaymentMethod.CREDIT_CARD,
      cardToken: "tok_approved",
    });
    expect(r.status).toBe(PaymentStatus.PAID);
    expect(r.card?.last4).toBe("4242");
    expect(r.externalId).toMatch(/^mock_ch_/);
  });

  it("recusa cartão (fail-closed): tok_declined e qualquer token desconhecido", async () => {
    const declined = await MockPaymentProvider.createCharge({
      ...base,
      method: PaymentMethod.CREDIT_CARD,
      cardToken: "tok_declined",
    });
    expect(declined.status).toBe(PaymentStatus.FAILED);
    expect(declined.failureReason).toBe("card_declined");

    const unknown = await MockPaymentProvider.createCharge({
      ...base,
      method: PaymentMethod.CREDIT_CARD,
      cardToken: "tok_o_que_for",
    });
    expect(unknown.status).toBe(PaymentStatus.FAILED);
  });

  it("pix nasce PENDING com QR e expiração futura", async () => {
    const r = await MockPaymentProvider.createCharge({
      ...base,
      method: PaymentMethod.PIX,
    });
    expect(r.status).toBe(PaymentStatus.PENDING);
    expect(r.pix?.qrCode).toBeTruthy();
    expect(r.pix!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("boleto nasce PENDING com URL e código de barras", async () => {
    const r = await MockPaymentProvider.createCharge({
      ...base,
      method: PaymentMethod.BOLETO,
    });
    expect(r.status).toBe(PaymentStatus.PENDING);
    expect(r.boleto?.url).toContain("boleto");
    expect(r.boleto?.barcode).toBeTruthy();
  });
});

// Helper: contexto de webhook com a assinatura no header (como a rota monta).
function ctxWith(signature: string | null) {
  const headers = new Headers();
  if (signature !== null) headers.set("x-webhook-signature", signature);
  return { headers, pathSecret: null };
}

describe("MockPaymentProvider — verifyWebhook (assinatura)", () => {
  const payload = JSON.stringify({
    id: "evt_1",
    type: "charge.paid",
    data: { chargeId: "mock_ch_abc" },
  });

  it("aceita assinatura válida", async () => {
    await expect(
      MockPaymentProvider.verifyWebhook(payload, ctxWith(signMockPayload(payload))),
    ).resolves.toBeUndefined();
  });

  it("rejeita assinatura ausente", async () => {
    await expect(
      MockPaymentProvider.verifyWebhook(payload, ctxWith(null)),
    ).rejects.toThrow(WebhookSignatureError);
  });

  it("rejeita assinatura errada", async () => {
    await expect(
      MockPaymentProvider.verifyWebhook(payload, ctxWith("assinatura-invalida")),
    ).rejects.toThrow(WebhookSignatureError);
  });

  it("rejeita corpo adulterado (assinatura não bate mais)", async () => {
    const sig = signMockPayload(payload);
    const tampered = payload.replace("mock_ch_abc", "mock_ch_evil");
    await expect(
      MockPaymentProvider.verifyWebhook(tampered, ctxWith(sig)),
    ).rejects.toThrow(WebhookSignatureError);
  });

  it("ignora o segredo de path (a chave HMAC nunca vai na URL)", async () => {
    await expect(
      MockPaymentProvider.verifyWebhook(payload, {
        headers: ctxWith(signMockPayload(payload)).headers,
        pathSecret: "qualquer-coisa",
      }),
    ).resolves.toBeUndefined();
  });
});

describe("MockPaymentProvider — parseWebhookPayload (normalização)", () => {
  it("normaliza evento válido", () => {
    const event = MockPaymentProvider.parseWebhookPayload({
      id: "evt_1",
      type: "charge.paid",
      data: { chargeId: "mock_ch_abc" },
    });
    expect(event.externalEventId).toBe("evt_1");
    expect(event.externalId).toBe("mock_ch_abc");
    expect(event.status).toBe(PaymentStatus.PAID);
  });

  it("sem chargeId → WebhookPayloadError", () => {
    expect(() =>
      MockPaymentProvider.parseWebhookPayload({ id: "evt_2", type: "charge.paid", data: {} }),
    ).toThrow(WebhookPayloadError);
  });

  it("tipo de evento desconhecido → WebhookPayloadError", () => {
    expect(() =>
      MockPaymentProvider.parseWebhookPayload({
        id: "evt_3",
        type: "charge.explodiu",
        data: { chargeId: "mock_ch_abc" },
      }),
    ).toThrow(WebhookPayloadError);
  });
});

describe("MockPaymentProvider — listInstallmentOptions (paridade dev com D6)", () => {
  it("1x–6x, tudo sem juros, parcela = floor(base/n)", async () => {
    const options = await MockPaymentProvider.listInstallmentOptions!(29890);
    expect(options).toHaveLength(6);
    expect(options[0]).toEqual({
      installments: 1,
      totalCents: 29890,
      installmentCents: 29890,
      interestCents: 0,
    });
    expect(options[2]).toEqual({
      installments: 3,
      totalCents: 29890,
      installmentCents: Math.floor(29890 / 3),
      interestCents: 0,
    });
    expect(options.every((o) => o.interestCents === 0)).toBe(true);
  });
});
