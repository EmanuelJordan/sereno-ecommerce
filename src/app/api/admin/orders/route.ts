import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { listAdminOrders } from "@/server/admin/order-admin.service";
import { requireAdminActor } from "@/server/admin/route-helpers";
import { orderListQuerySchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";

export const dynamic = "force-dynamic";

/** GET /api/admin/orders[?status&needsAttention&page&pageSize] — listagem filtrada. */
export async function GET(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const sp = req.nextUrl.searchParams;
  const parsed = orderListQuerySchema.safeParse({
    ...(sp.has("status") ? { status: sp.get("status") } : {}),
    ...(sp.has("needsAttention")
      ? { needsAttention: sp.get("needsAttention") }
      : {}),
    ...(sp.has("page") ? { page: sp.get("page") } : {}),
    ...(sp.has("pageSize") ? { pageSize: sp.get("pageSize") } : {}),
  });
  if (!parsed.success) {
    return fail("validation_error", "Filtros inválidos.", 422);
  }

  return noStore(ok(await listAdminOrders(parsed.data)));
}
