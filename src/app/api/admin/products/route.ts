import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { productCreateSchema } from "@/server/admin/schemas";
import {
  createProduct,
  listAdminProducts,
} from "@/server/admin/product.service";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

/** GET /api/admin/products[?page&pageSize] — lista produtos (inclusive inativos). */
export async function GET(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;
  const sp = req.nextUrl.searchParams;
  const page = Number(sp.get("page")) || undefined;
  const pageSize = Number(sp.get("pageSize")) || undefined;
  return noStore(ok(await listAdminProducts({ page, pageSize })));
}

/** POST /api/admin/products — cria um produto. */
export async function POST(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, productCreateSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const product = await createProduct(guard.actor, parsed.data);
    return noStore(ok(product, { status: 201 }));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
