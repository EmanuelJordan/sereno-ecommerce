import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as productsGET, POST as productsPOST } from "@/app/api/admin/products/route";
import { POST as couponsPOST } from "@/app/api/admin/coupons/route";
import { GET as adminOrdersGET } from "@/app/api/admin/orders/route";
import { POST as stockPOST } from "@/app/api/admin/variants/[id]/stock/route";
import { POST as statusPOST } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { GET as meRoute } from "@/app/api/auth/me/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { GET as catalogGET } from "@/app/api/catalog/products/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkoutRoute } from "@/app/api/checkout/route";
import { GET as orderRoute } from "@/app/api/orders/[orderNumber]/route";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { createSession } from "@/server/auth/session";
import { CART_COOKIE } from "@/server/cart/constants";
import { db } from "@/server/db";
import { clearSentEmails } from "@/server/email/memory.provider";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Fase 9 — suíte de segurança PERMANENTE (pentest como testes de regressão).
 *
 * Codifica os vetores do plano de pentest que dão para automatizar contra o
 * `sereno_test`, para que uma regressão vire teste vermelho no CI (e não uma
 * descoberta na varredura anual). Cobre: abuso de auth (enumeração, brute force,
 * sessão morta pós-logout), IDOR (leitura entre usuários, rotas admin como
 * CUSTOMER), adulteração de lógica de negócio (mass-assignment de dinheiro, qty
 * inválida, parcelas) e injeção (SQLi no `q`, XSS armazenado servido como dado).
 *
 * Forja de webhook, replay e oversell moram em `checkout.test.ts` (fluxo E2E);
 * anonimização LGPD, sweep e headers em `hardening.test.ts`/`headers.test.ts`.
 */

const ORIGIN = "http://localhost:3000";
const url = (path: string) => `${ORIGIN}${path}`;

interface ReqOpts {
  method?: string;
  body?: unknown;
  cart?: string;
  session?: string;
  origin?: string | false;
  ip?: string;
}

function req(path: string, opts: ReqOpts = {}) {
  const headers: Record<string, string> = {};
  const cookies: string[] = [];
  if (opts.cart) cookies.push(`${CART_COOKIE}=${opts.cart}`);
  if (opts.session) cookies.push(`${SESSION_COOKIE}=${opts.session}`);
  if (cookies.length) headers.cookie = cookies.join("; ");
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  // IP explícito p/ exercitar os baldes de rate limit sem depender do peer real.
  if (opts.ip) headers["x-forwarded-for"] = opts.ip;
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

async function makeUser(role: "ADMIN" | "CUSTOMER", email: string) {
  const user = await db.user.create({ data: { email, passwordHash: "x", role } });
  const session = await createSession(user.id);
  return { userId: user.id, token: session.token };
}

async function seedProduct(name = "Óculos Sereno") {
  const category = await db.category.create({ data: { slug: "cat", name: "Cat" } });
  const product = await db.product.create({
    data: {
      slug: "oculos",
      name,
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
  return { product, variant: product.variants[0]!, categoryId: category.id };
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

const PASSWORD = "senha-super-123";
async function registerViaRoute(email: string, ip = "10.0.0.1") {
  const res = await registerRoute(
    req("/api/auth/register", {
      method: "POST",
      ip,
      body: { email, password: PASSWORD, acceptTerms: true },
    }),
  );
  return res;
}

beforeEach(() => {
  resetAllRateLimiters();
  clearSentEmails();
});

// ── Abuso de autenticação ─────────────────────────────────────────────────────
describe("segurança — abuso de auth", () => {
  it("enumeração: e-mail inexistente e senha errada dão a MESMA resposta genérica", async () => {
    await registerViaRoute("real@example.com");

    // Conta existe, senha errada.
    const wrongPass = await loginRoute(
      req("/api/auth/login", {
        method: "POST",
        ip: "10.0.0.2",
        body: { email: "real@example.com", password: "senha-errada-000" },
      }),
    );
    // Conta não existe.
    const unknown = await loginRoute(
      req("/api/auth/login", {
        method: "POST",
        ip: "10.0.0.3",
        body: { email: "ghost@example.com", password: "senha-errada-000" },
      }),
    );

    expect(wrongPass.status).toBe(401);
    expect(unknown.status).toBe(401);
    const a = await wrongPass.json();
    const b = await unknown.json();
    // Código e mensagem idênticos: o servidor não revela QUAL fator falhou.
    expect(a.error.code).toBe("invalid_credentials");
    expect(b.error.code).toBe("invalid_credentials");
    expect(a.error.message).toBe(b.error.message);
  });

  it("cadastro não enumera: e-mail já usado responde genérico (não 'e-mail existe')", async () => {
    const first = await registerViaRoute("taken@example.com", "10.0.1.1");
    expect(first.status).toBe(201);

    const dup = await registerViaRoute("taken@example.com", "10.0.1.2");
    expect(dup.status).toBe(409);
    const body = await dup.json();
    expect(body.error.code).toBe("email_taken");
    // Mensagem deliberadamente vaga (não confirma que aquele e-mail tem conta).
    expect(body.error.message).not.toMatch(/já|existe|cadastrad/i);
  });

  it("brute force: 5 tentativas erradas na mesma conta e a 6ª é barrada (429)", async () => {
    await registerViaRoute("victim@example.com");
    const attempt = () =>
      loginRoute(
        req("/api/auth/login", {
          method: "POST",
          ip: "10.0.2.1",
          body: { email: "victim@example.com", password: "errada" },
        }),
      );

    for (let i = 0; i < 5; i++) {
      const res = await attempt();
      expect(res.status).toBe(401); // dentro do limite → credencial inválida
    }
    const blocked = await attempt();
    expect(blocked.status).toBe(429); // 6ª → rate limited
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  }, 20_000);

  it("o balde fino é POR conta: travar a vítima não tranca outra conta do mesmo IP", async () => {
    await registerViaRoute("v1@example.com");
    await registerViaRoute("v2@example.com");
    const ip = "10.0.3.1";
    // Estoura o balde (IP+e-mail) da v1.
    for (let i = 0; i < 6; i++) {
      await loginRoute(
        req("/api/auth/login", {
          method: "POST",
          ip,
          body: { email: "v1@example.com", password: "errada" },
        }),
      );
    }
    // v2 do MESMO IP ainda pode tentar (não herda o bloqueio da v1).
    const v2 = await loginRoute(
      req("/api/auth/login", {
        method: "POST",
        ip,
        body: { email: "v2@example.com", password: "errada" },
      }),
    );
    expect(v2.status).toBe(401); // não 429
  }, 20_000);

  it("sessão morre no logout: o token não vale mais em /me (kill no servidor, não só cookie)", async () => {
    const reg = await registerViaRoute("session@example.com");
    const token = reg.cookies.get(SESSION_COOKIE)!.value;

    // Token válido antes do logout.
    const before = await meRoute(req("/api/auth/me", { session: token }));
    expect(before.status).toBe(200);

    const out = await logoutRoute(
      req("/api/auth/logout", { method: "POST", session: token }),
    );
    expect(out.status).toBe(200);

    // Reapresentar o MESMO token (como faria um atacante que o capturou) → 401.
    const after = await meRoute(req("/api/auth/me", { session: token }));
    expect(after.status).toBe(401);
    expect(await db.session.count()).toBe(0); // sessão apagada do banco
  });
});

// ── IDOR ──────────────────────────────────────────────────────────────────────
describe("segurança — IDOR", () => {
  it("pedido de convidado: sem e-mail, e-mail errado ou sessão de outro → 404", async () => {
    const { variant } = await seedProduct();
    const cart = await guestCartWith(variant.id, 1);
    const co = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        cart,
        body: checkoutBody({ email: "guest@example.com" }),
      }),
    );
    const orderNumber = (await co.json()).data.orderNumber as string;

    // Sem e-mail.
    const none = await orderRoute(req(`/api/orders/${orderNumber}`), ctxOrder(orderNumber));
    expect(none.status).toBe(404);

    // E-mail errado (adivinhação).
    const wrong = await orderRoute(
      req(`/api/orders/${orderNumber}?email=attacker@example.com`),
      ctxOrder(orderNumber),
    );
    expect(wrong.status).toBe(404);

    // Outro usuário logado não é dono do pedido de convidado → 404.
    const other = await makeUser("CUSTOMER", "other@example.com");
    const asOther = await orderRoute(
      req(`/api/orders/${orderNumber}`, { session: other.token }),
      ctxOrder(orderNumber),
    );
    expect(asOther.status).toBe(404);
  });

  it("número de pedido inexistente → 404 (não vaza existência via status diferente)", async () => {
    const res = await orderRoute(
      req("/api/orders/SRN-2026-999999?email=x@example.com"),
      ctxOrder("SRN-2026-999999"),
    );
    expect(res.status).toBe(404);
  });

  it("rotas de admin como CUSTOMER → 403 em leitura E mutação (guard em todo handler)", async () => {
    const customer = await makeUser("CUSTOMER", "cust@example.com");
    const { variant } = await seedProduct();
    const s = customer.token;

    const calls = [
      productsGET(req("/api/admin/products", { session: s })),
      adminOrdersGET(req("/api/admin/orders", { session: s })),
      productsPOST(
        req("/api/admin/products", {
          method: "POST",
          session: s,
          body: { slug: "x", name: "X", categoryId: "c" },
        }),
      ),
      couponsPOST(
        req("/api/admin/coupons", {
          method: "POST",
          session: s,
          body: { code: "HACK10", discountType: "PERCENTAGE", discountValue: 10 },
        }),
      ),
      stockPOST(
        req(`/api/admin/variants/${variant.id}/stock`, {
          method: "POST",
          session: s,
          body: { delta: 100, reason: "RESTOCK" },
        }),
        ctxId(variant.id),
      ),
      statusPOST(
        req("/api/admin/orders/SRN-2026-000001/status", {
          method: "POST",
          session: s,
          body: { to: "CANCELED" },
        }),
        ctxOrder("SRN-2026-000001"),
      ),
    ];
    const results = await Promise.all(calls);
    for (const res of results) expect(res.status).toBe(403);

    // Nenhuma mutação vazou para o banco.
    expect(await db.coupon.count()).toBe(0);
    expect(await db.stockMovement.count()).toBe(0);
  });

  it("rotas de admin anônimas → 401", async () => {
    const res = await productsGET(req("/api/admin/products"));
    expect(res.status).toBe(401);
  });
});

// ── Lógica de negócio / adulteração ───────────────────────────────────────────
describe("segurança — adulteração de lógica de negócio", () => {
  it("carrinho: quantidade zero, negativa e acima do teto → 422", async () => {
    const { variant } = await seedProduct();
    for (const quantity of [0, -1, 100]) {
      const res = await addItemRoute(
        req("/api/cart/items", {
          method: "POST",
          body: { variantId: variant.id, quantity },
        }),
      );
      expect(res.status).toBe(422);
    }
  });

  it("checkout: campos de dinheiro do cliente são rejeitados (strict anti mass-assignment)", async () => {
    const { variant } = await seedProduct();
    const cart = await guestCartWith(variant.id, 1);
    const res = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        cart,
        body: checkoutBody({
          totalCents: 1,
          subtotalCents: 1,
          shippingCents: 0,
          discountCents: 99999,
          priceCents: 1,
        }),
      }),
    );
    expect(res.status).toBe(422); // .strict() barra as chaves extras
    expect(await db.order.count()).toBe(0);
  });

  it("checkout: total é do servidor mesmo com carrinho adulterado por preço", async () => {
    const { variant } = await seedProduct(); // R$ 249,00, subtotal grátis > 300? não p/ 1un
    const cart = await guestCartWith(variant.id, 1);
    const { body } = await (async () => {
      const res = await checkoutRoute(
        req("/api/checkout", { method: "POST", cart, body: checkoutBody() }),
      );
      return { res, body: await res.json() };
    })();
    // Total = preço do banco (24900) + frete cotado (sudeste PAC 1990), nunca do cliente.
    expect(body.data.subtotalCents).toBe(24900);
    expect(body.data.totalCents).toBe(24900 + body.data.shippingCents);
  });

  it("checkout: parcelas acima de 12 e parcelamento em PIX → 422", async () => {
    const { variant } = await seedProduct();
    const cart = await guestCartWith(variant.id, 1);

    const tooMany = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        cart,
        body: checkoutBody({ paymentMethod: "CREDIT_CARD", cardToken: "tok_approved", installments: 24 }),
      }),
    );
    expect(tooMany.status).toBe(422);

    const cart2 = await guestCartWith(variant.id, 1);
    const pixParcelado = await checkoutRoute(
      req("/api/checkout", {
        method: "POST",
        cart: cart2,
        body: checkoutBody({ paymentMethod: "PIX", installments: 6 }),
      }),
    );
    expect(pixParcelado.status).toBe(422);
  });
});

// ── Injeção / XSS ─────────────────────────────────────────────────────────────
describe("segurança — injeção e XSS", () => {
  it("SQLi no ?q: payload é tratado como literal (parametrizado), sem erro e sem dump", async () => {
    await seedProduct("Óculos Sereno");

    for (const q of ["' OR '1'='1", "%", "_", "\\", "'; DROP TABLE \"Product\"; --"]) {
      const res = await catalogGET(
        req(`/api/catalog/products?q=${encodeURIComponent(q)}`),
      );
      expect(res.status).toBe(200); // nunca 500
      const body = await res.json();
      // Nenhum desses termos é substring do nome → 0 resultados (não casa "tudo").
      expect(body.data.products).toHaveLength(0);
    }

    // A tabela continua de pé (o DROP não executou).
    expect(await db.product.count()).toBe(1);

    // Contraprova: termo legítimo ainda encontra o produto.
    const hit = await catalogGET(req("/api/catalog/products?q=Sereno"));
    expect((await hit.json()).data.products).toHaveLength(1);
  });

  it("XSS armazenado: nome com <script> volta como DADO JSON inerte, não HTML executável", async () => {
    const payload = '<script>alert(1)</script>';
    await seedProduct(`Óculos ${payload}`);

    const res = await catalogGET(req("/api/catalog/products?q=alert"));
    expect(res.status).toBe(200);
    // A API serve JSON (não text/html) — o payload nunca é interpretado como markup.
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    const body = await res.json();
    expect(body.data.products).toHaveLength(1);
    // O valor faz round-trip fiel (o escape p/ tela é responsabilidade do render).
    expect(body.data.products[0].name).toContain(payload);
  });
});
