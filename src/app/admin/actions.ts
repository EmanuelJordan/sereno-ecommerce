"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { OrderStatus } from "@/generated/prisma/enums";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { requireAdmin } from "@/server/auth/current-user";
import { invalidateSessionToken } from "@/server/auth/session";
import { type AdminActor, adminActorFromHeaders } from "@/server/admin/context";
import { createCoupon, updateCoupon } from "@/server/admin/coupon.service";
import {
  adminTransitionOrder,
  shipOrder,
} from "@/server/admin/order-admin.service";
import {
  createProduct,
  createVariant,
  updateProduct,
  updateVariant,
} from "@/server/admin/product.service";
import { adminAdjustStock } from "@/server/admin/stock.service";
import {
  couponCreateSchema,
  couponUpdateSchema,
  orderShipSchema,
  orderTransitionSchema,
  productCreateSchema,
  productUpdateSchema,
  stockAdjustSchema,
  variantCreateSchema,
  variantUpdateSchema,
} from "@/server/admin/schemas";
import { ServiceError } from "@/server/services/errors";

/**
 * Server Actions do painel admin (fluxo no browser — Fase 6). Cada action:
 *  - exige ADMIN (requireAdmin redireciona quem não for);
 *  - reaproveita EXATAMENTE os mesmos schemas e serviços das rotas de API (a
 *    lógica de negócio e a auditoria vivem no serviço, não aqui);
 *  - em erro de domínio, volta para a página com `?error=<code>`.
 *
 * CSRF: Server Actions têm proteção nativa do Next (origin + referência cifrada).
 */

async function actor(): Promise<AdminActor> {
  const user = await requireAdmin();
  return adminActorFromHeaders(await headers(), user);
}

/** Converte o erro de serviço em código para o querystring; relança o resto. */
function codeOf(err: unknown): string {
  if (err instanceof ServiceError) return err.code;
  throw err;
}

function bool(v: FormDataEntryValue | null): boolean {
  return v === "on" || v === "true";
}

function str(v: FormDataEntryValue | null): string {
  return typeof v === "string" ? v.trim() : "";
}

function optStr(v: FormDataEntryValue | null): string | undefined {
  const s = str(v);
  return s.length ? s : undefined;
}

function intOr(v: FormDataEntryValue | null, fallback: number): number {
  const s = str(v);
  if (!s) return fallback; // vazio → fallback (não 0: Number("") é 0 e passaria batido)
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

// ── Produtos ─────────────────────────────────────────────────────────────────
export async function createProductAction(formData: FormData): Promise<void> {
  const a = await actor();
  const parsed = productCreateSchema.safeParse({
    slug: str(formData.get("slug")),
    name: str(formData.get("name")),
    description: optStr(formData.get("description")),
    categoryId: str(formData.get("categoryId")),
    featured: bool(formData.get("featured")),
    active: bool(formData.get("active")),
    images: str(formData.get("images"))
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  });
  if (!parsed.success) redirect("/admin/products/new?error=validation");

  let productId: string | null = null;
  try {
    productId = (await createProduct(a, parsed.data)).id;
  } catch (err) {
    redirect(`/admin/products/new?error=${codeOf(err)}`);
  }
  revalidatePath("/admin/products");
  redirect(`/admin/products/${productId}`);
}

export async function updateProductAction(formData: FormData): Promise<void> {
  const a = await actor();
  const id = str(formData.get("id"));
  const parsed = productUpdateSchema.safeParse({
    name: str(formData.get("name")),
    description: optStr(formData.get("description")) ?? null,
    featured: bool(formData.get("featured")),
    active: bool(formData.get("active")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await updateProduct(a, id, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath(`/admin/products/${id}`);
  redirect(`/admin/products/${id}?${errCode ? `error=${errCode}` : "ok=product"}`);
}

// ── Variações ─────────────────────────────────────────────────────────────────
export async function createVariantAction(formData: FormData): Promise<void> {
  const a = await actor();
  const productId = str(formData.get("productId"));
  const parsed = variantCreateSchema.safeParse({
    sku: str(formData.get("sku")),
    name: optStr(formData.get("name")) ?? null,
    color: optStr(formData.get("color")) ?? null,
    size: optStr(formData.get("size")) ?? null,
    priceCents: intOr(formData.get("priceCents"), NaN),
    compareAtPriceCents: str(formData.get("compareAtPriceCents"))
      ? intOr(formData.get("compareAtPriceCents"), NaN)
      : null,
    initialStock: intOr(formData.get("initialStock"), 0),
    position: intOr(formData.get("position"), 0),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await createVariant(a, productId, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath(`/admin/products/${productId}`);
  redirect(`/admin/products/${productId}?${errCode ? `error=${errCode}` : "ok=variant"}`);
}

export async function updateVariantAction(formData: FormData): Promise<void> {
  const a = await actor();
  const id = str(formData.get("id"));
  const productId = str(formData.get("productId"));
  const parsed = variantUpdateSchema.safeParse({
    priceCents: intOr(formData.get("priceCents"), NaN),
    active: bool(formData.get("active")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await updateVariant(a, id, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath(`/admin/products/${productId}`);
  redirect(`/admin/products/${productId}?${errCode ? `error=${errCode}` : "ok=variant"}`);
}

export async function adjustStockAction(formData: FormData): Promise<void> {
  const a = await actor();
  const variantId = str(formData.get("variantId"));
  const productId = str(formData.get("productId"));
  const parsed = stockAdjustSchema.safeParse({
    delta: intOr(formData.get("delta"), 0),
    reason: str(formData.get("reason")),
    note: optStr(formData.get("note")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await adminAdjustStock(a, variantId, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath(`/admin/products/${productId}`);
  redirect(`/admin/products/${productId}?${errCode ? `error=${errCode}` : "ok=stock"}`);
}

// ── Cupons ────────────────────────────────────────────────────────────────────
export async function createCouponAction(formData: FormData): Promise<void> {
  const a = await actor();
  // Preserva o tipo escolhido: o <select> é não-controlado e, num reload por erro,
  // voltaria ao default (PERCENTUAL) — o que fazia um valor fixo grande cair na
  // regra "percentual 1..100" e parecer que o tipo não pegava.
  const submittedType = str(formData.get("discountType"));
  const parsed = couponCreateSchema.safeParse({
    code: str(formData.get("code")),
    description: optStr(formData.get("description")) ?? null,
    discountType: submittedType,
    discountValue: intOr(formData.get("discountValue"), NaN),
    minOrderCents: str(formData.get("minOrderCents"))
      ? intOr(formData.get("minOrderCents"), NaN)
      : null,
    maxRedemptions: str(formData.get("maxRedemptions"))
      ? intOr(formData.get("maxRedemptions"), NaN)
      : null,
    active: bool(formData.get("active")),
  });
  if (!parsed.success) {
    redirect(`/admin/coupons?error=validation&type=${submittedType}`);
  }
  try {
    await createCoupon(a, parsed.data);
  } catch (err) {
    redirect(`/admin/coupons?error=${codeOf(err)}`);
  }
  revalidatePath("/admin/coupons");
  redirect("/admin/coupons?ok=coupon");
}

/**
 * Ativa/desativa (ou edita) um cupom já criado. O botão de estado manda só
 * `active`, então nunca esbarra na regra de percentual (o serviço valida o
 * estado resultante). Reaproveita o mesmo schema/serviço da API.
 */
export async function updateCouponAction(formData: FormData): Promise<void> {
  const a = await actor();
  const id = str(formData.get("id"));
  const parsed = couponUpdateSchema.safeParse({
    active: bool(formData.get("active")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await updateCoupon(a, id, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath("/admin/coupons");
  redirect(`/admin/coupons?${errCode ? `error=${errCode}` : "ok=coupon_updated"}`);
}

// ── Pedidos ───────────────────────────────────────────────────────────────────
export async function transitionOrderAction(formData: FormData): Promise<void> {
  const a = await actor();
  const orderNumber = str(formData.get("orderNumber"));
  const parsed = orderTransitionSchema.safeParse({
    to: str(formData.get("to")),
    note: optStr(formData.get("note")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await adminTransitionOrder(a, orderNumber, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath(`/admin/orders/${orderNumber}`);
  redirect(`/admin/orders/${orderNumber}?${errCode ? `error=${errCode}` : "ok=status"}`);
}

export async function shipOrderAction(formData: FormData): Promise<void> {
  const a = await actor();
  const orderNumber = str(formData.get("orderNumber"));
  const parsed = orderShipSchema.safeParse({
    shippingCarrier: str(formData.get("shippingCarrier")),
    trackingCode: str(formData.get("trackingCode")),
    note: optStr(formData.get("note")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await shipOrder(a, orderNumber, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath(`/admin/orders/${orderNumber}`);
  redirect(`/admin/orders/${orderNumber}?${errCode ? `error=${errCode}` : "ok=ship"}`);
}

// ── Logística (painel do sócio de envio) ──────────────────────────────────────
// Ações finas: reaproveitam EXATAMENTE os serviços auditados de pedido, só mudam
// o destino do redirect (/admin/logistics) e restringem os alvos. O painel de
// logística nunca cancela nem estorna — só toca os status de fluxo de envio.
const LOGISTICS_TARGETS: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.PROCESSING, // "Embalar"
  OrderStatus.DELIVERED, // "Finalizar"
  OrderStatus.EXTRAVIADO, // "Marcar extraviado"
]);

export async function logisticsTransitionAction(
  formData: FormData,
): Promise<void> {
  const a = await actor();
  const orderNumber = str(formData.get("orderNumber"));
  const parsed = orderTransitionSchema.safeParse({
    to: str(formData.get("to")),
    note: optStr(formData.get("note")),
  });
  let errCode: string | null = null;
  if (!parsed.success || !LOGISTICS_TARGETS.has(parsed.data.to)) {
    errCode = "validation";
  } else {
    try {
      await adminTransitionOrder(a, orderNumber, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath("/admin/logistics");
  redirect(`/admin/logistics?${errCode ? `error=${errCode}` : "ok=status"}`);
}

export async function logisticsShipAction(formData: FormData): Promise<void> {
  const a = await actor();
  const orderNumber = str(formData.get("orderNumber"));
  const parsed = orderShipSchema.safeParse({
    shippingCarrier: str(formData.get("shippingCarrier")),
    trackingCode: str(formData.get("trackingCode")),
    note: optStr(formData.get("note")),
  });
  let errCode: string | null = null;
  if (!parsed.success) errCode = "validation";
  else {
    try {
      await shipOrder(a, orderNumber, parsed.data);
    } catch (err) {
      errCode = codeOf(err);
    }
  }
  revalidatePath("/admin/logistics");
  redirect(`/admin/logistics?${errCode ? `error=${errCode}` : "ok=ship"}`);
}

// ── Sessão ────────────────────────────────────────────────────────────────────
export async function logoutAction(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await invalidateSessionToken(token);
  store.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  redirect("/login");
}
