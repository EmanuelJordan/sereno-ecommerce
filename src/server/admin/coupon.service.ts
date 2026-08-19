import { Prisma } from "@/generated/prisma/client";
import { DiscountType } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { writeAudit } from "./audit";
import type { AdminActor } from "./context";
import { COUPON_CODE_TAKEN, COUPON_NOT_FOUND, INVALID_COUPON } from "./errors";
import type { AdminCouponView } from "./dto";
import type { CouponCreateInput, CouponUpdateInput } from "./schemas";

/**
 * CRUD de cupons do admin (Fase 6). A APLICAÇÃO das regras de cupom no checkout é
 * Fase 7; aqui é só a gestão (criar/editar/listar), com auditoria. `timesRedeemed`
 * nunca é editável pelo admin — é um contador do sistema.
 */

const COUPON_SELECT = {
  id: true,
  code: true,
  description: true,
  discountType: true,
  discountValue: true,
  maxDiscountCents: true,
  minOrderCents: true,
  maxRedemptions: true,
  maxRedemptionsPerUser: true,
  timesRedeemed: true,
  firstOrderOnly: true,
  startsAt: true,
  expiresAt: true,
  active: true,
  createdAt: true,
} satisfies Prisma.CouponSelect;

type CouponRow = Prisma.CouponGetPayload<{ select: typeof COUPON_SELECT }>;

function toCouponView(c: CouponRow): AdminCouponView {
  return {
    id: c.id,
    code: c.code,
    description: c.description,
    discountType: c.discountType,
    discountValue: c.discountValue,
    maxDiscountCents: c.maxDiscountCents,
    minOrderCents: c.minOrderCents,
    maxRedemptions: c.maxRedemptions,
    maxRedemptionsPerUser: c.maxRedemptionsPerUser,
    timesRedeemed: c.timesRedeemed,
    firstOrderOnly: c.firstOrderOnly,
    startsAt: c.startsAt?.toISOString() ?? null,
    expiresAt: c.expiresAt?.toISOString() ?? null,
    active: c.active,
    createdAt: c.createdAt.toISOString(),
  };
}

function isCodeConflict(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

export async function listCoupons(): Promise<AdminCouponView[]> {
  const coupons = await db.coupon.findMany({
    orderBy: { createdAt: "desc" },
    select: COUPON_SELECT,
  });
  return coupons.map(toCouponView);
}

export async function getCoupon(id: string): Promise<AdminCouponView> {
  const coupon = await db.coupon.findUnique({
    where: { id },
    select: COUPON_SELECT,
  });
  if (!coupon) throw COUPON_NOT_FOUND;
  return toCouponView(coupon);
}

export async function createCoupon(
  actor: AdminActor,
  input: CouponCreateInput,
): Promise<AdminCouponView> {
  try {
    const created = await db.$transaction(async (tx) => {
      const coupon = await tx.coupon.create({
        data: {
          code: input.code,
          description: input.description ?? null,
          discountType: input.discountType,
          discountValue: input.discountValue,
          maxDiscountCents: input.maxDiscountCents ?? null,
          minOrderCents: input.minOrderCents ?? null,
          maxRedemptions: input.maxRedemptions ?? null,
          maxRedemptionsPerUser: input.maxRedemptionsPerUser ?? 1,
          firstOrderOnly: input.firstOrderOnly ?? false,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          active: input.active ?? true,
        },
        select: COUPON_SELECT,
      });
      await writeAudit(tx, actor, {
        action: "coupon.create",
        entityType: "Coupon",
        entityId: coupon.id,
        metadata: { code: coupon.code, discountType: coupon.discountType },
      });
      return coupon;
    });
    return toCouponView(created);
  } catch (err) {
    if (isCodeConflict(err)) throw COUPON_CODE_TAKEN;
    throw err;
  }
}

export async function updateCoupon(
  actor: AdminActor,
  id: string,
  input: CouponUpdateInput,
): Promise<AdminCouponView> {
  const existing = await db.coupon.findUnique({
    where: { id },
    select: { id: true, discountType: true, discountValue: true },
  });
  if (!existing) throw COUPON_NOT_FOUND;

  // Valida o ESTADO RESULTANTE (patch + persistido): o refine do schema só vê os
  // campos enviados, então trocar o tipo para PERCENTAGE sem reenviar o valor (ou
  // vice-versa) escaparia o limite 1..100 e bateria no CHECK do banco como 500.
  const effectiveType = input.discountType ?? existing.discountType;
  const effectiveValue = input.discountValue ?? existing.discountValue;
  if (
    effectiveType === DiscountType.PERCENTAGE &&
    (effectiveValue < 1 || effectiveValue > 100)
  ) {
    throw INVALID_COUPON;
  }

  const updated = await db.$transaction(async (tx) => {
    const coupon = await tx.coupon.update({
      where: { id },
      data: {
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.discountType !== undefined
          ? { discountType: input.discountType }
          : {}),
        ...(input.discountValue !== undefined
          ? { discountValue: input.discountValue }
          : {}),
        ...(input.maxDiscountCents !== undefined
          ? { maxDiscountCents: input.maxDiscountCents }
          : {}),
        ...(input.minOrderCents !== undefined
          ? { minOrderCents: input.minOrderCents }
          : {}),
        ...(input.maxRedemptions !== undefined
          ? { maxRedemptions: input.maxRedemptions }
          : {}),
        ...(input.maxRedemptionsPerUser !== undefined
          ? { maxRedemptionsPerUser: input.maxRedemptionsPerUser }
          : {}),
        ...(input.firstOrderOnly !== undefined
          ? { firstOrderOnly: input.firstOrderOnly }
          : {}),
        ...(input.startsAt !== undefined
          ? { startsAt: input.startsAt ? new Date(input.startsAt) : null }
          : {}),
        ...(input.expiresAt !== undefined
          ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
      select: COUPON_SELECT,
    });
    await writeAudit(tx, actor, {
      action: "coupon.update",
      entityType: "Coupon",
      entityId: id,
      metadata: { changed: Object.keys(input) },
    });
    return coupon;
  });
  return toCouponView(updated);
}
