import { describe, expect, it } from "vitest";
import {
  buildNewOrderOpsEmail,
  buildOrderConfirmationEmail,
  buildOrderShippedEmail,
} from "@/server/email/messages";

/**
 * E-mail de confirmação (Fase 5) — foco em não deixar dado do cliente/catálogo
 * injetar HTML no corpo (o destinatário e o conteúdo são atacáveis no checkout).
 */
const base = {
  orderNumber: "SRN-2026-000001",
  email: "cliente@example.com",
  subtotalCents: 24900,
  shippingCents: 0,
  discountCents: 0,
  totalCents: 24900,
  items: [
    { productName: "Óculos", variantName: "Preto", quantity: 1, totalCents: 24900 },
  ],
};

describe("buildOrderConfirmationEmail", () => {
  it("escapa HTML em customerName (anti-injeção/phishing)", () => {
    const msg = buildOrderConfirmationEmail({
      ...base,
      customerName: '<img src=x onerror="alert(1)">',
    });
    expect(msg.html).not.toContain("<img src=x");
    expect(msg.html).toContain("&lt;img");
  });

  it("escapa HTML no nome do produto/variação", () => {
    const msg = buildOrderConfirmationEmail({
      ...base,
      customerName: "Alice",
      items: [
        { productName: "<b>promo</b>", variantName: null, quantity: 1, totalCents: 100 },
      ],
    });
    expect(msg.html).not.toContain("<b>promo</b>");
    expect(msg.html).toContain("&lt;b&gt;promo");
  });

  it("preenche destinatário, assunto com o número e total formatado", () => {
    const msg = buildOrderConfirmationEmail({ ...base, customerName: "Alice" });
    expect(msg.to).toBe("cliente@example.com");
    expect(msg.subject).toContain("SRN-2026-000001");
    expect(msg.text).toContain("R$");
  });

  it("mostra o código do cupom na linha de desconto quando há desconto", () => {
    const msg = buildOrderConfirmationEmail({
      ...base,
      customerName: "Alice",
      discountCents: 2000,
      couponCode: "BEMVINDO10",
      totalCents: 22900,
    });
    expect(msg.text).toContain("BEMVINDO10");
    expect(msg.html).toContain("BEMVINDO10");
    expect(msg.text).toContain("-R$");
  });

  it("inclui o bloco de próximos passos (texto + HTML)", () => {
    const msg = buildOrderConfirmationEmail({ ...base, customerName: "Alice" });
    expect(msg.text).toContain("Próximos passos");
    expect(msg.text).toContain("dias úteis");
    expect(msg.html).toContain("Próximos passos");
  });
});

describe("buildNewOrderOpsEmail (aviso ao sócio)", () => {
  const ops = {
    to: "logistica@sereno.test",
    orderNumber: "SRN-2026-000007",
    customerName: "Alice Silva",
    customerEmail: "cliente@example.com",
    totalCents: 30000,
    shipDeadlineAt: new Date("2026-01-07T23:59:59-03:00"),
    shippingAddress: {
      recipientName: "Alice Silva",
      street: "Rua A",
      number: "100",
      district: "Centro",
      city: "São Paulo",
      state: "SP",
      cep: "01000-000",
    },
    items: [{ productName: "Óculos", variantName: "Preto", quantity: 2 }],
  };

  it("vai para a caixa de operações, com o prazo no assunto", () => {
    const msg = buildNewOrderOpsEmail(ops);
    expect(msg.to).toBe("logistica@sereno.test");
    expect(msg.subject).toContain("SRN-2026-000007");
    expect(msg.subject).toContain("07/01/2026");
  });

  it("traz itens, total e endereço de entrega", () => {
    const msg = buildNewOrderOpsEmail(ops);
    expect(msg.text).toContain("Óculos");
    expect(msg.text).toContain("R$");
    expect(msg.text).toContain("São Paulo");
    expect(msg.html).toContain("Centro");
  });

  it("escapa HTML em campos atacáveis (nome do cliente)", () => {
    const msg = buildNewOrderOpsEmail({
      ...ops,
      customerName: '<img src=x onerror="alert(1)">',
    });
    expect(msg.html).not.toContain("<img src=x");
    expect(msg.html).toContain("&lt;img");
  });
});

describe("buildOrderShippedEmail", () => {
  const shipped = {
    orderNumber: "SRN-2026-000042",
    email: "cliente@example.com",
    customerName: "Alice",
    shippingCarrier: "Correios",
    trackingCode: "BR123456789BR",
    items: [
      { productName: "Óculos", variantName: "Preto", quantity: 1 },
    ],
  };

  it("inclui transportadora e código de rastreio (texto + HTML)", () => {
    const msg = buildOrderShippedEmail(shipped);
    expect(msg.subject).toContain("SRN-2026-000042");
    expect(msg.text).toContain("Correios");
    expect(msg.text).toContain("BR123456789BR");
    expect(msg.html).toContain("BR123456789BR");
  });

  it("escapa HTML em campos atacáveis (rastreio/nome)", () => {
    const msg = buildOrderShippedEmail({
      ...shipped,
      customerName: '<img src=x onerror="alert(1)">',
      trackingCode: "<script>bad</script>",
    });
    expect(msg.html).not.toContain("<img src=x");
    expect(msg.html).not.toContain("<script>bad");
    expect(msg.html).toContain("&lt;script&gt;bad");
  });
});
