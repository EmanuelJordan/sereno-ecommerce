import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { createCoupon, listCoupons } from "@/server/admin/coupon.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { couponCreateSchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

/** GET /api/admin/coupons — lista os cupons. */
export async function GET(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;
  return noStore(ok(await listCoupons()));
}

/** POST /api/admin/coupons — cria um cupom. */
export async function POST(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, couponCreateSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const coupon = await createCoupon(guard.actor, parsed.data);
    return noStore(ok(coupon, { status: 201 }));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
