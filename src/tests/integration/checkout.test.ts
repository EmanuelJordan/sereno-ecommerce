import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkoutRoute } from "@/app/api/checkout/route";
import { GET as orderRoute } from "@/app/api/orders/[orderNumber]/route";
import { POST as webhookRoute } from "@/app/api/webhooks/payments/[provider]/[secret]/route";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { CART_COOKIE } from "@/server/cart/constants";
import { db } from "@/server/db";
import { clearSentEmails, sentEmails } from "@/server/email/memory.provider";
import { signMockPayload } from "@/server/payments/mock/signature";
import { processPendingPaymentEvents } from "@/server/payments/webhook-handler";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Integração da Fase 5 (checkout + pedidos + mock payment) contra o `sereno_test`.
 * Cobre o "teste E2E sagrado": carrinho → checkout Pix → PENDING → webhook assinado
 * → PAID + estoque decrementado + e-mail; replay sem efeito duplo; cartão recusado;
 * forja de webhook; e a consulta de pedido anti-IDOR.
 */

const ORIGIN = "http://localhost:3000";
const url = (path: string) => `${ORIGIN}${path}`;

interface ReqOpts {
  method?: string;
  body?: unknown;
  cart?: string;
  session?: string;
  origin?: string | false;
}

function req(path: string, opts: ReqOpts = {}) {
  const headers: Record<string, string> = {};
  const cookies: string[] = [];
  if (opts.cart) cookies.push(`${CART_COOKIE}=${opts.cart}`);
  if (opts.session) cookies.push(`${SESSION_COOKIE}=${opts.session}`);
  if (cookies.length) headers.cookie = cookies.join("; ");
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.origin !== false) {
    headers.origin = typeof opts.origin === "string" ? opts.origin : ORIGIN;
  }
  return new NextRequest(url(path), {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const ctxOrder = (orderNumber: string) => ({
  params: Promise.resolve({ orderNumber }),
});

// O mock autentica por HMAC e IGNORA o segredo do path (é camada da Appmax);
// qualquer segmento serve para exercitar a rota nova.
const WEBHOOK_SECRET_SEGMENT = "whsec-dummy";
const ctxProvider = (provider: string, secret = WEBHOOK_SECRET_SEGMENT) => ({
  params: Promise.resolve({ provider, secret }),
});

/**
 * A rota responde 200 ANTES de processar (contrato de gateway real); em teste o
 * `after()` é no-op — este helper roda a fase B pendente de forma determinística.
 */
async function drainWebhookEvents(): Promise<void> {
  await processPendingPaymentEvents();
}

/** Produto ativo: A (estoque 10, R$ 249,00), B (estoque 5, R$ 159,00). */
async function seedProduct() {
  const category = await db.category.create({ data: { slug: "cat", name: "Cat" } });
  const product = await db.product.create({
    data: {
      slug: "oculos",
      name: "Óculos Sereno",
      images: ["/x.jpg"],
      categoryId: category.id,
      variants: {
        create: [
          { sku: "V-A", name: "A", priceCents: 24900, stockQuantity: 10, position: 0 },
          { sku: "V-B", name: "B", priceCents: 15900, stockQuantity: 5, position: 1 },
        ],
      },
    },
    include: { variants: true },
  });
  const bySku = (sku: string) => product.variants.find((v) => v.sku === sku)!;
  return { A: bySku("V-A"), B: bySku("V-B") };
}

const ADDRESS = {
  recipientName: "Alice Silva",
  cep: "01311-000",
  street: "Av. Paulista",
  number: "1000",
  district: "Bela Vista",
  city: "São Paulo",
  state: "SP",
  phone: "11999998888",
};

function checkoutBody(over: Record<string, unknown> = {}) {
  return {
    email: "alice@example.com",
    customerName: "Alice Silva",
    cpf: "52998224725",
    shippingAddress: ADDRESS,
    shippingMethod: "pac",
    paymentMethod: "PIX",
    installments: 1,
    ...over,
  };
}

/** Monta um carrinho de convidado com uma variante e devolve o cookie assinado. */
async function guestCartWith(variantId: string, quantity = 1): Promise<string> {
  const res = await addItemRoute(
    req("/api/cart/items", { method: "POST", body: { variantId, quantity } }),
  );
  return res.cookies.get(CART_COOKIE)!.value;
}

const VALID_USER = {
  password: "senha-super-123",
  acceptTerms: true as const,
};
async function registerCustomer(email: string): Promise<string> {
  const res = await register(
    req("/api/auth/register", {
      method: "POST",
      body: { ...VALID_USER, email },
    }),
  );
  expect(res.status).toBe(201);
  return res.cookies.get(SESSION_COOKIE)!.value;
}

/** Faz o checkout de convidado e devolve o corpo + o número do pedido. */
async function checkoutGuest(cart: string, over: Record<string, unknown> = {}) {
  const res = await checkoutRoute(
    req("/api/checkout", { method: "POST", body: checkoutBody(over), cart }),
  );
  const body = await res.json();
  return { res, body };
}

/** Constrói um NextRequest de webhook com corpo cru e assinatura opcional. */
function webhookRequest(
  provider: string,
  payloadObj: unknown,
  opts: { signature?: string | null; signWith?: string } = {},
) {
  const raw =
    typeof opts.signWith === "string"
      ? opts.signWith
      : JSON.stringify(payloadObj);
  const body = JSON.stringify(payloadObj);
  const headers: Record<string, string> = { "content-type": "application/json" };
  const signature =
    opts.signature !== undefined ? opts.signature : signMockPayload(raw);
  if (signature) headers["x-webhook-signature"] = signature;
  return new NextRequest(
    url(`/api/webhooks/payments/${provider}/${WEBHOOK_SECRET_SEGMENT}`),
    { method: "POST", headers, body },
  );
}

/** Lê o externalId (id da cobrança mock) do pagamento de um pedido. */
async function chargeIdOf(orderNumber: string): Promise<string> {
  const payment = await db.payment.findFirst({
    where: { order: { orderNumber } },
    select: { externalId: true },
  });
  return payment!.externalId!;
}

beforeEach(() => {
  resetAllRateLimiters();
  clearSentEmails();
});

describe("checkout — E2E sagrado (pix → webhook → PAID)", () => {
  it("pix: cria pedido PENDING sem baixar estoque; webhook assinado confirma, baixa estoque e envia e-mail", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 2);

    const { res, body } = await checkoutGuest(cart, { paymentMethod: "PIX" });
    expect(res.status).toBe(201);
    expect(body.ok).toBe(true);
    const orderNumber = body.data.orderNumber as string;
    expect(orderNumber).toMatch(/^SRN-\d{4}-\d{6}$/);
    expect(body.data.status).toBe("PENDING_PAYMENT");
    expect(body.data.payment.status).toBe("PENDING");
    expect(body.data.payment.pix.qrCode).toBeTruthy();
    // Carrinho consumido: cookie limpo.
    expect(res.cookies.get(CART_COOKIE)?.value).toBe("");

    // Estoque intacto (sem reserva no checkout).
    const before = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(before!.stockQuantity).toBe(10);

    // Webhook assinado: charge.paid.
    const chargeId = await chargeIdOf(orderNumber);
    const wh = await webhookRoute(
      webhookRequest("mock", {
        id: "evt_paid_1",
        type: "charge.paid",
        data: { chargeId },
      }),
      ctxProvider("mock"),
    );
    expect(wh.status).toBe(200);
    // Contrato de gateway real: a rota GRAVA e responde; a transição roda depois.
    expect((await wh.json()).data.outcome).toBe("recorded");

    const pending = await db.order.findUnique({
      where: { orderNumber },
      select: { status: true },
    });
    expect(pending!.status).toBe("PENDING_PAYMENT"); // ainda não processado

    await drainWebhookEvents();

    // Pedido PAID, estoque baixado, ledger SALE, e-mail enviado.
    const order = await db.order.findUnique({
      where: { orderNumber },
      select: { status: true, paidAt: true, needsAttention: true },
    });
    expect(order!.status).toBe("PAID");
    expect(order!.paidAt).not.toBeNull();
    expect(order!.needsAttention).toBe(false);

    const after = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(after!.stockQuantity).toBe(8); // 10 - 2

    const sales = await db.stockMovement.count({ where: { reason: "SALE" } });
    expect(sales).toBe(1);

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe("alice@example.com");
    expect(sentEmails[0]!.subject).toContain(orderNumber);
  });

  it("replay do MESMO webhook é duplicata: não baixa estoque de novo nem reenvia e-mail", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 2);
    const { body } = await checkoutGuest(cart, { paymentMethod: "PIX" });
    const orderNumber = body.data.orderNumber as string;
    const chargeId = await chargeIdOf(orderNumber);

    const event = {
      id: "evt_paid_dup",
      type: "charge.paid",
      data: { chargeId },
    };
    const first = await webhookRoute(
      webhookRequest("mock", event),
      ctxProvider("mock"),
    );
    expect((await first.json()).data.outcome).toBe("recorded");
    await drainWebhookEvents();

    const replay = await webhookRoute(
      webhookRequest("mock", event),
      ctxProvider("mock"),
    );
    expect(replay.status).toBe(200);
    expect((await replay.json()).data.outcome).toBe("duplicate");
    await drainWebhookEvents(); // nada pendente — não reprocessa

    const after = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(after!.stockQuantity).toBe(8); // ainda 10 - 2 (uma vez só)
    expect(await db.stockMovement.count({ where: { reason: "SALE" } })).toBe(1);
    expect(sentEmails).toHaveLength(1);
  });

  it("dupla confirmação com IDs de evento DISTINTOS: a 2ª é no-op (claim atômico), sem baixa dupla nem 2º e-mail", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 2);
    const { body } = await checkoutGuest(cart, { paymentMethod: "PIX" });
    const orderNumber = body.data.orderNumber as string;
    const chargeId = await chargeIdOf(orderNumber);

    // Dois eventos DIFERENTES para a mesma cobrança: o guard de PaymentEvent (por
    // id de evento) NÃO os deduplica — quem segura é o claim atômico em markOrderPaid.
    const first = await webhookRoute(
      webhookRequest("mock", { id: "evt_x", type: "charge.paid", data: { chargeId } }),
      ctxProvider("mock"),
    );
    expect((await first.json()).data.outcome).toBe("recorded");

    const second = await webhookRoute(
      webhookRequest("mock", { id: "evt_y", type: "charge.paid", data: { chargeId } }),
      ctxProvider("mock"),
    );
    expect(second.status).toBe(200);
    expect((await second.json()).data.outcome).toBe("recorded"); // id distinto → aceito

    await drainWebhookEvents(); // processa os dois; o 2º é no-op pelo claim

    const stock = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(stock!.stockQuantity).toBe(8); // baixa uma vez só
    expect(await db.stockMovement.count({ where: { reason: "SALE" } })).toBe(1);
    expect(sentEmails).toHaveLength(1);
  });
});

describe("checkout — cartão síncrono", () => {
  it("cartão aprovado (tok_approved): PAID na hora, estoque baixado e e-mail", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 3);
    const { res, body } = await checkoutGuest(cart, {
      paymentMethod: "CREDIT_CARD",
      cardToken: "tok_approved",
    });
    expect(res.status).toBe(201);
    expect(body.data.status).toBe("PAID");
    expect(body.data.payment.status).toBe("PAID");
    expect(body.data.payment.card.last4).toBe("4242");

    const stock = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(stock!.stockQuantity).toBe(7); // 10 - 3
    expect(sentEmails).toHaveLength(1);
  });

  it("cartão recusado (tok_declined): 402, pedido PAYMENT_FAILED, estoque intacto, sem e-mail", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);
    const { res, body } = await checkoutGuest(cart, {
      paymentMethod: "CREDIT_CARD",
      cardToken: "tok_declined",
    });
    expect(res.status).toBe(402);
    expect(body.error.code).toBe("payment_declined");

    const order = await db.order.findFirst({ select: { status: true } });
    expect(order!.status).toBe("PAYMENT_FAILED");
    const stock = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(stock!.stockQuantity).toBe(10); // nada baixado
    expect(sentEmails).toHaveLength(0);
  });
});

describe("checkout — totais no servidor", () => {
  it("PAC grátis acima de R$ 300 (subtotal do banco, nunca do cliente)", async () => {
    const { A } = await seedProduct(); // R$ 249,00
    const cart = await guestCartWith(A.id, 2); // 49800 > 30000
    const { body } = await checkoutGuest(cart);
    expect(body.data.subtotalCents).toBe(49800);
    expect(body.data.shippingCents).toBe(0); // PAC grátis
    expect(body.data.totalCents).toBe(49800);
  });

  it("PAC cotado pelo CEP (sudeste) abaixo do limite de frete grátis", async () => {
    const { B } = await seedProduct(); // R$ 159,00
    const cart = await guestCartWith(B.id, 1); // 15900 < 30000
    const { body } = await checkoutGuest(cart); // CEP 01311-000 → sudeste → PAC 1990
    expect(body.data.subtotalCents).toBe(15900);
    expect(body.data.shippingCents).toBe(1990);
    expect(body.data.totalCents).toBe(17890);
  });

  it("SEDEX é mais caro que o PAC para o mesmo destino", async () => {
    const { B } = await seedProduct();
    const cart = await guestCartWith(B.id, 1);
    const { body } = await checkoutGuest(cart, { shippingMethod: "sedex" });
    expect(body.data.shippingCents).toBe(3490); // sudeste SEDEX
    expect(body.data.totalCents).toBe(19390);
  });

  it("método de frete inexistente → 409 shipping_method_unavailable", async () => {
    const { B } = await seedProduct();
    const cart = await guestCartWith(B.id, 1);
    const res = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        body: checkoutBody({ shippingMethod: "drone" }),
        cart,
      }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("shipping_method_unavailable");
    expect(await db.order.count()).toBe(0); // transação revertida
  });
});

describe("checkout — validação e revalidação", () => {
  it("carrinho vazio → 422 cart_empty", async () => {
    await seedProduct();
    const res = await checkoutRoute(
      req("/api/checkout", { method: "POST", body: checkoutBody() }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("cart_empty");
  });

  it("item acima do estoque no momento do checkout → 409 item_unavailable", async () => {
    const { A } = await seedProduct(); // estoque 10
    const cart = await guestCartWith(A.id, 5);
    await db.productVariant.update({
      where: { id: A.id },
      data: { stockQuantity: 3 },
    });
    const res = await checkoutRoute(
      req("/api/checkout", { method: "POST", body: checkoutBody(), cart }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("item_unavailable");
    // Nenhum pedido criado (transação revertida).
    expect(await db.order.count()).toBe(0);
  });

  it("origin estranho → 403; corpo inválido → 422; cartão sem token → 422", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);

    const badOrigin = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        body: checkoutBody(),
        cart,
        origin: "https://evil.example",
      }),
    );
    expect(badOrigin.status).toBe(403);

    const invalid = await checkoutRoute(
      req("/api/checkout", { method: "POST", body: { email: "x" }, cart }),
    );
    expect(invalid.status).toBe(422);

    const noToken = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        body: checkoutBody({ paymentMethod: "CREDIT_CARD" }),
        cart,
      }),
    );
    expect(noToken.status).toBe(422);
  });

  it("7x–12x → 422 na borda (teto D6 no schema; sem pedido órfão)", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);
    const before = await db.order.count();

    const res = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        body: checkoutBody({
          paymentMethod: "CREDIT_CARD",
          cardToken: "tok_approved",
          installments: 7,
        }),
        cart,
      }),
    );
    expect(res.status).toBe(422);
    // Rejeitado ANTES de qualquer escrita: nenhum pedido criado.
    expect(await db.order.count()).toBe(before);
  });
});

describe("webhook — forja e oversell", () => {
  it("sem assinatura, assinatura errada e corpo adulterado → 401; pedido segue PENDING", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);
    const { body } = await checkoutGuest(cart, { paymentMethod: "PIX" });
    const orderNumber = body.data.orderNumber as string;
    const chargeId = await chargeIdOf(orderNumber);
    const event = { id: "evt_forge", type: "charge.paid", data: { chargeId } };

    const noSig = await webhookRoute(
      webhookRequest("mock", event, { signature: null }),
      ctxProvider("mock"),
    );
    expect(noSig.status).toBe(401);

    const badSig = await webhookRoute(
      webhookRequest("mock", event, { signature: "assinatura-falsa" }),
      ctxProvider("mock"),
    );
    expect(badSig.status).toBe(401);

    // Assinatura de um corpo diferente do enviado → adulteração.
    const tampered = await webhookRoute(
      webhookRequest("mock", event, {
        signature: signMockPayload(
          JSON.stringify({ id: "evt_forge", type: "charge.failed", data: { chargeId } }),
        ),
      }),
      ctxProvider("mock"),
    );
    expect(tampered.status).toBe(401);

    // Forja não deixa rastro: nenhum evento gravado, pedido intacto.
    expect(await db.paymentEvent.count()).toBe(0);
    const order = await db.order.findUnique({
      where: { orderNumber },
      select: { status: true },
    });
    expect(order!.status).toBe("PENDING_PAYMENT");
  });

  it("provedor desconhecido → 404", async () => {
    const res = await webhookRoute(
      webhookRequest("stripe", { id: "e", type: "charge.paid", data: { chargeId: "x" } }),
      ctxProvider("stripe"),
    );
    expect(res.status).toBe(404);
  });

  it("corpo acima do teto → 413 (não bufferiza corpo gigante não autenticado)", async () => {
    const padding = "x".repeat(70 * 1024); // > 64 KB
    const raw = JSON.stringify({
      id: "evt_big",
      type: "charge.paid",
      data: { chargeId: "mock_ch_x", padding },
    });
    const reqBig = new NextRequest(
      url(`/api/webhooks/payments/mock/${WEBHOOK_SECRET_SEGMENT}`),
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-webhook-signature": signMockPayload(raw),
        },
        body: raw,
      },
    );
    const res = await webhookRoute(reqBig, ctxProvider("mock"));
    expect(res.status).toBe(413);
  });

  it("oversell entre checkout e pagamento: pedido PAID com needsAttention (nunca cancela)", async () => {
    const { A } = await seedProduct(); // estoque 10
    const cart = await guestCartWith(A.id, 5);
    const { body } = await checkoutGuest(cart, { paymentMethod: "PIX" });
    const orderNumber = body.data.orderNumber as string;

    // Estoque zera antes do webhook.
    await db.productVariant.update({
      where: { id: A.id },
      data: { stockQuantity: 0 },
    });

    const chargeId = await chargeIdOf(orderNumber);
    const wh = await webhookRoute(
      webhookRequest("mock", {
        id: "evt_over",
        type: "charge.paid",
        data: { chargeId },
      }),
      ctxProvider("mock"),
    );
    expect(wh.status).toBe(200);
    await drainWebhookEvents();

    const order = await db.order.findUnique({
      where: { orderNumber },
      select: { status: true, needsAttention: true },
    });
    expect(order!.status).toBe("PAID"); // nunca cancela pedido pago
    expect(order!.needsAttention).toBe(true);
    const stock = await db.productVariant.findUnique({
      where: { id: A.id },
      select: { stockQuantity: true },
    });
    expect(stock!.stockQuantity).toBe(0); // não vai negativo
    expect(await db.stockMovement.count({ where: { reason: "SALE" } })).toBe(0);
  });
});

describe("consulta de pedido — anti-IDOR", () => {
  it("convidado: e-mail correto → 200; errado ou ausente → 404", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);
    const { body } = await checkoutGuest(cart, { email: "guest@example.com" });
    const orderNumber = body.data.orderNumber as string;

    const okRes = await orderRoute(
      req(`/api/orders/${orderNumber}?email=guest@example.com`),
      ctxOrder(orderNumber),
    );
    expect(okRes.status).toBe(200);
    const view = await okRes.json();
    expect(view.data.orderNumber).toBe(orderNumber);
    expect(view.data.payment.method).toBe("PIX");
    // Não vaza CPF cifrado nem ids internos.
    expect(view.data.customerCpfEncrypted).toBeUndefined();

    const wrong = await orderRoute(
      req(`/api/orders/${orderNumber}?email=outro@example.com`),
      ctxOrder(orderNumber),
    );
    expect(wrong.status).toBe(404);

    const none = await orderRoute(
      req(`/api/orders/${orderNumber}`),
      ctxOrder(orderNumber),
    );
    expect(none.status).toBe(404);
  });

  it("logado: dono lê sem e-mail; outro usuário → 404", async () => {
    const { A } = await seedProduct();
    const token = await registerCustomer("owner@example.com");
    await addItemRoute(
      req("/api/cart/items", {
        method: "POST",
        body: { variantId: A.id, quantity: 1 },
        session: token,
      }),
    );
    const co = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        body: checkoutBody({ paymentMethod: "PIX" }),
        session: token,
      }),
    );
    const orderNumber = (await co.json()).data.orderNumber as string;

    const ownerRes = await orderRoute(
      req(`/api/orders/${orderNumber}`, { session: token }),
      ctxOrder(orderNumber),
    );
    expect(ownerRes.status).toBe(200);
    // E-mail do pedido é o da CONTA (autoritativo), não o do corpo do checkout.
    expect((await ownerRes.json()).data.email).toBe("owner@example.com");

    const other = await registerCustomer("other@example.com");
    const otherRes = await orderRoute(
      req(`/api/orders/${orderNumber}`, { session: other }),
      ctxOrder(orderNumber),
    );
    expect(otherRes.status).toBe(404);
  });
});
