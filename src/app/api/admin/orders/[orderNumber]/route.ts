import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { getAdminOrder } from "@/server/admin/order-admin.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { noStore } from "@/server/http/responses";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orderNumber: string }> };

/** GET /api/admin/orders/[orderNumber] — detalhe completo (histórico, pagamentos). */
export async function GET(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const { orderNumber } = await params;
  try {
    return noStore(ok(await getAdminOrder(orderNumber)));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
