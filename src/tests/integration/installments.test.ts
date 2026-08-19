import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as installmentsRoute } from "@/app/api/checkout/installments/route";
import { CART_COOKIE } from "@/server/cart/constants";
import { db } from "@/server/db";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Rota pública de opções de parcelamento (seletor do checkout). A suíte trava
 * o esqueleto de segurança canônico (origin-check, .strict(), rate limit) e o
 * contrato: valores SEMPRE do servidor (carrinho + frete re-cotado), provider
 * mock devolve 1x–6x sem juros.
 */

const ORIGIN = "http://localhost:3000";

function req(body: unknown, opts: { cart?: string; origin?: string | false } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.cart) headers.cookie = `${CART_COOKIE}=${opts.cart}`;
  if (opts.origin !== false) {
    headers.origin = typeof opts.origin === "string" ? opts.origin : ORIGIN;
  }
  return new NextRequest(`${ORIGIN}/api/checkout/installments`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function seedVariant() {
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
        ],
      },
    },
    include: { variants: true },
  });
  return product.variants[0]!;
}

async function guestCartWith(variantId: string): Promise<string> {
  const res = await addItemRoute(
    new NextRequest(`${ORIGIN}/api/cart/items`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ variantId, quantity: 1 }),
    }),
  );
  return res.cookies.get(CART_COOKIE)!.value;
}

const BODY = { cep: "01311-000", shippingMethod: "pac" };

beforeEach(() => {
  resetAllRateLimiters();
});

describe("POST /api/checkout/installments", () => {
  it("carrinho + frete → 6 opções do mock (1x–6x sem juros, totais do servidor)", async () => {
    const variant = await seedVariant();
    const cart = await guestCartWith(variant.id);

    const res = await installmentsRoute(req(BODY, { cart }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.options).toHaveLength(6);

    const first = json.data.options[0];
    // Base = subtotal (24900) + frete PAC re-cotado no servidor — nunca 24900
    // seco: o preço do frete NÃO veio do cliente.
    expect(first.installments).toBe(1);
    expect(first.totalCents).toBeGreaterThan(24900);
    expect(first.interestCents).toBe(0);
    // Todas as opções do mock cobram o MESMO total (sem juros).
    const totals = new Set(json.data.options.map((o: { totalCents: number }) => o.totalCents));
    expect(totals.size).toBe(1);
  });

  it("carrinho vazio → 422 cart_empty", async () => {
    const res = await installmentsRoute(req(BODY));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error.code).toBe("cart_empty");
  });

  it("CEP inválido → 422 (validação na borda)", async () => {
    const variant = await seedVariant();
    const cart = await guestCartWith(variant.id);
    const res = await installmentsRoute(
      req({ ...BODY, cep: "123" }, { cart }),
    );
    expect(res.status).toBe(422);
  });

  it("método de frete inexistente → 409 shipping_method_unavailable", async () => {
    const variant = await seedVariant();
    const cart = await guestCartWith(variant.id);
    const res = await installmentsRoute(
      req({ ...BODY, shippingMethod: "foguete" }, { cart }),
    );
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error.code).toBe("shipping_method_unavailable");
  });

  it("Origin divergente → 403 (CSRF; ausente é tolerado — clientes não-browser)", async () => {
    const res = await installmentsRoute(
      req(BODY, { origin: "https://evil.example" }),
    );
    expect(res.status).toBe(403);
  });

  it("campo extra no corpo → 422 (.strict, anti mass-assignment)", async () => {
    const variant = await seedVariant();
    const cart = await guestCartWith(variant.id);
    const res = await installmentsRoute(
      req({ ...BODY, totalCents: 1 }, { cart }),
    );
    expect(res.status).toBe(422);
  });

  it("11ª chamada no minuto → 429 (quota do gateway protegida)", async () => {
    const variant = await seedVariant();
    const cart = await guestCartWith(variant.id);
    for (let i = 0; i < 10; i++) {
      const ok = await installmentsRoute(req(BODY, { cart }));
      expect(ok.status).toBe(200);
    }
    const blocked = await installmentsRoute(req(BODY, { cart }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });
});
