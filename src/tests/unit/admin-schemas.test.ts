import { describe, expect, it } from "vitest";
import {
  couponCreateSchema,
  productCreateSchema,
  variantCreateSchema,
  variantUpdateSchema,
} from "@/server/admin/schemas";

/**
 * Schemas do admin (Fase 6) — foco nas guardas que protegem invariantes de
 * negócio: sem mass-assignment (.strict), sem estoque por caminho não-auditado,
 * preço "de" coerente e percentual dentro de 1..100.
 */

describe("admin schemas", () => {
  it("productCreate: normaliza slug e barra campos extras", () => {
    const ok = productCreateSchema.safeParse({
      slug: "Meu-Produto",
      name: "Meu Produto",
      categoryId: "cat1",
    });
    expect(ok.success).toBe(true);
    expect(ok.data?.slug).toBe("meu-produto");

    const extra = productCreateSchema.safeParse({
      slug: "x",
      name: "X",
      categoryId: "c",
      stockQuantity: 5, // não pertence aqui
    });
    expect(extra.success).toBe(false);
  });

  it("productCreate: slug inválido é rejeitado", () => {
    const r = productCreateSchema.safeParse({
      slug: "com espaço!",
      name: "X",
      categoryId: "c",
    });
    expect(r.success).toBe(false);
  });

  it("variantCreate: compareAtPrice deve ser maior que o preço", () => {
    const bad = variantCreateSchema.safeParse({
      sku: "SKU1",
      priceCents: 10000,
      compareAtPriceCents: 9000,
    });
    expect(bad.success).toBe(false);

    const good = variantCreateSchema.safeParse({
      sku: "SKU1",
      priceCents: 10000,
      compareAtPriceCents: 12000,
    });
    expect(good.success).toBe(true);
    expect(good.data?.sku).toBe("SKU1");
  });

  it("variantUpdate: rejeita objeto vazio e stockQuantity", () => {
    expect(variantUpdateSchema.safeParse({}).success).toBe(false);
    expect(
      variantUpdateSchema.safeParse({ stockQuantity: 3 }).success,
    ).toBe(false);
    expect(
      variantUpdateSchema.safeParse({ priceCents: 5000 }).success,
    ).toBe(true);
  });

  it("couponCreate: percentual fora de 1..100 é rejeitado; código normaliza", () => {
    expect(
      couponCreateSchema.safeParse({
        code: "x10",
        discountType: "PERCENTAGE",
        discountValue: 0,
      }).success,
    ).toBe(false);

    const ok = couponCreateSchema.safeParse({
      code: "verao",
      discountType: "PERCENTAGE",
      discountValue: 15,
    });
    expect(ok.success).toBe(true);
    expect(ok.data?.code).toBe("VERAO");

    // FIXED aceita centavos acima de 100.
    expect(
      couponCreateSchema.safeParse({
        code: "fix",
        discountType: "FIXED",
        discountValue: 5000,
      }).success,
    ).toBe(true);
  });
});
