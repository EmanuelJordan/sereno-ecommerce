import { Prisma } from "@/generated/prisma/client";
import { StockMovementReason } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { adjustStockTx } from "@/server/services/inventory.service";
import { PRODUCT_NOT_FOUND, VARIANT_NOT_FOUND } from "@/server/services/errors";
import { writeAudit } from "./audit";
import type { AdminActor } from "./context";
import { CATEGORY_NOT_FOUND, INVALID_PRICE, SKU_TAKEN, SLUG_TAKEN } from "./errors";
import type { AdminProductView, AdminVariantView } from "./dto";
import type {
  ProductCreateInput,
  ProductUpdateInput,
  VariantCreateInput,
  VariantUpdateInput,
} from "./schemas";

/**
 * CRUD de catálogo do admin (Fase 6). Toda mutação:
 *  - roda numa transação que grava o AdminAuditLog junto (atômico com o efeito);
 *  - traduz a violação de unicidade (P2002) para um erro de domínio (slug/sku).
 *
 * Estoque NÃO é setado direto aqui: a criação de variação com `initialStock`
 * gera um StockMovement INITIAL pelo `adjustStockTx`, mantendo o ledger coerente.
 */

function uniqueTarget(err: unknown): string[] | null {
  if (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === "P2002"
  ) {
    const target = err.meta?.target;
    return Array.isArray(target) ? (target as string[]) : [];
  }
  return null;
}

const PRODUCT_SELECT = {
  id: true,
  slug: true,
  name: true,
  description: true,
  active: true,
  featured: true,
  images: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, slug: true, name: true } },
  variants: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      sku: true,
      name: true,
      color: true,
      size: true,
      priceCents: true,
      compareAtPriceCents: true,
      stockQuantity: true,
      active: true,
      position: true,
    },
  },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

function toProductView(p: ProductRow): AdminProductView {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    active: p.active,
    featured: p.featured,
    images: p.images,
    category: p.category,
    variants: p.variants.map(toVariantView),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function toVariantView(v: ProductRow["variants"][number]): AdminVariantView {
  return {
    id: v.id,
    sku: v.sku,
    name: v.name,
    color: v.color,
    size: v.size,
    priceCents: v.priceCents,
    compareAtPriceCents: v.compareAtPriceCents,
    stockQuantity: v.stockQuantity,
    active: v.active,
    position: v.position,
  };
}

// ── Leitura ───────────────────────────────────────────────────────────────────
export interface ProductListResult {
  products: AdminProductView[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Lista os produtos (inclusive inativos) — visão de gestão. Paginado: cada produto
 * traz TODAS as suas variações, então uma listagem sem teto cresceria sem limite
 * conforme o catálogo. Default 24/página, teto 100.
 */
export async function listAdminProducts(
  opts: { page?: number; pageSize?: number } = {},
): Promise<ProductListResult> {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 24));

  const [products, total] = await Promise.all([
    db.product.findMany({
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: PRODUCT_SELECT,
    }),
    db.product.count(),
  ]);

  return { products: products.map(toProductView), total, page, pageSize };
}

export async function getAdminProduct(id: string): Promise<AdminProductView> {
  const product = await db.product.findUnique({
    where: { id },
    select: PRODUCT_SELECT,
  });
  if (!product) throw PRODUCT_NOT_FOUND;
  return toProductView(product);
}

// ── Produto ───────────────────────────────────────────────────────────────────
export async function createProduct(
  actor: AdminActor,
  input: ProductCreateInput,
): Promise<AdminProductView> {
  // Categoria precisa existir (FK Restrict daria erro cru; damos 404 de domínio).
  const category = await db.category.findUnique({
    where: { id: input.categoryId },
    select: { id: true },
  });
  if (!category) throw CATEGORY_NOT_FOUND;

  try {
    const created = await db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          slug: input.slug,
          name: input.name,
          description: input.description ?? null,
          categoryId: input.categoryId,
          active: input.active,
          featured: input.featured,
          images: input.images,
        },
        select: PRODUCT_SELECT,
      });
      await writeAudit(tx, actor, {
        action: "product.create",
        entityType: "Product",
        entityId: product.id,
        metadata: { slug: product.slug, name: product.name },
      });
      return product;
    });
    return toProductView(created);
  } catch (err) {
    if (uniqueTarget(err)) throw SLUG_TAKEN;
    throw err;
  }
}

export async function updateProduct(
  actor: AdminActor,
  id: string,
  input: ProductUpdateInput,
): Promise<AdminProductView> {
  const existing = await db.product.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw PRODUCT_NOT_FOUND;

  if (input.categoryId) {
    const category = await db.category.findUnique({
      where: { id: input.categoryId },
      select: { id: true },
    });
    if (!category) throw CATEGORY_NOT_FOUND;
  }

  try {
    const updated = await db.$transaction(async (tx) => {
      const product = await tx.product.update({
        where: { id },
        data: {
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.categoryId !== undefined
            ? { categoryId: input.categoryId }
            : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
          ...(input.featured !== undefined ? { featured: input.featured } : {}),
          ...(input.images !== undefined ? { images: input.images } : {}),
        },
        select: PRODUCT_SELECT,
      });
      await writeAudit(tx, actor, {
        action: "product.update",
        entityType: "Product",
        entityId: id,
        metadata: { changed: Object.keys(input) },
      });
      return product;
    });
    return toProductView(updated);
  } catch (err) {
    if (uniqueTarget(err)) throw SLUG_TAKEN;
    throw err;
  }
}

// ── Variação ──────────────────────────────────────────────────────────────────
export async function createVariant(
  actor: AdminActor,
  productId: string,
  input: VariantCreateInput,
): Promise<AdminVariantView> {
  const product = await db.product.findUnique({
    where: { id: productId },
    select: { id: true },
  });
  if (!product) throw PRODUCT_NOT_FOUND;

  try {
    const variant = await db.$transaction(async (tx) => {
      const created = await tx.productVariant.create({
        data: {
          productId,
          sku: input.sku,
          name: input.name ?? null,
          color: input.color ?? null,
          size: input.size ?? null,
          priceCents: input.priceCents,
          compareAtPriceCents: input.compareAtPriceCents ?? null,
          active: input.active,
          position: input.position,
          // stockQuantity fica em 0; o estoque inicial entra pelo ledger abaixo.
        },
        select: { id: true },
      });

      if (input.initialStock > 0) {
        await adjustStockTx(tx, {
          variantId: created.id,
          delta: input.initialStock,
          reason: StockMovementReason.INITIAL,
          note: "Estoque inicial no cadastro da variação.",
          createdByUserId: actor.userId,
        });
      }

      await writeAudit(tx, actor, {
        action: "variant.create",
        entityType: "ProductVariant",
        entityId: created.id,
        metadata: {
          productId,
          sku: input.sku,
          priceCents: input.priceCents,
          initialStock: input.initialStock,
        },
      });

      return tx.productVariant.findUniqueOrThrow({
        where: { id: created.id },
        select: {
          id: true,
          sku: true,
          name: true,
          color: true,
          size: true,
          priceCents: true,
          compareAtPriceCents: true,
          stockQuantity: true,
          active: true,
          position: true,
        },
      });
    });
    return toVariantView(variant);
  } catch (err) {
    if (uniqueTarget(err)) throw SKU_TAKEN;
    throw err;
  }
}

export async function updateVariant(
  actor: AdminActor,
  id: string,
  input: VariantUpdateInput,
): Promise<AdminVariantView> {
  const existing = await db.productVariant.findUnique({
    where: { id },
    select: { id: true, priceCents: true, compareAtPriceCents: true },
  });
  if (!existing) throw VARIANT_NOT_FOUND;

  // Invariante compareAt > preço numa atualização PARCIAL: o refine do schema só
  // vê os campos enviados. Se só o preço muda, valida contra o compareAt PERSISTIDO
  // (senão baixar o preço deixaria um "de" menor que o "por" — desconto negativo).
  const effectivePrice = input.priceCents ?? existing.priceCents;
  const effectiveCompareAt =
    input.compareAtPriceCents !== undefined
      ? input.compareAtPriceCents
      : existing.compareAtPriceCents;
  if (effectiveCompareAt != null && effectiveCompareAt <= effectivePrice) {
    throw INVALID_PRICE;
  }

  const variant = await db.$transaction(async (tx) => {
    const updated = await tx.productVariant.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.size !== undefined ? { size: input.size } : {}),
        ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
        ...(input.compareAtPriceCents !== undefined
          ? { compareAtPriceCents: input.compareAtPriceCents }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.position !== undefined ? { position: input.position } : {}),
      },
      select: {
        id: true,
        sku: true,
        name: true,
        color: true,
        size: true,
        priceCents: true,
        compareAtPriceCents: true,
        stockQuantity: true,
        active: true,
        position: true,
      },
    });
    await writeAudit(tx, actor, {
      action: "variant.update",
      entityType: "ProductVariant",
      entityId: id,
      metadata: { changed: Object.keys(input) },
    });
    return updated;
  });
  return toVariantView(variant);
}
