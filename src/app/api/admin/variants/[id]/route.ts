import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { updateVariant } from "@/server/admin/product.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { variantUpdateSchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/admin/variants/[id] — atualiza uma variação (nunca o estoque). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, variantUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  try {
    return noStore(ok(await updateVariant(guard.actor, id, parsed.data)));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
