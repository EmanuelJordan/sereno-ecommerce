import { db } from "@/server/db";
import { VARIANT_NOT_FOUND } from "@/server/services/errors";
import {
  type AdjustStockResult,
  adjustStockTx,
} from "@/server/services/inventory.service";
import { writeAudit } from "./audit";
import type { AdminActor } from "./context";
import type { StockAdjustInput } from "./schemas";
import type { StockMovementView } from "./dto";

/**
 * Ajuste manual de estoque pelo admin. O ajuste (saldo + ledger StockMovement) e
 * o AdminAuditLog rodam na MESMA transação — o `adjustStockTx` recebe a `tx`, sem
 * abrir uma própria. A baixa condicional atômica (anti-oversell) segue valendo:
 * um ajuste negativo além do saldo lança `insufficient_stock` e reverte tudo.
 */
export async function adminAdjustStock(
  actor: AdminActor,
  variantId: string,
  input: StockAdjustInput,
): Promise<AdjustStockResult> {
  return db.$transaction(async (tx) => {
    const result = await adjustStockTx(tx, {
      variantId,
      delta: input.delta,
      reason: input.reason,
      note: input.note ?? null,
      createdByUserId: actor.userId,
    });
    await writeAudit(tx, actor, {
      action: "stock.adjust",
      entityType: "ProductVariant",
      entityId: variantId,
      metadata: {
        delta: input.delta,
        reason: input.reason,
        balance: result.stockQuantity,
      },
    });
    return result;
  });
}

/** Últimos movimentos de estoque de uma variação (para a tela de gestão). */
export async function listStockMovements(
  variantId: string,
  take = 20,
): Promise<StockMovementView[]> {
  const variant = await db.productVariant.findUnique({
    where: { id: variantId },
    select: { id: true },
  });
  if (!variant) throw VARIANT_NOT_FOUND;

  const movements = await db.stockMovement.findMany({
    where: { variantId },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, delta: true, reason: true, note: true, createdAt: true },
  });
  return movements.map((m) => ({
    id: m.id,
    delta: m.delta,
    reason: m.reason,
    note: m.note,
    createdAt: m.createdAt.toISOString(),
  }));
}
