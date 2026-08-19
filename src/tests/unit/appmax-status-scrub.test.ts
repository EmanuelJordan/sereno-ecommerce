import { describe, expect, it } from "vitest";
import { PaymentStatus } from "@/generated/prisma/enums";
import { scrubWebhookPayload } from "@/server/payments/appmax/scrub";
import {
  APPMAX_EVENT_CANDIDATE,
  eventRequiresConfirmation,
  mapAppmaxOrderStatus,
} from "@/server/payments/appmax/status";

/**
 * Mapa de status Appmax → PaymentStatus (a integração Appmax) e scrub de PII de
 * webhook (§11.2). Os dois são pura tabela/função — a suíte congela as decisões
 * críticas (autorizado ≠ pago; PII nunca persiste).
 */

describe("mapAppmaxOrderStatus", () => {
  it("⚠ autorizado é PENDING, nunca PAID (antifraude em andamento)", () => {
    expect(mapAppmaxOrderStatus("autorizado")).toBe(PaymentStatus.PENDING);
  });

  it("aprovado/integrado/pendente_integracao confirmam pagamento", () => {
    expect(mapAppmaxOrderStatus("aprovado")).toBe(PaymentStatus.PAID);
    expect(mapAppmaxOrderStatus("integrado")).toBe(PaymentStatus.PAID);
    expect(mapAppmaxOrderStatus("pendente_integracao")).toBe(PaymentStatus.PAID);
  });

  it("recusas e estorno", () => {
    expect(mapAppmaxOrderStatus("cancelado")).toBe(PaymentStatus.FAILED);
    expect(mapAppmaxOrderStatus("recusado_por_risco")).toBe(PaymentStatus.FAILED);
    expect(mapAppmaxOrderStatus("estornado")).toBe(PaymentStatus.REFUNDED);
  });

  it("chargebacks são conhecidos mas sem transição automática (null)", () => {
    expect(mapAppmaxOrderStatus("chargeback_em_tratativa")).toBeNull();
    expect(mapAppmaxOrderStatus("chargeback_vencido")).toBeNull();
  });

  it("status desconhecido → undefined (quem chama loga e não transiciona)", () => {
    expect(mapAppmaxOrderStatus("status_novo_da_appmax")).toBeUndefined();
    expect(mapAppmaxOrderStatus(null)).toBeUndefined();
  });
});

describe("APPMAX_EVENT_CANDIDATE / eventRequiresConfirmation", () => {
  it("não há evento único de pago: os três gatilhos são PAID", () => {
    expect(APPMAX_EVENT_CANDIDATE.order_approved).toBe(PaymentStatus.PAID);
    expect(APPMAX_EVENT_CANDIDATE.order_paid).toBe(PaymentStatus.PAID);
    expect(APPMAX_EVENT_CANDIDATE.order_paid_by_pix).toBe(PaymentStatus.PAID);
  });

  it("eventos de rastro (autorizado/chargeback) não disparam reconsulta", () => {
    expect(eventRequiresConfirmation("order_authorized")).toBe(false);
    expect(eventRequiresConfirmation("order_authorized_with_delay")).toBe(false);
    expect(eventRequiresConfirmation("order_chargeback_in_treatment")).toBe(false);
  });

  it("evento desconhecido não dispara reconsulta (quota)", () => {
    expect(eventRequiresConfirmation("evento_misterioso")).toBe(false);
  });

  it("gatilhos de transição disparam reconsulta", () => {
    expect(eventRequiresConfirmation("order_approved")).toBe(true);
    expect(eventRequiresConfirmation("order_pix_expired")).toBe(true);
    expect(eventRequiresConfirmation("payment_not_authorized")).toBe(true);
    expect(eventRequiresConfirmation("order_refund")).toBe(true);
  });
});

describe("scrubWebhookPayload (LGPD)", () => {
  it("derruba subárvores de PII (customer, partner_merchant) e mantém o operacional", () => {
    const scrubbed = scrubWebhookPayload({
      event: "order_approved",
      data: {
        order_id: 123,
        status: "aprovado",
        total: 24900,
        customer: { name: "Alice", email: "alice@x.com", cpf: "12345678901" },
      },
      partner_merchant: { merchant_email: "socio@x.com" },
    }) as Record<string, unknown>;

    const data = scrubbed.data as Record<string, unknown>;
    expect(data.order_id).toBe(123);
    expect(data.status).toBe("aprovado");
    expect(data.total).toBe(24900);
    expect(data.customer).toBe("[pii removida]");
    expect(scrubbed.partner_merchant).toBe("[pii removida]");
  });

  it("derruba chaves-folha de PII onde quer que apareçam (shape flat)", () => {
    const scrubbed = scrubWebhookPayload({
      data: {
        order_id: 9,
        email: "fulano@x.com",
        phone: "51999999999",
        document_number: "12345678901",
        street: "Rua X",
        paid_at: "2026-07-31 12:00:00",
      },
    }) as { data: Record<string, unknown> };

    expect(scrubbed.data.email).toBe("[pii removida]");
    expect(scrubbed.data.phone).toBe("[pii removida]");
    expect(scrubbed.data.document_number).toBe("[pii removida]");
    expect(scrubbed.data.street).toBe("[pii removida]");
    expect(scrubbed.data.order_id).toBe(9);
    expect(scrubbed.data.paid_at).toBe("2026-07-31 12:00:00");
  });

  it("atravessa arrays e preserva primitivos", () => {
    const scrubbed = scrubWebhookPayload({
      data: {
        products: [{ sku: "CRUISER-1", quantity: 2, holder_name: "Alice" }],
      },
    }) as { data: { products: Array<Record<string, unknown>> } };

    expect(scrubbed.data.products[0]!.sku).toBe("CRUISER-1");
    expect(scrubbed.data.products[0]!.quantity).toBe(2);
    expect(scrubbed.data.products[0]!.holder_name).toBe("[pii removida]");
  });
});
