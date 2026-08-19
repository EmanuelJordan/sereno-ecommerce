import { z } from "zod";
import {
  DiscountType,
  OrderStatus,
  StockMovementReason,
} from "@/generated/prisma/enums";

/**
 * Schemas de entrada do admin (Fase 6). `.strict()` em toda mutação barra campos
 * extras (anti mass-assignment) — ex.: ninguém seta `stockQuantity` direto num
 * update de variação; estoque só muda pelo ajuste auditado (ledger StockMovement).
 */

const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido (use minúsculas, números e hífens).");

const skuField = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(64)
  .regex(/^[A-Z0-9][A-Z0-9-]*$/, "SKU inválido (use letras, números e hífens).");

const priceField = z.number().int().min(0).max(100_000_000);
const imagesField = z.array(z.string().trim().min(1).max(500)).max(12);

// ── Produtos ────────────────────────────────────────────────────────────────
export const productCreateSchema = z
  .object({
    slug: slugField,
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).optional(),
    categoryId: z.string().min(1).max(40),
    active: z.boolean().optional().default(true),
    featured: z.boolean().optional().default(false),
    images: imagesField.optional().default([]),
  })
  .strict();

export const productUpdateSchema = z
  .object({
    slug: slugField.optional(),
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    categoryId: z.string().min(1).max(40).optional(),
    active: z.boolean().optional(),
    featured: z.boolean().optional(),
    images: imagesField.optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    error: "Nada para atualizar.",
  });

// ── Variações ─────────────────────────────────────────────────────────────────
const compareAtRefine = (d: { priceCents?: number; compareAtPriceCents?: number | null }) =>
  d.compareAtPriceCents == null ||
  d.priceCents == null ||
  d.compareAtPriceCents > d.priceCents;

export const variantCreateSchema = z
  .object({
    sku: skuField,
    name: z.string().trim().min(1).max(120).nullable().optional(),
    color: z.string().trim().min(1).max(60).nullable().optional(),
    size: z.string().trim().min(1).max(40).nullable().optional(),
    priceCents: priceField,
    compareAtPriceCents: priceField.nullable().optional(),
    // Estoque inicial. Vira um StockMovement INITIAL (não um set direto), para o
    // ledger nascer coerente com o saldo desde a criação.
    initialStock: z.number().int().min(0).max(1_000_000).optional().default(0),
    active: z.boolean().optional().default(true),
    position: z.number().int().min(0).max(10_000).optional().default(0),
  })
  .strict()
  .refine(compareAtRefine, {
    error: "O preço 'de' deve ser maior que o preço atual.",
    path: ["compareAtPriceCents"],
  });

export const variantUpdateSchema = z
  .object({
    // SKU é imutável na prática (referenciado em snapshots de pedido); não editável.
    name: z.string().trim().min(1).max(120).nullable().optional(),
    color: z.string().trim().min(1).max(60).nullable().optional(),
    size: z.string().trim().min(1).max(40).nullable().optional(),
    priceCents: priceField.optional(),
    compareAtPriceCents: priceField.nullable().optional(),
    active: z.boolean().optional(),
    position: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { error: "Nada para atualizar." })
  .refine(compareAtRefine, {
    error: "O preço 'de' deve ser maior que o preço atual.",
    path: ["compareAtPriceCents"],
  });

// ── Estoque ───────────────────────────────────────────────────────────────────
// Só razões manuais são aceitas pelo admin. SALE/CANCELLATION são movimentos do
// sistema (pagamento/estorno), não ajustes manuais.
export const stockAdjustSchema = z
  .object({
    delta: z
      .number()
      .int()
      .refine((v) => v !== 0, { error: "O ajuste não pode ser zero." })
      .refine((v) => Math.abs(v) <= 1_000_000, { error: "Ajuste fora do intervalo." }),
    reason: z.enum([
      StockMovementReason.RESTOCK,
      StockMovementReason.ADJUSTMENT,
      StockMovementReason.RETURN,
      StockMovementReason.INITIAL,
    ]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

// ── Cupons ────────────────────────────────────────────────────────────────────
const couponCodeField = z
  .string()
  .trim()
  .toUpperCase()
  .min(3)
  .max(40)
  .regex(/^[A-Z0-9]+$/, "Código inválido (use letras e números).");

const couponBase = {
  description: z.string().trim().max(500).nullable().optional(),
  discountType: z.enum(DiscountType),
  discountValue: z.number().int().min(1).max(100_000_000),
  maxDiscountCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  minOrderCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  maxRedemptions: z.number().int().min(1).max(1_000_000).nullable().optional(),
  maxRedemptionsPerUser: z.number().int().min(1).max(1000).nullable().optional(),
  firstOrderOnly: z.boolean().optional(),
  // ISO 8601; convertido para Date no serviço.
  startsAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  active: z.boolean().optional(),
};

// PERCENTAGE exige valor em 1..100 (o CHECK do banco reforça). FIXED é em centavos.
const percentageRefine = (d: { discountType: string; discountValue: number }) =>
  d.discountType !== DiscountType.PERCENTAGE || (d.discountValue >= 1 && d.discountValue <= 100);

export const couponCreateSchema = z
  .object({ code: couponCodeField, ...couponBase })
  .strict()
  .refine(percentageRefine, {
    error: "Desconto percentual deve estar entre 1 e 100.",
    path: ["discountValue"],
  });

export const couponUpdateSchema = z
  .object({
    // O código é a identidade do cupom (já resgatado em pedidos); não editável.
    ...couponBase,
    discountType: z.enum(DiscountType).optional(),
    discountValue: z.number().int().min(1).max(100_000_000).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { error: "Nada para atualizar." })
  .refine(
    (d) =>
      d.discountType !== DiscountType.PERCENTAGE ||
      d.discountValue == null ||
      (d.discountValue >= 1 && d.discountValue <= 100),
    { error: "Desconto percentual deve estar entre 1 e 100.", path: ["discountValue"] },
  );

// ── Pedidos ───────────────────────────────────────────────────────────────────
export const orderTransitionSchema = z
  .object({
    to: z.enum(OrderStatus),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const orderShipSchema = z
  .object({
    shippingCarrier: z.string().trim().min(1).max(80),
    trackingCode: z.string().trim().min(1).max(80),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

// Filtros da listagem de pedidos (query string; valores chegam como texto).
export const orderListQuerySchema = z.object({
  status: z.enum(OrderStatus).optional(),
  needsAttention: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;
export type VariantCreateInput = z.infer<typeof variantCreateSchema>;
export type VariantUpdateInput = z.infer<typeof variantUpdateSchema>;
export type StockAdjustInput = z.infer<typeof stockAdjustSchema>;
export type CouponCreateInput = z.infer<typeof couponCreateSchema>;
export type CouponUpdateInput = z.infer<typeof couponUpdateSchema>;
export type OrderTransitionInput = z.infer<typeof orderTransitionSchema>;
export type OrderShipInput = z.infer<typeof orderShipSchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
