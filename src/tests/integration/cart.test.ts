import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as register } from "@/app/api/auth/register/route";
import { GET as getCartRoute } from "@/app/api/cart/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import {
  DELETE as removeItemRoute,
  PATCH as patchItemRoute,
} from "@/app/api/cart/items/[variantId]/route";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { CART_COOKIE } from "@/server/cart/constants";
import { db } from "@/server/db";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Integração da Fase 4 (carrinho) contra o `sereno_test`. Exercita os route
 * handlers como funções: montamos NextRequest com cookies (carrinho de convidado
 * e/ou sessão) e inspecionamos status, envelope e cookies. Cobre: add/merge de
 * quantidade, teto de estoque, update/remove, isolamento entre convidados, cookie
 * assinado à prova de adulteração, e a FUSÃO do carrinho de convidado no login.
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

/** Contexto de rota dinâmica [variantId] (params é uma Promise no Next 16). */
const ctx = (variantId: string) => ({ params: Promise.resolve({ variantId }) });

/** Produto ativo com 3 variações: A (estoque 5), B (estoque 3), OFF (inativa). */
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
          { sku: "V-A", name: "A", priceCents: 10000, stockQuantity: 5, position: 0 },
          { sku: "V-B", name: "B", priceCents: 20000, stockQuantity: 3, position: 1 },
          { sku: "V-OFF", name: "Off", priceCents: 30000, stockQuantity: 9, active: false, position: 2 },
        ],
      },
    },
    include: { variants: true },
  });
  const bySku = (sku: string) => product.variants.find((v) => v.sku === sku)!;
  return { category, product, A: bySku("V-A"), B: bySku("V-B"), OFF: bySku("V-OFF") };
}

const VALID = {
  email: "cliente@example.com",
  password: "senha-super-123",
  acceptTerms: true as const,
};

/** Cadastra um CUSTOMER (auto-login) e devolve o token de sessão. */
async function registerCustomer(email = VALID.email): Promise<string> {
  const res = await register(
    req("/api/auth/register", { method: "POST", body: { ...VALID, email } }),
  );
  expect(res.status).toBe(201);
  return res.cookies.get(SESSION_COOKIE)!.value;
}

const add = (body: unknown, opts: ReqOpts = {}) =>
  addItemRoute(req("/api/cart/items", { method: "POST", body, ...opts }));

beforeEach(() => {
  resetAllRateLimiters();
});

describe("carrinho — convidado add/get (Fase 4)", () => {
  it("adiciona item e a view reflete preço, subtotal e itemCount", async () => {
    const { A } = await seedProduct();
    const res = await add({ variantId: A.id, quantity: 2 });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0].variantId).toBe(A.id);
    expect(body.data.items[0].unitPriceCents).toBe(10000);
    expect(body.data.items[0].lineTotalCents).toBe(20000);
    expect(body.data.items[0].quantity).toBe(2);
    expect(body.data.items[0].inStock).toBe(true);
    expect(body.data.subtotalCents).toBe(20000);
    expect(body.data.itemCount).toBe(2);
    // Não vaza o estoque exato (paridade com o catálogo).
    expect(body.data.items[0].stockQuantity).toBeUndefined();

    // Cookie de carrinho assinado foi emitido; GET com ele devolve o mesmo carrinho.
    const cart = res.cookies.get(CART_COOKIE)?.value;
    expect(cart).toBeTruthy();
    const get = await getCartRoute(req("/api/cart", { cart }));
    expect((await get.json()).data.itemCount).toBe(2);
  });

  it("re-adicionar a mesma variante soma a quantidade (uma linha só)", async () => {
    const { A } = await seedProduct();
    const r1 = await add({ variantId: A.id, quantity: 2 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;
    const r2 = await add({ variantId: A.id, quantity: 1 }, { cart });
    const body = await r2.json();
    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0].quantity).toBe(3);
  });

  it("GET sem carrinho devolve carrinho vazio (200)", async () => {
    const res = await getCartRoute(req("/api/cart"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.items).toEqual([]);
    expect(body.data.subtotalCents).toBe(0);
    expect(body.data.itemCount).toBe(0);
  });
});

describe("carrinho — estoque e variante (Fase 4)", () => {
  it("rejeita quantidade acima do estoque (409) sem criar carrinho", async () => {
    const { B } = await seedProduct(); // estoque 3
    const res = await add({ variantId: B.id, quantity: 4 });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("insufficient_stock");
    // Rollback: nenhum carrinho persistido e nenhum cookie emitido.
    expect(res.cookies.get(CART_COOKIE)?.value).toBeFalsy();
    expect(await db.cart.count()).toBe(0);
  });

  it("rejeita quando a soma acumulada passa do estoque; a linha existente fica intacta", async () => {
    const { B } = await seedProduct(); // estoque 3
    const r1 = await add({ variantId: B.id, quantity: 3 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;
    const r2 = await add({ variantId: B.id, quantity: 1 }, { cart });
    expect(r2.status).toBe(409);
    const get = await getCartRoute(req("/api/cart", { cart }));
    expect((await get.json()).data.items[0].quantity).toBe(3);
  });

  it("rejeita variante inativa (404) e inexistente (404)", async () => {
    const { OFF } = await seedProduct();
    const inactive = await add({ variantId: OFF.id, quantity: 1 });
    expect(inactive.status).toBe(404);
    expect((await inactive.json()).error.code).toBe("variant_not_found");

    const missing = await add({ variantId: "clzzzzzzzzzzzzzzzzzzzzzzz", quantity: 1 });
    expect(missing.status).toBe(404);
  });

  it("variante desativada após adicionada: view sinaliza indisponível, PATCH 404, DELETE ok", async () => {
    const { A } = await seedProduct();
    const r1 = await add({ variantId: A.id, quantity: 1 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;
    // Admin desativa a variante que já está no carrinho.
    await db.productVariant.update({ where: { id: A.id }, data: { active: false } });

    // GET ainda mostra a linha, mas como não atendível.
    const get = await getCartRoute(req("/api/cart", { cart }));
    const body = await get.json();
    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0].inStock).toBe(false);

    // PATCH rejeita (fora do catálogo) → 404 variant_not_found...
    const patch = await patchItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "PATCH", body: { quantity: 2 }, cart }),
      ctx(A.id),
    );
    expect(patch.status).toBe(404);
    expect((await patch.json()).error.code).toBe("variant_not_found");

    // ...mas o item ainda pode ser removido.
    const del = await removeItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "DELETE", cart }),
      ctx(A.id),
    );
    expect(del.status).toBe(200);
    expect((await del.json()).data.items).toHaveLength(0);
  });

  it("linha sinaliza indisponível quando o saldo cai abaixo da quantidade", async () => {
    const { A } = await seedProduct(); // estoque 5
    const r1 = await add({ variantId: A.id, quantity: 4 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;
    expect((await (await getCartRoute(req("/api/cart", { cart }))).json()).data.items[0].inStock).toBe(true);

    await db.productVariant.update({ where: { id: A.id }, data: { stockQuantity: 2 } });
    const get = await getCartRoute(req("/api/cart", { cart }));
    expect((await get.json()).data.items[0].inStock).toBe(false); // 2 < 4
  });
});

describe("carrinho — update/remove (Fase 4)", () => {
  it("PATCH define a quantidade absoluta; acima do estoque → 409; item ausente → 404", async () => {
    const { A, B } = await seedProduct();
    const r1 = await add({ variantId: A.id, quantity: 2 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;

    const ok = await patchItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "PATCH", body: { quantity: 4 }, cart }),
      ctx(A.id),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).data.items[0].quantity).toBe(4);

    const over = await patchItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "PATCH", body: { quantity: 6 }, cart }),
      ctx(A.id),
    );
    expect(over.status).toBe(409);

    // B nunca foi adicionado a este carrinho.
    const absent = await patchItemRoute(
      req(`/api/cart/items/${B.id}`, { method: "PATCH", body: { quantity: 1 }, cart }),
      ctx(B.id),
    );
    expect(absent.status).toBe(404);
    expect((await absent.json()).error.code).toBe("item_not_found");
  });

  it("PATCH sem carrinho algum → 404 cart_not_found (consistente com DELETE)", async () => {
    const { A } = await seedProduct();
    const res = await patchItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "PATCH", body: { quantity: 1 } }),
      ctx(A.id),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("cart_not_found");
  });

  it("DELETE remove o item e é idempotente; sem carrinho → 404", async () => {
    const { A } = await seedProduct();
    const r1 = await add({ variantId: A.id, quantity: 2 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;

    const del = await removeItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "DELETE", cart }),
      ctx(A.id),
    );
    expect(del.status).toBe(200);
    expect((await del.json()).data.items).toHaveLength(0);

    // Remover de novo: idempotente (ainda 200, carrinho vazio).
    const again = await removeItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "DELETE", cart }),
      ctx(A.id),
    );
    expect(again.status).toBe(200);

    // Sem cookie de carrinho → não há carrinho → 404.
    const noCart = await removeItemRoute(
      req(`/api/cart/items/${A.id}`, { method: "DELETE" }),
      ctx(A.id),
    );
    expect(noCart.status).toBe(404);
    expect((await noCart.json()).error.code).toBe("cart_not_found");
  });
});

describe("carrinho — segurança (Fase 4)", () => {
  it("carrinhos de convidados diferentes são isolados", async () => {
    const { A, B } = await seedProduct();
    const r1 = await add({ variantId: A.id, quantity: 1 });
    const r2 = await add({ variantId: B.id, quantity: 1 });
    const c1 = r1.cookies.get(CART_COOKIE)!.value;
    const c2 = r2.cookies.get(CART_COOKIE)!.value;
    expect(c1).not.toBe(c2);

    const g1 = await getCartRoute(req("/api/cart", { cart: c1 }));
    const g2 = await getCartRoute(req("/api/cart", { cart: c2 }));
    expect((await g1.json()).data.items.map((i: { variantId: string }) => i.variantId)).toEqual([A.id]);
    expect((await g2.json()).data.items.map((i: { variantId: string }) => i.variantId)).toEqual([B.id]);
    expect(await db.cart.count()).toBe(2);
  });

  it("cookie de carrinho adulterado é tratado como sem carrinho", async () => {
    const { A } = await seedProduct();
    const r1 = await add({ variantId: A.id, quantity: 1 });
    const cart = r1.cookies.get(CART_COOKIE)!.value;
    const last = cart.slice(-1);
    const tampered = cart.slice(0, -1) + (last === "A" ? "B" : "A");

    const get = await getCartRoute(req("/api/cart", { cart: tampered }));
    expect((await get.json()).data.items).toHaveLength(0);
  });

  it("origin-check bloqueia mutação de origem estranha (403)", async () => {
    const { A } = await seedProduct();
    const res = await add({ variantId: A.id, quantity: 1 }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("bad_origin");
  });

  it("validação: quantidade 0, fracionária ou campo extra → 422", async () => {
    const zero = await add({ variantId: "x", quantity: 0 });
    expect(zero.status).toBe(422);
    const frac = await add({ variantId: "x", quantity: 1.5 });
    expect(frac.status).toBe(422);
    const extra = await add({ variantId: "x", quantity: 1, foo: 1 });
    expect(extra.status).toBe(422);
  });
});

describe("carrinho — usuário logado e fusão no login (Fase 4)", () => {
  it("usuário logado tem carrinho por conta; cookie de convidado é ignorado", async () => {
    const { A, B } = await seedProduct();
    const token = await registerCustomer();

    // Adiciona logado: cria o carrinho da conta, sem emitir cookie de convidado.
    const r = await add({ variantId: A.id, quantity: 1 }, { session: token });
    expect(r.status).toBe(200);
    expect(r.cookies.get(CART_COOKIE)?.value).toBeFalsy();

    const g = await getCartRoute(req("/api/cart", { session: token }));
    expect((await g.json()).data.items.map((i: { variantId: string }) => i.variantId)).toEqual([A.id]);

    // Um carrinho de convidado à parte não contamina o da conta.
    const guestAdd = await add({ variantId: B.id, quantity: 1 });
    const guestCookie = guestAdd.cookies.get(CART_COOKIE)!.value;
    const g2 = await getCartRoute(req("/api/cart", { session: token, cart: guestCookie }));
    expect((await g2.json()).data.items.map((i: { variantId: string }) => i.variantId)).toEqual([A.id]);
  });

  it("garante no máximo UM carrinho por usuário (várias adições, um carrinho)", async () => {
    const { A, B } = await seedProduct();
    const token = await registerCustomer();
    await add({ variantId: A.id, quantity: 1 }, { session: token });
    await add({ variantId: B.id, quantity: 2 }, { session: token });

    const g = await getCartRoute(req("/api/cart", { session: token }));
    expect((await g.json()).data.items).toHaveLength(2);
    // Duas variantes, mas um único carrinho de conta.
    expect(await db.cart.count({ where: { userId: { not: null } } })).toBe(1);
  });

  it("no login, funde o carrinho de convidado no da conta (quantidades somadas)", async () => {
    const { A, B } = await seedProduct(); // A estoque 5, B estoque 3

    // Conta com carrinho pré-existente: A x2.
    const token = await registerCustomer("merge@example.com");
    await add({ variantId: A.id, quantity: 2 }, { session: token });
    await logout(req("/api/auth/logout", { method: "POST", session: token }));

    // Convidado monta A x1, B x3.
    const gr1 = await add({ variantId: A.id, quantity: 1 });
    const guestCookie = gr1.cookies.get(CART_COOKIE)!.value;
    await add({ variantId: B.id, quantity: 3 }, { cart: guestCookie });

    // Login carregando o cookie de convidado.
    const loginRes = await login(
      req("/api/auth/login", {
        method: "POST",
        body: { email: "merge@example.com", password: VALID.password },
        cart: guestCookie,
      }),
    );
    expect(loginRes.status).toBe(200);
    const session = loginRes.cookies.get(SESSION_COOKIE)!.value;
    // Cookie de convidado é limpo.
    expect(loginRes.cookies.get(CART_COOKIE)?.value).toBe("");

    // Carrinho da conta = união com quantidades somadas: A 2+1=3, B 3.
    const g = await getCartRoute(req("/api/cart", { session }));
    const items = (await g.json()).data.items as Array<{ variantId: string; quantity: number }>;
    const qty = Object.fromEntries(items.map((i) => [i.variantId, i.quantity]));
    expect(qty[A.id]).toBe(3);
    expect(qty[B.id]).toBe(3);

    // Carrinho de convidado foi consumido; sobra só o da conta.
    expect(await db.cart.findFirst({ where: { userId: null } })).toBeNull();
    expect(await db.cart.count()).toBe(1);
  });

  it("no cadastro, reivindica o carrinho de convidado para a nova conta", async () => {
    const { A } = await seedProduct();
    const gr = await add({ variantId: A.id, quantity: 2 });
    const guestCookie = gr.cookies.get(CART_COOKIE)!.value;

    const regRes = await register(
      req("/api/auth/register", {
        method: "POST",
        body: { ...VALID, email: "novo@example.com" },
        cart: guestCookie,
      }),
    );
    expect(regRes.status).toBe(201);
    expect(regRes.cookies.get(CART_COOKIE)?.value).toBe(""); // limpo
    const session = regRes.cookies.get(SESSION_COOKIE)!.value;

    const g = await getCartRoute(req("/api/cart", { session }));
    expect((await g.json()).data.itemCount).toBe(2);
    expect(await db.cart.count()).toBe(1); // guest consumido → só o da conta
  });

  it("a fusão NUNCA reduz a quantidade que a conta já tinha (estoque só limita o acréscimo)", async () => {
    const { A } = await seedProduct(); // estoque 5
    const token = await registerCustomer("shrink@example.com");
    await add({ variantId: A.id, quantity: 5 }, { session: token }); // conta: A x5 (no limite)
    await logout(req("/api/auth/logout", { method: "POST", session: token }));

    // Estoque cai para 3 depois; convidado também tem A x1.
    await db.productVariant.update({ where: { id: A.id }, data: { stockQuantity: 3 } });
    const gr = await add({ variantId: A.id, quantity: 1 });
    const guestCookie = gr.cookies.get(CART_COOKIE)!.value;

    const loginRes = await login(
      req("/api/auth/login", {
        method: "POST",
        body: { email: "shrink@example.com", password: VALID.password },
        cart: guestCookie,
      }),
    );
    const session = loginRes.cookies.get(SESSION_COOKIE)!.value;

    const g = await getCartRoute(req("/api/cart", { session }));
    const items = (await g.json()).data.items as Array<{
      variantId: string;
      quantity: number;
      inStock: boolean;
    }>;
    const line = items.find((i) => i.variantId === A.id)!;
    // Mantém 5 (o +1 do convidado não coube no estoque 3, mas nada foi reduzido).
    expect(line.quantity).toBe(5);
    // 5 > estoque 3 → sinalizado como não atendível; o checkout revalida.
    expect(line.inStock).toBe(false);
  });
});
