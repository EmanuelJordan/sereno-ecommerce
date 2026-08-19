import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import {
  getAdminProduct,
  updateProduct,
} from "@/server/admin/product.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { productUpdateSchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/admin/products/[id] — detalhe do produto com variações. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  try {
    return noStore(ok(await getAdminProduct(id)));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}

/** PATCH /api/admin/products/[id] — atualiza campos do produto. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, productUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  try {
    return noStore(ok(await updateProduct(guard.actor, id, parsed.data)));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
