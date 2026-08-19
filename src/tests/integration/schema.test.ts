import { describe, expect, it } from "vitest";
import { db } from "@/server/db";

/**
 * Testes de integração da Fase 1 — validam o schema/migração contra o Postgres
 * real (`sereno_test`) e o primitivo central de estoque. O banco é truncado
 * antes de cada teste (ver setup.db.ts).
 */

async function makeProduct() {
  const category = await db.category.create({
    data: { slug: "cat-teste", name: "Categoria Teste" },
  });
  return db.product.create({
    data: {
      slug: "produto-teste",
      name: "Produto Teste",
      categoryId: category.id,
      images: [],
    },
  });
}

describe("schema Prisma (Fase 1)", () => {
  it("persiste produto + variação com preço em centavos e relação", async () => {
    const product = await makeProduct();
    const variant = await db.productVariant.create({
      data: {
        productId: product.id,
        sku: "TESTE-A",
        name: "Preto",
        priceCents: 24900,
        compareAtPriceCents: 29900,
        stockQuantity: 40,
      },
    });

    const found = await db.productVariant.findUnique({
      where: { id: variant.id },
      include: { product: { include: { category: true } } },
    });

    expect(found).not.toBeNull();
    expect(found!.priceCents).toBe(24900);
    expect(Number.isInteger(found!.priceCents)).toBe(true);
    expect(found!.product.slug).toBe("produto-teste");
    expect(found!.product.category.slug).toBe("cat-teste");
    // PK é cuid (não sequencial/enumerável) — anti-IDOR.
    expect(found!.id).toMatch(/^[a-z0-9]{20,}$/);
  });

  it("aplica a constraint UNIQUE de SKU (erro P2002)", async () => {
    const product = await makeProduct();
    await db.productVariant.create({
      data: { productId: product.id, sku: "DUP", priceCents: 100, stockQuantity: 1 },
    });

    let code: string | undefined;
    try {
      await db.productVariant.create({
        data: { productId: product.id, sku: "DUP", priceCents: 100, stockQuantity: 1 },
      });
    } catch (err) {
      code = (err as { code?: string }).code;
    }
    expect(code).toBe("P2002");
  });

  it("decremento condicional atômico previne oversell", async () => {
    const product = await makeProduct();
    const variant = await db.productVariant.create({
      data: { productId: product.id, sku: "ESTOQUE", priceCents: 100, stockQuantity: 5 },
    });

    // Baixa de 3 com 5 em estoque → aplica.
    const ok = await db.productVariant.updateMany({
      where: { id: variant.id, stockQuantity: { gte: 3 } },
      data: { stockQuantity: { decrement: 3 } },
    });
    expect(ok.count).toBe(1);
    const after1 = await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(after1.stockQuantity).toBe(2);

    // Segunda baixa de 3 com só 2 restantes → rejeitada (count 0), estoque intacto.
    const blocked = await db.productVariant.updateMany({
      where: { id: variant.id, stockQuantity: { gte: 3 } },
      data: { stockQuantity: { decrement: 3 } },
    });
    expect(blocked.count).toBe(0);
    const after2 = await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(after2.stockQuantity).toBe(2);
  });

  it("registra movimento de estoque junto da variação (ledger)", async () => {
    const product = await makeProduct();
    const variant = await db.productVariant.create({
      data: {
        productId: product.id,
        sku: "LEDGER",
        priceCents: 100,
        stockQuantity: 10,
        stockMovements: {
          create: { delta: 10, reason: "INITIAL", note: "carga inicial" },
        },
      },
      include: { stockMovements: true },
    });

    expect(variant.stockMovements).toHaveLength(1);
    expect(variant.stockMovements[0]!.delta).toBe(10);
    expect(variant.stockMovements[0]!.reason).toBe("INITIAL");
  });

  it("o banco rejeita valores inválidos (CHECK constraints)", async () => {
    const product = await makeProduct();

    // Estoque negativo é barrado pelo banco (não só pela app).
    await expect(
      db.productVariant.create({
        data: { productId: product.id, sku: "NEG", priceCents: 100, stockQuantity: -1 },
      }),
    ).rejects.toThrow();

    // Cupom percentual fora da faixa 1..100 é barrado.
    await expect(
      db.coupon.create({
        data: { code: "OVER", discountType: "PERCENTAGE", discountValue: 150 },
      }),
    ).rejects.toThrow();
  });
});
