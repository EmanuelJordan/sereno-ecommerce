import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { getCoupon, updateCoupon } from "@/server/admin/coupon.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { couponUpdateSchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/admin/coupons/[id] — detalhe do cupom. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  try {
    return noStore(ok(await getCoupon(id)));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}

/** PATCH /api/admin/coupons/[id] — atualiza o cupom. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, couponUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  try {
    return noStore(ok(await updateCoupon(guard.actor, id, parsed.data)));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
