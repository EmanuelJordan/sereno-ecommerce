import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkoutRoute } from "@/app/api/checkout/route";
import { GET as productsGET, POST as productsPOST } from "@/app/api/admin/products/route";
import { PATCH as productPATCH } from "@/app/api/admin/products/[id]/route";
import { POST as variantsPOST } from "@/app/api/admin/products/[id]/variants/route";
import { PATCH as variantPATCH } from "@/app/api/admin/variants/[id]/route";
import { POST as stockPOST } from "@/app/api/admin/variants/[id]/stock/route";
import { GET as couponsGET, POST as couponsPOST } from "@/app/api/admin/coupons/route";
import { PATCH as couponPATCH } from "@/app/api/admin/coupons/[id]/route";
import { GET as ordersGET } from "@/app/api/admin/orders/route";
import { POST as statusPOST } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { POST as shipPOST } from "@/app/api/admin/orders/[orderNumber]/ship/route";
import { env } from "@/env";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { createSession } from "@/server/auth/session";
import { CART_COOKIE } from "@/server/cart/constants";
import { db } from "@/server/db";
import { clearSentEmails, sentEmails } from "@/server/email/memory.provider";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Integração da Fase 6 (admin) contra o `sereno_test`. Verifica: guard requireAdmin
 * (403 CUSTOMER / 401 anônimo), CRUD que grava AdminAuditLog na mesma transação,
 * máquina de estados aplicada nas transições, despacho com tracking e a reposição
 * de estoque no cancelamento/estorno de um pedido já pago.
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

const ctxId = (id: string) => ({ params: Promise.resolve({ id }) });
const ctxOrder = (orderNumber: string) => ({
  params: Promise.resolve({ orderNumber }),
});

/** Cria um usuário com o papel dado e devolve o token de sessão. */
async function makeUser(role: "ADMIN" | "CUSTOMER", email: string) {
  const user = await db.user.create({
    data: { email, passwordHash: "x", role },
  });
  const session = await createSession(user.id);
  return { userId: user.id, token: session.token };
}

async function seedCatalog() {
  const category = await db.category.create({
    data: { slug: "lentes", name: "Lentes" },
  });
  const product = await db.product.create({
    data: {
      slug: "oculos",
      name: "Óculos Sereno",
      images: ["/x.jpg"],
      categoryId: category.id,
      variants: {
        create: [
          { sku: "V-A", name: "A", priceCents: 24900, stockQuantity: 10, position: 0 },
        ],
      },
    },
    include: { variants: true },
  });
  return { categoryId: category.id, product, variant: product.variants[0]! };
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

/** Cria um pedido PAGO (cartão aprovado) de convidado; devolve o número. */
async function paidOrder(variantId: string, quantity = 2): Promise<string> {
  const add = await addItemRoute(
    req("/api/cart/items", { method: "POST", body: { variantId, quantity } }),
  );
  const cart = add.cookies.get(CART_COOKIE)!.value;
  const co = await checkoutRoute(
    req("/api/checkout", {
      method: "POST",
      cart,
      body: {
        email: "cliente@example.com",
        customerName: "Cliente Teste",
        cpf: "52998224725",
        shippingAddress: ADDRESS,
        shippingMethod: "pac",
        paymentMethod: "CREDIT_CARD",
        installments: 1,
        cardToken: "tok_approved",
      },
    }),
  );
  const body = await co.json();
  expect(co.status).toBe(201);
  expect(body.data.status).toBe("PAID");
  return body.data.orderNumber as string;
}

let admin: { userId: string; token: string };

beforeEach(async () => {
  resetAllRateLimiters();
  clearSentEmails();
  admin = await makeUser("ADMIN", "admin@sereno.com.br");
});

// ── Guard ─────────────────────────────────────────────────────────────────────
describe("admin — autorização", () => {
  it("anônimo → 401; CUSTOMER → 403; ADMIN → 200", async () => {
    const anon = await productsGET(req("/api/admin/products"));
    expect(anon.status).toBe(401);

    const customer = await makeUser("CUSTOMER", "user@example.com");
    const forbidden = await productsGET(
      req("/api/admin/products", { session: customer.token }),
    );
    expect(forbidden.status).toBe(403);

    const okRes = await productsGET(
      req("/api/admin/products", { session: admin.token }),
    );
    expect(okRes.status).toBe(200);
  });

  it("mutação sem origin permitido → 403 (mesmo sendo admin)", async () => {
    const { categoryId } = await seedCatalog();
    const res = await productsPOST(
      req("/api/admin/products", {
        method: "POST",
        session: admin.token,
        origin: "https://evil.example",
        body: { slug: "novo", name: "Novo", categoryId },
      }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("bad_origin");
  });
});

// ── Produtos / variações + auditoria ─────────────────────────────────────────
describe("admin — CRUD de catálogo + auditoria", () => {
  it("cria produto e grava AdminAuditLog product.create", async () => {
    const { categoryId } = await seedCatalog();
    const res = await productsPOST(
      req("/api/admin/products", {
        method: "POST",
        session: admin.token,
        body: {
          slug: "novo-oculos",
          name: "Novo Óculos",
          categoryId,
          images: ["/y.jpg"],
        },
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.slug).toBe("novo-oculos");

    const logs = await db.adminAuditLog.findMany({
      where: { action: "product.create" },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.actorUserId).toBe(admin.userId);
    expect(logs[0]!.entityId).toBe(body.data.id);
  });

  it("slug duplicado → 409 slug_taken", async () => {
    const { categoryId } = await seedCatalog();
    const res = await productsPOST(
      req("/api/admin/products", {
        method: "POST",
        session: admin.token,
        body: { slug: "oculos", name: "Colide", categoryId },
      }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("slug_taken");
  });

  it("categoria inexistente → 404 category_not_found", async () => {
    const res = await productsPOST(
      req("/api/admin/products", {
        method: "POST",
        session: admin.token,
        body: { slug: "x", name: "X", categoryId: "nao-existe" },
      }),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("category_not_found");
  });

  it("cria variação com estoque inicial → StockMovement INITIAL + saldo coerente", async () => {
    const { product } = await seedCatalog();
    const res = await variantsPOST(
      req(`/api/admin/products/${product.id}/variants`, {
        method: "POST",
        session: admin.token,
        body: { sku: "V-NEW", priceCents: 19900, initialStock: 7 },
      }),
      ctxId(product.id),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.stockQuantity).toBe(7);

    const moves = await db.stockMovement.findMany({
      where: { variantId: body.data.id },
    });
    expect(moves).toHaveLength(1);
    expect(moves[0]!.reason).toBe("INITIAL");
    expect(moves[0]!.delta).toBe(7);

    const audit = await db.adminAuditLog.count({
      where: { action: "variant.create" },
    });
    expect(audit).toBe(1);
  });

  it("SKU duplicado → 409 sku_taken", async () => {
    const { product } = await seedCatalog();
    const res = await variantsPOST(
      req(`/api/admin/products/${product.id}/variants`, {
        method: "POST",
        session: admin.token,
        body: { sku: "V-A", priceCents: 100 },
      }),
      ctxId(product.id),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("sku_taken");
  });

  it("update de variação não aceita stockQuantity (strict)", async () => {
    const { variant } = await seedCatalog();
    const res = await variantPATCH(
      req(`/api/admin/variants/${variant.id}`, {
        method: "PATCH",
        session: admin.token,
        body: { stockQuantity: 999 },
      }),
      ctxId(variant.id),
    );
    expect(res.status).toBe(422);
  });

  it("update parcial de preço não pode ultrapassar o compareAt persistido → 422", async () => {
    const { product } = await seedCatalog();
    // Cria variação com preço 100,00 e "de" 150,00.
    const created = await variantsPOST(
      req(`/api/admin/products/${product.id}/variants`, {
        method: "POST",
        session: admin.token,
        body: { sku: "V-CMP", priceCents: 10000, compareAtPriceCents: 15000 },
      }),
      ctxId(product.id),
    );
    const variantId = (await created.json()).data.id as string;

    // Sobe SÓ o preço para 200,00 (acima do "de" 150,00) — deve ser rejeitado.
    const res = await variantPATCH(
      req(`/api/admin/variants/${variantId}`, {
        method: "PATCH",
        session: admin.token,
        body: { priceCents: 20000 },
      }),
      ctxId(variantId),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_price");
  });

  it("desativa produto via PATCH + audit product.update", async () => {
    const { product } = await seedCatalog();
    const res = await productPATCH(
      req(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        session: admin.token,
        body: { active: false },
      }),
      ctxId(product.id),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.active).toBe(false);
    expect(
      await db.adminAuditLog.count({ where: { action: "product.update" } }),
    ).toBe(1);
  });
});

// ── Estoque ─────────────────────────────────────────────────────────────────
describe("admin — ajuste de estoque", () => {
  it("ajuste positivo grava ledger + audit e atualiza saldo", async () => {
    const { variant } = await seedCatalog(); // 10
    const res = await stockPOST(
      req(`/api/admin/variants/${variant.id}/stock`, {
        method: "POST",
        session: admin.token,
        body: { delta: 5, reason: "RESTOCK", note: "reposição" },
      }),
      ctxId(variant.id),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.stockQuantity).toBe(15);
    expect(
      await db.adminAuditLog.count({ where: { action: "stock.adjust" } }),
    ).toBe(1);
  });

  it("baixa além do saldo → 409 e NADA é gravado (audit revertido junto)", async () => {
    const { variant } = await seedCatalog(); // 10
    const res = await stockPOST(
      req(`/api/admin/variants/${variant.id}/stock`, {
        method: "POST",
        session: admin.token,
        body: { delta: -50, reason: "ADJUSTMENT" },
      }),
      ctxId(variant.id),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("insufficient_stock");
    // Transação revertida: saldo intacto, sem movimento, sem audit.
    const v = await db.productVariant.findUnique({ where: { id: variant.id } });
    expect(v!.stockQuantity).toBe(10);
    expect(await db.stockMovement.count()).toBe(0);
    expect(await db.adminAuditLog.count()).toBe(0);
  });

  it("razão de sistema (SALE) rejeitada pelo schema → 422", async () => {
    const { variant } = await seedCatalog();
    const res = await stockPOST(
      req(`/api/admin/variants/${variant.id}/stock`, {
        method: "POST",
        session: admin.token,
        body: { delta: 3, reason: "SALE" },
      }),
      ctxId(variant.id),
    );
    expect(res.status).toBe(422);
  });
});

// ── Cupons ────────────────────────────────────────────────────────────────────
describe("admin — cupons", () => {
  it("cria cupom + audit; código duplicado → 409", async () => {
    const res = await couponsPOST(
      req("/api/admin/coupons", {
        method: "POST",
        session: admin.token,
        body: {
          code: "verao20",
          discountType: "PERCENTAGE",
          discountValue: 20,
        },
      }),
    );
    expect(res.status).toBe(201);
    expect((await res.json()).data.code).toBe("VERAO20"); // normalizado

    const dup = await couponsPOST(
      req("/api/admin/coupons", {
        method: "POST",
        session: admin.token,
        body: { code: "VERAO20", discountType: "FIXED", discountValue: 1000 },
      }),
    );
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.code).toBe("coupon_code_taken");

    expect(
      await db.adminAuditLog.count({ where: { action: "coupon.create" } }),
    ).toBe(1);
  });

  it("percentual fora de 1..100 → 422", async () => {
    const res = await couponsPOST(
      req("/api/admin/coupons", {
        method: "POST",
        session: admin.token,
        body: { code: "BUG", discountType: "PERCENTAGE", discountValue: 150 },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("update que tornaria o cupom PERCENTAGE inválido → 422 (não 500)", async () => {
    // Cria FIXED de 5000 centavos.
    const create = await couponsPOST(
      req("/api/admin/coupons", {
        method: "POST",
        session: admin.token,
        body: { code: "FIX50", discountType: "FIXED", discountValue: 5000 },
      }),
    );
    const id = (await create.json()).data.id as string;

    // Troca só o tipo para PERCENTAGE (mantendo o valor 5000 = 5000%).
    const res = await couponPATCH(
      req(`/api/admin/coupons/${id}`, {
        method: "PATCH",
        session: admin.token,
        body: { discountType: "PERCENTAGE" },
      }),
      ctxId(id),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_coupon");
  });

  it("lista cupons", async () => {
    await couponsPOST(
      req("/api/admin/coupons", {
        method: "POST",
        session: admin.token,
        body: { code: "A10", discountType: "PERCENTAGE", discountValue: 10 },
      }),
    );
    const res = await couponsGET(req("/api/admin/coupons", { session: admin.token }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.length).toBe(1);
  });
});

// ── Pedidos: máquina de estados ────────────────────────────────────────────────
describe("admin — pedidos e máquina de estados", () => {
  it("transição inválida → 409 invalid_transition", async () => {
    const { variant } = await seedCatalog();
    const orderNumber = await paidOrder(variant.id);
    const res = await statusPOST(
      req(`/api/admin/orders/${orderNumber}/status`, {
        method: "POST",
        session: admin.token,
        body: { to: "DELIVERED" }, // PAID → DELIVERED não é permitido
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("invalid_transition");
  });

  it("definir PAID/SHIPPED manualmente → 409 manual_status_forbidden", async () => {
    const { variant } = await seedCatalog();
    const orderNumber = await paidOrder(variant.id);
    for (const to of ["PAID", "SHIPPED"]) {
      const res = await statusPOST(
        req(`/api/admin/orders/${orderNumber}/status`, {
          method: "POST",
          session: admin.token,
          body: { to },
        }),
        ctxOrder(orderNumber),
      );
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("manual_status_forbidden");
    }
  });

  it("PAID → PROCESSING grava histórico com o admin + audit", async () => {
    const { variant } = await seedCatalog();
    const orderNumber = await paidOrder(variant.id);
    const res = await statusPOST(
      req(`/api/admin/orders/${orderNumber}/status`, {
        method: "POST",
        session: admin.token,
        body: { to: "PROCESSING", note: "separando" },
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe("PROCESSING");

    const order = await db.order.findUnique({
      where: { orderNumber },
      select: { id: true },
    });
    const hist = await db.orderStatusHistory.findFirst({
      where: { orderId: order!.id, toStatus: "PROCESSING" },
    });
    expect(hist!.createdByUserId).toBe(admin.userId);
    expect(
      await db.adminAuditLog.count({ where: { action: "order.processing" } }),
    ).toBe(1);
  });

  it("ship: PAID → SHIPPED grava tracking, shippedAt e audit order.ship", async () => {
    const { variant } = await seedCatalog();
    const orderNumber = await paidOrder(variant.id);
    const res = await shipPOST(
      req(`/api/admin/orders/${orderNumber}/ship`, {
        method: "POST",
        session: admin.token,
        body: { shippingCarrier: "Correios", trackingCode: "BR123456789BR" },
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe("SHIPPED");
    expect(body.data.trackingCode).toBe("BR123456789BR");
    expect(body.data.shippedAt).not.toBeNull();

    expect(
      await db.adminAuditLog.count({ where: { action: "order.ship" } }),
    ).toBe(1);

    // Provider mock não implementa registerTracking → caminho de gateway é
    // pulado sem efeitos colaterais: nada de needsAttention nem audit de falha.
    const order = await db.order.findUniqueOrThrow({ where: { orderNumber } });
    expect(order.needsAttention).toBe(false);
    expect(
      await db.adminAuditLog.count({
        where: { action: "order.tracking_gateway_failed" },
      }),
    ).toBe(0);
  });

  it("ship de pedido não despachável (PENDING) → 409 order_not_shippable", async () => {
    // Pedido PIX fica PENDING_PAYMENT (não pago).
    const { variant } = await seedCatalog();
    const add = await addItemRoute(
      req("/api/cart/items", { method: "POST", body: { variantId: variant.id, quantity: 1 } }),
    );
    const cart = add.cookies.get(CART_COOKIE)!.value;
    const co = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        cart,
        body: {
          email: "c@example.com",
          customerName: "C",
          cpf: "52998224725",
          shippingAddress: ADDRESS,
          shippingMethod: "pac",
          paymentMethod: "PIX",
          installments: 1,
        },
      }),
    );
    const orderNumber = (await co.json()).data.orderNumber as string;

    const res = await shipPOST(
      req(`/api/admin/orders/${orderNumber}/ship`, {
        method: "POST",
        session: admin.token,
        body: { shippingCarrier: "Correios", trackingCode: "X" },
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("order_not_shippable");
  });
});

// ── Pedidos: cancelamento/estorno repõem estoque ──────────────────────────────
describe("admin — cancelamento/estorno repõem estoque", () => {
  it("REFUNDED de um pedido pago repõe o estoque (RETURN) e marca pagamento", async () => {
    const { variant } = await seedCatalog(); // 10
    const orderNumber = await paidOrder(variant.id, 2); // baixa p/ 8

    const before = await db.productVariant.findUnique({ where: { id: variant.id } });
    expect(before!.stockQuantity).toBe(8);

    const res = await statusPOST(
      req(`/api/admin/orders/${orderNumber}/status`, {
        method: "POST",
        session: admin.token,
        body: { to: "REFUNDED", note: "cliente desistiu" },
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(200);

    const after = await db.productVariant.findUnique({ where: { id: variant.id } });
    expect(after!.stockQuantity).toBe(10); // reposto

    const returns = await db.stockMovement.count({ where: { reason: "RETURN" } });
    expect(returns).toBe(1);

    const payment = await db.payment.findFirst({
      where: { order: { orderNumber } },
    });
    expect(payment!.status).toBe("REFUNDED");
    expect(
      await db.adminAuditLog.count({ where: { action: "order.refunded" } }),
    ).toBe(1);
  });

  it("CANCELED de um pedido pago repõe o estoque (CANCELLATION) e seta canceledAt", async () => {
    const { variant } = await seedCatalog();
    const orderNumber = await paidOrder(variant.id, 3); // baixa p/ 7

    const res = await statusPOST(
      req(`/api/admin/orders/${orderNumber}/status`, {
        method: "POST",
        session: admin.token,
        body: { to: "CANCELED" },
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(200);

    const after = await db.productVariant.findUnique({ where: { id: variant.id } });
    expect(after!.stockQuantity).toBe(10);
    expect(
      await db.stockMovement.count({ where: { reason: "CANCELLATION" } }),
    ).toBe(1);

    const order = await db.order.findUnique({ where: { orderNumber } });
    expect(order!.canceledAt).not.toBeNull();

    // Cancelar um pedido PAGO devolve o dinheiro: o pagamento vira REFUNDED
    // (senão o dinheiro ficaria retido com o pedido cancelado).
    const payment = await db.payment.findFirst({
      where: { order: { orderNumber } },
    });
    expect(payment!.status).toBe("REFUNDED");
  });
});

// ── Listagem ──────────────────────────────────────────────────────────────────
describe("admin — listagem de pedidos", () => {
  it("filtra por status e devolve paginação", async () => {
    const { variant } = await seedCatalog();
    await paidOrder(variant.id, 1);

    const res = await ordersGET(
      req("/api/admin/orders?status=PAID&page=1&pageSize=10", {
        session: admin.token,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.total).toBe(1);
    expect(body.data.orders[0].status).toBe("PAID");
    expect(body.data.page).toBe(1);
  });
});

// ── Logística: prazo, extraviado e estorno sem reposição ──────────────────────
describe("admin — logística e extraviado", () => {
  /** Postar um pedido (PAID → SHIPPED) via a rota de despacho. */
  async function ship(orderNumber: string, trackingCode: string) {
    const res = await shipPOST(
      req(`/api/admin/orders/${orderNumber}/ship`, {
        method: "POST",
        session: admin.token,
        body: { shippingCarrier: "Correios", trackingCode },
      }),
      ctxOrder(orderNumber),
    );
    expect(res.status).toBe(200);
  }

  /** Aplicar uma transição de status via a rota; devolve a resposta. */
  function transition(orderNumber: string, to: string) {
    return statusPOST(
      req(`/api/admin/orders/${orderNumber}/status`, {
        method: "POST",
        session: admin.token,
        body: { to },
      }),
      ctxOrder(orderNumber),
    );
  }

  it("pedido pago recebe prazo de postagem (shipDeadlineAt > paidAt)", async () => {
    const { variant } = await seedCatalog();
    const orderNumber = await paidOrder(variant.id, 1);

    const order = await db.order.findUniqueOrThrow({ where: { orderNumber } });
    expect(order.paidAt).not.toBeNull();
    expect(order.shipDeadlineAt).not.toBeNull();
    expect(order.shipDeadlineAt!.getTime()).toBeGreaterThan(order.paidAt!.getTime());
  });

  it("postado → extraviado não estorna nem mexe no estoque", async () => {
    const { variant } = await seedCatalog(); // 10
    const orderNumber = await paidOrder(variant.id, 2); // baixa p/ 8
    await ship(orderNumber, "BR000000001BR");

    const res = await transition(orderNumber, "EXTRAVIADO");
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe("EXTRAVIADO");

    const v = await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(v.stockQuantity).toBe(8); // inalterado (mercadoria não voltou)
    const payment = await db.payment.findFirst({ where: { order: { orderNumber } } });
    expect(payment!.status).toBe("PAID"); // extravio sozinho não devolve dinheiro
  });

  it("extraviado → estornado devolve o dinheiro mas NÃO repõe estoque", async () => {
    const { variant } = await seedCatalog(); // 10
    const orderNumber = await paidOrder(variant.id, 2); // baixa p/ 8
    await ship(orderNumber, "BR000000002BR");
    await transition(orderNumber, "EXTRAVIADO");

    const res = await transition(orderNumber, "REFUNDED");
    expect(res.status).toBe(200);

    const v = await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(v.stockQuantity).toBe(8); // NÃO reposto — o pacote sumiu no transporte
    expect(
      await db.stockMovement.count({
        where: { reason: "RETURN", order: { orderNumber } },
      }),
    ).toBe(0);

    const payment = await db.payment.findFirst({ where: { order: { orderNumber } } });
    expect(payment!.status).toBe("REFUNDED"); // dinheiro volta ao cliente
    expect(
      await db.adminAuditLog.count({ where: { action: "order.refunded" } }),
    ).toBe(1);
  });

  it("regressão: postado → estornado (não extraviado) ainda repõe o estoque", async () => {
    const { variant } = await seedCatalog(); // 10
    const orderNumber = await paidOrder(variant.id, 2); // baixa p/ 8
    await ship(orderNumber, "BR000000003BR");

    const res = await transition(orderNumber, "REFUNDED");
    expect(res.status).toBe(200);

    const v = await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(v.stockQuantity).toBe(10); // reposto (item retornável, não perdido)
    expect(
      await db.stockMovement.count({
        where: { reason: "RETURN", order: { orderNumber } },
      }),
    ).toBe(1);
  });

  it("pedido pago dispara o aviso ao sócio quando OPS_EMAIL está configurado", async () => {
    const { variant } = await seedCatalog();
    // env é o objeto validado (a forma sancionada de ler config); aqui, só no
    // teste, sobrescrevemos e restauramos para exercitar o caminho opt-in.
    const original = env.OPS_EMAIL;
    env.OPS_EMAIL = "logistica@sereno.test";
    try {
      const orderNumber = await paidOrder(variant.id, 1);
      const ops = sentEmails.find((e) => e.to === "logistica@sereno.test");
      expect(ops).toBeDefined();
      expect(ops!.subject).toContain(orderNumber);
      expect(ops!.subject.toLowerCase()).toContain("postar");
    } finally {
      env.OPS_EMAIL = original;
    }
  });
});
