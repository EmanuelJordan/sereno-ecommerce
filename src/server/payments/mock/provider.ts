import { randomBytes } from "node:crypto";
import { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { WebhookPayloadError, WebhookSignatureError } from "../errors";
import type {
  ChargeResult,
  CreateChargeInput,
  PaymentProvider,
  WebhookContext,
  WebhookEvent,
} from "../types";
import { verifyMockSignature } from "./signature";

/**
 * Provedor de pagamento MOCK — simula um gateway real enquanto o definitivo não é
 * escolhido, mas com a MESMA disciplina de segurança (assinatura de webhook,
 * idempotência, PAN fora do servidor). Comportamento:
 *  - CREDIT_CARD: resolve SÍNCRONO pelo token — `tok_approved` aprova,
 *    `tok_declined` (ou qualquer outro) recusa. PAN nunca chega aqui.
 *  - PIX / BOLETO: nascem PENDING e só viram PAID por um webhook ASSINADO
 *    (em dev, disparado por `/api/dev/payments/simulate`).
 */

const PIX_TTL_MS = 30 * 60 * 1000; // 30 min
const BOLETO_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 3 dias

function newChargeId(): string {
  return `mock_ch_${randomBytes(12).toString("hex")}`;
}

// Mapeia o tipo do evento → status resultante do pagamento.
const EVENT_STATUS: Record<string, PaymentStatus> = {
  "charge.paid": PaymentStatus.PAID,
  "charge.failed": PaymentStatus.FAILED,
  "charge.expired": PaymentStatus.EXPIRED,
  "charge.refunded": PaymentStatus.REFUNDED,
};

interface MockWebhookPayload {
  id: unknown;
  type: unknown;
  data: unknown;
}

export const MockPaymentProvider: PaymentProvider = {
  name: "mock",

  async createCharge(input: CreateChargeInput): Promise<ChargeResult> {
    const externalId = newChargeId();

    if (input.method === PaymentMethod.CREDIT_CARD) {
      const approved = input.cardToken === "tok_approved";
      return {
        externalId,
        method: input.method,
        status: approved ? PaymentStatus.PAID : PaymentStatus.FAILED,
        card: { brand: "visa", last4: approved ? "4242" : "0002" },
        // Fail-closed: qualquer token que não seja o de aprovação recusa.
        failureReason: approved ? undefined : "card_declined",
      };
    }

    if (input.method === PaymentMethod.PIX) {
      return {
        externalId,
        method: input.method,
        status: PaymentStatus.PENDING,
        pix: {
          qrCode: `00020126mock-pix-${input.orderNumber}-${externalId}`,
          expiresAt: new Date(Date.now() + PIX_TTL_MS),
        },
      };
    }

    // BOLETO
    return {
      externalId,
      method: input.method,
      status: PaymentStatus.PENDING,
      boleto: {
        url: `https://mock.pay/boleto/${externalId}`,
        barcode: `3419${externalId.replace(/\D/g, "").padEnd(20, "0").slice(0, 20)}`,
        expiresAt: new Date(Date.now() + BOLETO_TTL_MS),
      },
    };
  },

  async getChargeStatus(): Promise<PaymentStatus> {
    // O mock não guarda estado próprio — a fonte de verdade é o nosso Payment.
    return PaymentStatus.PENDING;
  },

  async refund(): Promise<void> {
    // No-op no mock (um gateway real chamaria a API de estorno).
  },

  async listInstallmentOptions(baseTotalCents: number) {
    // Paridade de dev com a política D6: 1x–6x, tudo sem juros.
    return Array.from({ length: 6 }, (_, i) => {
      const n = i + 1;
      return {
        installments: n,
        totalCents: baseTotalCents,
        installmentCents: Math.floor(baseTotalCents / n),
        interestCents: 0,
      };
    });
  },

  // A assinatura HMAC sobre o corpo cru É a autenticação do mock. O segredo do
  // path é ignorado de propósito: a chave HMAC jamais entra numa URL (access
  // logs), e o mock não precisa de segunda camada.
  async verifyWebhook(rawBody: string, ctx: WebhookContext): Promise<void> {
    const signature = ctx.headers.get("x-webhook-signature");
    if (!verifyMockSignature(rawBody, signature)) {
      throw new WebhookSignatureError();
    }
  },

  parseWebhookPayload(payload: unknown): WebhookEvent {
    const body = payload as MockWebhookPayload | null;
    const id = body?.id;
    const type = body?.type;
    const data = body?.data as { chargeId?: unknown } | null | undefined;
    const chargeId = data?.chargeId;

    if (typeof id !== "string" || typeof type !== "string" || typeof chargeId !== "string") {
      throw new WebhookPayloadError("Campos obrigatórios do webhook ausentes.");
    }

    const status = EVENT_STATUS[type];
    if (!status) {
      throw new WebhookPayloadError(`Tipo de evento desconhecido: "${type}".`);
    }

    return { externalEventId: id, type, externalId: chargeId, status, raw: body };
  },
};
