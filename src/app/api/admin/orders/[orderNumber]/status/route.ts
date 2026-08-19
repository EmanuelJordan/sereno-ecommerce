import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { adminTransitionOrder } from "@/server/admin/order-admin.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { orderTransitionSchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orderNumber: string }> };

/** POST /api/admin/orders/[orderNumber]/status — transição guardada pela máquina de estados. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, orderTransitionSchema);
  if (!parsed.ok) return parsed.response;

  const { orderNumber } = await params;
  try {
    const view = await adminTransitionOrder(guard.actor, orderNumber, parsed.data);
    return noStore(ok(view));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
