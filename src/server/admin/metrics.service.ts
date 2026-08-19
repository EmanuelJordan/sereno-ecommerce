import { OrderStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { LOW_STOCK_THRESHOLD } from "./dto";

/**
 * Métricas da visão geral do painel (Fase 6). Leituras agregadas — nada de
 * mutação, sem auditoria. Usadas só pela dashboard server-rendered.
 */

export interface LowStockVariant {
  id: string;
  sku: string;
  productSlug: string;
  productName: string;
  stockQuantity: number;
}

export interface AdminOverview {
  ordersByStatus: Record<string, number>;
  needsAttention: number;
  activeProducts: number;
  activeCoupons: number;
  lowStock: LowStockVariant[];
  /** Pagos e ainda não postados (PAID + PROCESSING) — a fila de logística. */
  toShip: number;
  /** Subconjunto de `toShip` com o prazo de postagem já vencido. */
  overdue: number;
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const toShipWhere = {
    status: { in: [OrderStatus.PAID, OrderStatus.PROCESSING] },
  };
  const [
    grouped,
    needsAttention,
    activeProducts,
    activeCoupons,
    lowVariants,
    toShip,
    overdue,
  ] = await Promise.all([
    db.order.groupBy({ by: ["status"], _count: { _all: true } }),
    db.order.count({ where: { needsAttention: true } }),
    db.product.count({ where: { active: true } }),
    db.coupon.count({ where: { active: true } }),
    db.productVariant.findMany({
      where: { active: true, stockQuantity: { lte: LOW_STOCK_THRESHOLD } },
      orderBy: { stockQuantity: "asc" },
      take: 10,
      select: {
        id: true,
        sku: true,
        stockQuantity: true,
        product: { select: { slug: true, name: true } },
      },
    }),
    db.order.count({ where: toShipWhere }),
    db.order.count({ where: { ...toShipWhere, shipDeadlineAt: { lt: new Date() } } }),
  ]);

  const ordersByStatus: Record<string, number> = {};
  for (const row of grouped) {
    ordersByStatus[row.status as OrderStatus] = row._count._all;
  }

  return {
    ordersByStatus,
    needsAttention,
    activeProducts,
    activeCoupons,
    lowStock: lowVariants.map((v) => ({
      id: v.id,
      sku: v.sku,
      productSlug: v.product.slug,
      productName: v.product.name,
      stockQuantity: v.stockQuantity,
    })),
    toShip,
    overdue,
  };
}
