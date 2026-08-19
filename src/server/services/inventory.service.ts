import type { Prisma } from "@/generated/prisma/client";
import type { StockMovementReason } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { INSUFFICIENT_STOCK, INVALID_DELTA, VARIANT_NOT_FOUND } from "./errors";

/**
 * Serviço de estoque. O saldo em `ProductVariant.stockQuantity` é um cache; a
 * fonte auditável é o ledger `StockMovement`. `adjustStock` mantém os dois em
 * sincronia dentro de UMA transação: saldo e movimento sobem/descem juntos.
 *
 * Anti-oversell: a baixa usa update condicional atômico
 * (`updateMany ... where stockQuantity >= |delta|`). Se o saldo não cobre, o
 * update afeta 0 linhas e a transação é abortada — nunca fica negativo, mesmo
 * sob concorrência (o Postgres serializa o UPDATE na linha).
 */
export interface AdjustStockInput {
  variantId: string;
  /** Positivo repõe, negativo dá baixa. Nunca zero. */
  delta: number;
  reason: StockMovementReason;
  note?: string | null;
  /** Rastreabilidade opcional (pedido / admin responsável). */
  orderId?: string | null;
  createdByUserId?: string | null;
}

export interface AdjustStockResult {
  variantId: string;
  stockQuantity: number;
  delta: number;
  reason: StockMovementReason;
}

/**
 * Núcleo do ajuste de estoque, executado DENTRO de uma transação fornecida pelo
 * chamador. Extraído para que operações que precisam ser atômicas com o ajuste
 * (ex.: o admin da Fase 6 grava o AdminAuditLog na MESMA transação) não abram
 * uma transação separada. `adjustStock` abaixo é o wrapper que abre a sua.
 */
export async function adjustStockTx(
  tx: Prisma.TransactionClient,
  input: AdjustStockInput,
): Promise<AdjustStockResult> {
  if (!Number.isInteger(input.delta) || input.delta === 0) {
    throw INVALID_DELTA;
  }

  // Para baixa, exige saldo suficiente na própria condição (atômico).
  const where =
    input.delta < 0
      ? { id: input.variantId, stockQuantity: { gte: -input.delta } }
      : { id: input.variantId };

  const updated = await tx.productVariant.updateMany({
    where,
    data: { stockQuantity: { increment: input.delta } },
  });

  if (updated.count === 0) {
    // 0 linhas: ou a variação não existe, ou o saldo não cobre a baixa.
    const exists = await tx.productVariant.findUnique({
      where: { id: input.variantId },
      select: { id: true },
    });
    throw exists ? INSUFFICIENT_STOCK : VARIANT_NOT_FOUND;
  }

  await tx.stockMovement.create({
    data: {
      variantId: input.variantId,
      delta: input.delta,
      reason: input.reason,
      note: input.note ?? null,
      orderId: input.orderId ?? null,
      createdByUserId: input.createdByUserId ?? null,
    },
  });

  const variant = await tx.productVariant.findUniqueOrThrow({
    where: { id: input.variantId },
    select: { id: true, stockQuantity: true },
  });

  return {
    variantId: variant.id,
    stockQuantity: variant.stockQuantity,
    delta: input.delta,
    reason: input.reason,
  };
}

export async function adjustStock(
  input: AdjustStockInput,
): Promise<AdjustStockResult> {
  return db.$transaction((tx) => adjustStockTx(tx, input));
}
