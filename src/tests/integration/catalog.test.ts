import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as detailRoute } from "@/app/api/catalog/products/[slug]/route";
import { GET as listRoute } from "@/app/api/catalog/products/route";
import { getProductBySlug, listProducts } from "@/server/services/catalog.service";
import { db } from "@/server/db";

/**
 * Integração da Fase 3 (catálogo) contra o `sereno_test`. Cobre as invariantes:
 * só produtos ativos, em categorias ativas, com variação ativa; filtros por
 * categoria e termo; detalhe por slug; e o DTO que não vaza estoque exato.
 */

async function seedCatalog() {
  const dormir = await db.category.create({
    data: { slug: "para-dormir", name: "Para dormir" },
  });
  const telas = await db.category.create({
    data: { slug: "para-telas", name: "Para telas" },
  });
  const oculta = await db.category.create({
    data: { slug: "oculta", name: "Oculta", active: false },
  });

  // Produto ativo: 2 variações ativas (preços 24900/25900) + 1 inativa (19900).
  await db.product.create({
    data: {
      slug: "sereno-noturno",
      name: "Sereno Noturno",
      description: "Lente vermelha para dormir.",
      featured: true,
      images: ["/a.jpg", "/b.jpg"],
      categoryId: dormir.id,
      variants: {
        create: [
          { sku: "N-PRT", name: "Preto", priceCents: 24900, stockQuantity: 5, position: 0 },
          { sku: "N-TAR", name: "Tartaruga", priceCents: 25900, stockQuantity: 0, position: 1 },
          { sku: "N-INA", name: "Inativa", priceCents: 19900, stockQuantity: 99, active: false, position: 2 },
        ],
      },
    },
  });

  // Outro produto ativo (categoria diferente).
  await db.product.create({
    data: {
      slug: "sereno-foco",
      name: "Sereno Foco",
      description: "Lente âmbar para telas.",
      images: [],
      categoryId: telas.id,
      variants: { create: [{ sku: "F-1", priceCents: 22900, stockQuantity: 10 }] },
    },
  });

  // Produto inativo → nunca aparece.
  await db.product.create({
    data: {
      slug: "descontinuado",
      name: "Descontinuado",
      active: false,
      images: [],
      categoryId: dormir.id,
      variants: { create: [{ sku: "D-1", priceCents: 10000, stockQuantity: 5 }] },
    },
  });

  // Produto ativo, mas categoria inativa → nunca aparece.
  await db.product.create({
    data: {
      slug: "em-cat-oculta",
      name: "Em Categoria Oculta",
      images: [],
      categoryId: oculta.id,
      variants: { create: [{ sku: "H-1", priceCents: 10000, stockQuantity: 5 }] },
    },
  });

  // Produto ativo SEM variação ativa → some da listagem (nada p/ comprar).
  await db.product.create({
    data: {
      slug: "sem-variacao-ativa",
      name: "Sem Variação Ativa",
      images: [],
      categoryId: dormir.id,
      variants: { create: [{ sku: "X-1", priceCents: 10000, stockQuantity: 5, active: false }] },
    },
  });
}

beforeEach(seedCatalog);

describe("catálogo — listagem (Fase 3)", () => {
  it("lista só produtos ativos, em categoria ativa, com variação ativa", async () => {
    const products = await listProducts();
    const slugs = products.map((p) => p.slug).sort();
    expect(slugs).toEqual(["sereno-foco", "sereno-noturno"]);
  });

  it("calcula menor preço, inStock e imagem principal", async () => {
    const products = await listProducts();
    const noturno = products.find((p) => p.slug === "sereno-noturno")!;
    expect(noturno.priceCents).toBe(24900); // menor ativa (a inativa 19900 é ignorada)
    expect(noturno.compareAtPriceCents).toBeNull();
    expect(noturno.inStock).toBe(true); // Preto tem 5
    expect(noturno.image).toBe("/a.jpg");
    expect(noturno.featured).toBe(true);
  });

  it("filtra por categoria (slug)", async () => {
    const telas = await listProducts({ category: "para-telas" });
    expect(telas.map((p) => p.slug)).toEqual(["sereno-foco"]);
  });

  it("filtra por termo (case-insensitive, nome ou descrição)", async () => {
    expect((await listProducts({ q: "noturno" })).map((p) => p.slug)).toEqual([
      "sereno-noturno",
    ]);
    expect((await listProducts({ q: "NOTURNO" })).map((p) => p.slug)).toEqual([
      "sereno-noturno",
    ]);
    // "âmbar" aparece só na descrição do Foco.
    expect((await listProducts({ q: "âmbar" })).map((p) => p.slug)).toEqual([
      "sereno-foco",
    ]);
  });

  it("escapa curingas de LIKE — q='%' e q='_' não casam com tudo", async () => {
    expect(await listProducts({ q: "%" })).toHaveLength(0);
    expect(await listProducts({ q: "_" })).toHaveLength(0);
  });
});

describe("catálogo — detalhe (Fase 3)", () => {
  it("retorna produto ativo com só as variações ativas, ordenadas", async () => {
    const detail = await getProductBySlug("sereno-noturno");
    expect(detail).not.toBeNull();
    expect(detail!.variants.map((v) => v.sku)).toEqual(["N-PRT", "N-TAR"]);
    expect(detail!.variants[0]!.inStock).toBe(true);
    expect(detail!.variants[1]!.inStock).toBe(false); // Tartaruga 0
    expect(detail!.priceFromCents).toBe(24900);
    expect(detail!.category.slug).toBe("para-dormir");
    // DTO não vaza o estoque exato.
    expect(
      (detail!.variants[0] as unknown as Record<string, unknown>).stockQuantity,
    ).toBeUndefined();
  });

  it("retorna null para inativo, categoria inativa, sem variação ativa ou inexistente", async () => {
    expect(await getProductBySlug("descontinuado")).toBeNull();
    expect(await getProductBySlug("em-cat-oculta")).toBeNull();
    // Produto ativo mas com todas as variações inativas → 404 (paridade com a lista).
    expect(await getProductBySlug("sem-variacao-ativa")).toBeNull();
    expect(await getProductBySlug("inexistente")).toBeNull();
  });
});

describe("catálogo — route handlers (Fase 3)", () => {
  it("GET /api/catalog/products responde envelope com a lista", async () => {
    const res = await listRoute(
      new NextRequest("http://localhost:3000/api/catalog/products"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.products).toHaveLength(2);
  });

  it("GET /api/catalog/products?q= filtra", async () => {
    const res = await listRoute(
      new NextRequest("http://localhost:3000/api/catalog/products?q=foco"),
    );
    const body = await res.json();
    expect(body.data.products.map((p: { slug: string }) => p.slug)).toEqual([
      "sereno-foco",
    ]);
  });

  it("GET /api/catalog/products/[slug] devolve detalhe e 404 quando não há", async () => {
    const okRes = await detailRoute(
      new NextRequest("http://localhost:3000/api/catalog/products/sereno-noturno"),
      { params: Promise.resolve({ slug: "sereno-noturno" }) },
    );
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).data.slug).toBe("sereno-noturno");

    const missing = await detailRoute(
      new NextRequest("http://localhost:3000/api/catalog/products/descontinuado"),
      { params: Promise.resolve({ slug: "descontinuado" }) },
    );
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("not_found");
  });
});
