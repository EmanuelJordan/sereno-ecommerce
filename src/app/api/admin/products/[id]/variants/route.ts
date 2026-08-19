import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { createVariant } from "@/server/admin/product.service";
import {
  requireAdminActor,
  serviceErrorResponse,
} from "@/server/admin/route-helpers";
import { variantCreateSchema } from "@/server/admin/schemas";
import { noStore } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/admin/products/[id]/variants — cria uma variação no produto. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, variantCreateSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await params;
  try {
    const variant = await createVariant(guard.actor, id, parsed.data);
    return noStore(ok(variant, { status: 201 }));
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
