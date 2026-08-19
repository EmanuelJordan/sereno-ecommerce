import { describe, expect, it } from "vitest";
import { adjustStock } from "@/server/services/inventory.service";
import { db } from "@/server/db";

/**
 * Integração da Fase 3 (estoque). Valida atomicidade, o ledger StockMovement e a
 * prevenção de oversell no nível do serviço (o schema já provou no nível do banco
 * na Fase 1; aqui é pela API do serviço).
 */

async function makeVariant(stock: number) {
  const category = await db.category.create({ data: { slug: "c", name: "C" } });
  const product = await db.product.create({
    data: { slug: "p", name: "P", images: [], categoryId: category.id },
  });
  return db.productVariant.create({
    data: {
      productId: product.id,
      sku: "SKU-1",
      priceCents: 10000,
      stockQuantity: stock,
      // Carga inicial no ledger para o invariante saldo == soma(deltas) valer.
      stockMovements: { create: { delta: stock, reason: "INITIAL" } },
    },
  });
}

describe("estoque — adjustStock (Fase 3)", () => {
  it("repõe: incrementa o saldo e registra no ledger", async () => {
    const v = await makeVariant(10);
    const res = await adjustStock({
      variantId: v.id,
      delta: 5,
      reason: "RESTOCK",
      note: "reposição",
    });
    expect(res.stockQuantity).toBe(15);

    const movements = await db.stockMovement.findMany({
      where: { variantId: v.id },
      orderBy: { createdAt: "asc" },
    });
    expect(movements).toHaveLength(2); // INITIAL + RESTOCK
    expect(movements[1]!.delta).toBe(5);
    expect(movements[1]!.reason).toBe("RESTOCK");
  });

  it("dá baixa: decrementa e mantém saldo == soma dos deltas", async () => {
    const v = await makeVariant(10);
    await adjustStock({ variantId: v.id, delta: -3, reason: "SALE" });

    const after = await db.productVariant.findUniqueOrThrow({ where: { id: v.id } });
    const sum = (
      await db.stockMovement.findMany({ where: { variantId: v.id } })
    ).reduce((acc, m) => acc + m.delta, 0);

    expect(after.stockQuantity).toBe(7);
    expect(after.stockQuantity).toBe(sum); // 10 (INITIAL) - 3 (SALE)
  });

  it("rejeita baixa além do saldo (anti-oversell) sem efeito colateral", async () => {
    const v = await makeVariant(2);
    await expect(
      adjustStock({ variantId: v.id, delta: -5, reason: "SALE" }),
    ).rejects.toMatchObject({ code: "insufficient_stock", status: 409 });

    // Transação abortou: saldo intacto e nenhum movimento SALE gravado.
    const after = await db.productVariant.findUniqueOrThrow({ where: { id: v.id } });
    expect(after.stockQuantity).toBe(2);
    const sales = await db.stockMovement.findMany({
      where: { variantId: v.id, reason: "SALE" },
    });
    expect(sales).toHaveLength(0);
  });

  it("baixa exata até zerar é permitida", async () => {
    const v = await makeVariant(3);
    const res = await adjustStock({ variantId: v.id, delta: -3, reason: "SALE" });
    expect(res.stockQuantity).toBe(0);
  });

  it("rejeita variação inexistente", async () => {
    await expect(
      adjustStock({ variantId: "clzzzzzzzzzzzzzzzzzzzzzzz", delta: 5, reason: "RESTOCK" }),
    ).rejects.toMatchObject({ code: "variant_not_found" });
  });

  it("rejeita delta zero ou não inteiro", async () => {
    const v = await makeVariant(5);
    await expect(
      adjustStock({ variantId: v.id, delta: 0, reason: "ADJUSTMENT" }),
    ).rejects.toMatchObject({ code: "invalid_delta" });
    await expect(
      adjustStock({ variantId: v.id, delta: 1.5, reason: "ADJUSTMENT" }),
    ).rejects.toMatchObject({ code: "invalid_delta" });
  });
});
