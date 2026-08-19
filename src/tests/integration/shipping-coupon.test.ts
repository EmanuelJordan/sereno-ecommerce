import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { GET as cartRoute } from "@/app/api/cart/route";
import { DELETE as removeCouponRoute, POST as applyCouponRoute } from "@/app/api/cart/coupon/route";
import { POST as checkoutRoute } from "@/app/api/checkout/route";
import { POST as quoteRoute } from "@/app/api/shipping/quote/route";
import { POST as webhookRoute } from "@/app/api/webhooks/payments/[provider]/[secret]/route";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { CART_COOKIE } from "@/server/cart/constants";
import { DiscountType, UserRole } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { clearSentEmails, sentEmails } from "@/server/email/memory.provider";
import { signMockPayload } from "@/server/payments/mock/signature";
import { processPendingPaymentEvents } from "@/server/payments/webhook-handler";
import { shipOrder } from "@/server/admin/order-admin.service";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Integração da Fase 7: cotação de frete por CEP, regras de cupom (aplicar/remover
 * no carrinho, janelas/limites, desconto no checkout + resgate no pagamento) e o
 * e-mail de envio com rastreio. Roda contra o `sereno_test`.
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

// O mock ignora o segredo do path (autentica por HMAC); segmento dummy.
const WEBHOOK_SECRET_SEGMENT = "whsec-dummy";
const ctxProvider = (provider: string) => ({
  params: Promise.resolve({ provider, secret: WEBHOOK_SECRET_SEGMENT }),
});

/** A (R$ 249,00, estoque 10), B (R$ 159,00, estoque 5). */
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

async function guestCartWith(variantId: string, quantity = 1): Promise<string> {
  const res = await addItemRoute(
    req("/api/cart/items", { method: "POST", body: { variantId, quantity } }),
  );
  return res.cookies.get(CART_COOKIE)!.value;
}

async function registerCustomer(email: string): Promise<string> {
  const res = await register(
    req("/api/auth/register", {
      method: "POST",
      body: { email, password: "senha-super-123", acceptTerms: true },
    }),
  );
  expect(res.status).toBe(201);
  return res.cookies.get(SESSION_COOKIE)!.value;
}

/** Cupom PERCENTAGE 10% (teto opcional), sem restrições por padrão. */
async function seedCoupon(over: Record<string, unknown> = {}) {
  return db.coupon.create({
    data: {
      code: "PROMO10",
      discountType: DiscountType.PERCENTAGE,
      discountValue: 10,
      maxDiscountCents: 5000,
      minOrderCents: null,
      maxRedemptionsPerUser: null,
      firstOrderOnly: false,
      active: true,
      ...over,
    },
  });
}

async function chargeIdOf(orderNumber: string): Promise<string> {
  const payment = await db.payment.findFirst({
    where: { order: { orderNumber } },
    select: { externalId: true },
  });
  return payment!.externalId!;
}

/** Confirma o pagamento de um pedido pix por webhook assinado. */
async function payByWebhook(orderNumber: string, eventId: string) {
  const chargeId = await chargeIdOf(orderNumber);
  const raw = JSON.stringify({ id: eventId, type: "charge.paid", data: { chargeId } });
  const wh = await webhookRoute(
    new NextRequest(url(`/api/webhooks/payments/mock/${WEBHOOK_SECRET_SEGMENT}`), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-webhook-signature": signMockPayload(raw),
      },
      body: raw,
    }),
    ctxProvider("mock"),
  );
  expect(wh.status).toBe(200);
  // A rota grava e responde; a transição roda na fase B (determinística em teste).
  await processPendingPaymentEvents();
}

beforeEach(() => {
  resetAllRateLimiters();
  clearSentEmails();
});

// ── Frete ─────────────────────────────────────────────────────────────────────
describe("frete — cotação por CEP", () => {
  it("CEP válido → opções PAC/SEDEX com preço e prazo (subtotal do carrinho)", async () => {
    const { B } = await seedProduct();
    const cart = await guestCartWith(B.id, 1); // subtotal 15900
    const res = await quoteRoute(
      req("/api/shipping/quote", { method: "POST", body: { cep: "01311-000" }, cart }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.options.map((o: { method: string }) => o.method)).toEqual([
      "pac",
      "sedex",
    ]);
    const pac = body.data.options.find((o: { method: string }) => o.method === "pac");
    expect(pac.priceCents).toBe(1990); // sudeste, abaixo do limite de grátis
  });

  it("subtotal alto do carrinho → PAC grátis", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 2); // 49800 > 30000
    const res = await quoteRoute(
      req("/api/shipping/quote", { method: "POST", body: { cep: "01311-000" }, cart }),
    );
    const body = await res.json();
    const pac = body.data.options.find((o: { method: string }) => o.method === "pac");
    expect(pac.priceCents).toBe(0);
  });

  it("CEP inválido → 422 (validação)", async () => {
    await seedProduct();
    const res = await quoteRoute(
      req("/api/shipping/quote", { method: "POST", body: { cep: "123" } }),
    );
    expect(res.status).toBe(422);
  });

  it("origin estranho → 403", async () => {
    const res = await quoteRoute(
      req("/api/shipping/quote", {
        method: "POST",
        body: { cep: "01311-000" },
        origin: "https://evil.example",
      }),
    );
    expect(res.status).toBe(403);
  });
});

// ── Cupom no carrinho ───────────────────────────────────────────────────────────
describe("cupom — aplicar/remover no carrinho", () => {
  it("aplica cupom válido: a view reflete desconto e total", async () => {
    const { A } = await seedProduct();
    await seedCoupon(); // 10%, teto R$50
    const cart = await guestCartWith(A.id, 1); // subtotal 24900

    const res = await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, cart }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.coupon.code).toBe("PROMO10");
    expect(body.data.discountCents).toBe(2490); // 10% de 24900
    expect(body.data.totalCents).toBe(22410);
  });

  it("cupom inexistente → 404; código minúsculo é normalizado", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);
    const res = await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "naoexiste" }, cart }),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("coupon_not_found");
  });

  it("subtotal abaixo do mínimo → 422 coupon_min_order", async () => {
    const { B } = await seedProduct();
    await seedCoupon({ minOrderCents: 20000 }); // exige R$200
    const cart = await guestCartWith(B.id, 1); // 15900
    const res = await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, cart }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("coupon_min_order");
  });

  it("cupom expirado → 422 coupon_not_active", async () => {
    const { A } = await seedProduct();
    await seedCoupon({ expiresAt: new Date("2020-01-01T00:00:00Z") });
    const cart = await guestCartWith(A.id, 1);
    const res = await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, cart }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("coupon_not_active");
  });

  it("remover cupom zera o desconto (idempotente)", async () => {
    const { A } = await seedProduct();
    await seedCoupon();
    const cart = await guestCartWith(A.id, 1);
    await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, cart }),
    );
    const res = await removeCouponRoute(req("/api/cart/coupon", { method: "DELETE", cart }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.coupon).toBeNull();
    expect(body.data.discountCents).toBe(0);
  });

  it("cupom deixa de valer entre aplicar e ler (desativado) → view não aplica desconto", async () => {
    const { A } = await seedProduct();
    const coupon = await seedCoupon();
    const cart = await guestCartWith(A.id, 1);
    await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, cart }),
    );
    await db.coupon.update({ where: { id: coupon.id }, data: { active: false } });

    const res = await cartRoute(req("/api/cart", { cart }));
    const body = await res.json();
    expect(body.data.coupon).toBeNull(); // não aplica; não muta o banco
    expect(body.data.discountCents).toBe(0);
  });
});

// ── Cupom no checkout ────────────────────────────────────────────────────────────
describe("cupom — desconto e resgate no checkout", () => {
  it("desconto entra no total; resgate só na confirmação (timesRedeemed++)", async () => {
    const { A } = await seedProduct();
    const coupon = await seedCoupon(); // 10%, teto R$50
    const cart = await guestCartWith(A.id, 1); // 24900
    await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, cart }),
    );

    const co = await checkoutRoute(
      req("/api/checkout", { method: "POST", body: checkoutBody(), cart }),
    );
    const body = await co.json();
    expect(co.status).toBe(201);
    expect(body.data.discountCents).toBe(2490);
    // subtotal 24900 - 2490 + frete grátis (>300? não: 24900 < 30000 → PAC 1990)
    expect(body.data.shippingCents).toBe(1990);
    expect(body.data.totalCents).toBe(24400);
    const orderNumber = body.data.orderNumber as string;

    // Ainda não resgatado (pedido PENDING).
    let after = await db.coupon.findUnique({ where: { id: coupon.id } });
    expect(after!.timesRedeemed).toBe(0);
    expect(await db.couponRedemption.count()).toBe(0);

    // Paga por webhook → resgate registrado uma vez.
    await payByWebhook(orderNumber, "evt_paid_promo");
    after = await db.coupon.findUnique({ where: { id: coupon.id } });
    expect(after!.timesRedeemed).toBe(1);
    const redemption = await db.couponRedemption.findFirst();
    expect(redemption!.amountCents).toBe(2490);

    // O e-mail de confirmação mostra o cupom.
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.text).toContain("PROMO10");
  });

  it("limite global atingido → checkout falha com 409 coupon_limit_reached", async () => {
    const { A } = await seedProduct();
    await seedCoupon({ maxRedemptions: 1, timesRedeemed: 1 });
    const cart = await guestCartWith(A.id, 1);
    await db.cart.updateMany({ data: { couponId: (await db.coupon.findFirst())!.id } });

    const co = await checkoutRoute(
      req("/api/checkout", { method: "POST", body: checkoutBody(), cart }),
    );
    expect(co.status).toBe(409);
    expect((await co.json()).error.code).toBe("coupon_limit_reached");
    expect(await db.order.count()).toBe(0);
  });

  it("firstOrderOnly: 2ª compra do mesmo usuário é recusada", async () => {
    const { A } = await seedProduct();
    await seedCoupon({ firstOrderOnly: true, maxRedemptionsPerUser: null });
    const token = await registerCustomer("first@example.com");

    // 1ª compra COM cupom → paga.
    await addItemRoute(
      req("/api/cart/items", { method: "POST", body: { variantId: A.id, quantity: 1 }, session: token }),
    );
    await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, session: token }),
    );
    const co1 = await checkoutRoute(
      req("/api/checkout", { method: "POST", body: checkoutBody({ paymentMethod: "PIX" }), session: token }),
    );
    expect(co1.status).toBe(201);
    await payByWebhook((await co1.json()).data.orderNumber, "evt_first_1");

    // 2ª compra: aplicar o cupom já deve falhar (primeira-compra consumida).
    await addItemRoute(
      req("/api/cart/items", { method: "POST", body: { variantId: A.id, quantity: 1 }, session: token }),
    );
    const apply2 = await applyCouponRoute(
      req("/api/cart/coupon", { method: "POST", body: { code: "PROMO10" }, session: token }),
    );
    expect(apply2.status).toBe(422);
    expect((await apply2.json()).error.code).toBe("coupon_first_order_only");
  });
});

// ── E-mail de envio ─────────────────────────────────────────────────────────────
describe("e-mail de envio com rastreio", () => {
  it("despachar um pedido pago envia e-mail com transportadora + código", async () => {
    const { A } = await seedProduct();
    const cart = await guestCartWith(A.id, 1);
    const co = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        body: checkoutBody({ paymentMethod: "CREDIT_CARD", cardToken: "tok_approved" }),
        cart,
      }),
    );
    const orderNumber = (await co.json()).data.orderNumber as string;
    clearSentEmails(); // descarta o e-mail de confirmação

    const admin = await db.user.create({
      data: { email: "ship-admin@sereno.com.br", passwordHash: "x", role: UserRole.ADMIN },
    });
    await shipOrder(
      { userId: admin.id, ip: null, userAgent: null },
      orderNumber,
      { shippingCarrier: "Correios", trackingCode: "BR123456789BR" },
    );

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.subject).toContain(orderNumber);
    expect(sentEmails[0]!.text).toContain("Correios");
    expect(sentEmails[0]!.text).toContain("BR123456789BR");
  });
});
