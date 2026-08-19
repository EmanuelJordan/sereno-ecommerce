import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { writeCartCookie } from "@/server/cart/cookies";
import { cartRateLimitKey, resolveCartOwner } from "@/server/cart/identity";
import { updateItemSchema } from "@/server/cart/schemas";
import { removeItem, updateItem } from "@/server/cart/service";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import { cartRateLimiter } from "@/server/security/rate-limit";
import { ServiceError } from "@/server/services/errors";

type RouteContext = { params: Promise<{ variantId: string }> };

/**
 * PATCH /api/cart/items/[variantId] — define a quantidade absoluta do item.
 * DELETE /api/cart/items/[variantId] — remove o item (idempotente).
 * A variante é identificada no path; o dono, pelo cookie/sessão.
 */
export async function PATCH(req: NextRequest, ctx: RouteContext) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await cartRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const parsed = await parseBody(req, updateItemSchema);
  if (!parsed.ok) return parsed.response;

  const { variantId } = await ctx.params;
  const owner = await resolveCartOwner(req);
  try {
    const result = await updateItem(owner, variantId, parsed.data.quantity);
    const res = ok(result.view);
    if (owner.kind === "guest") writeCartCookie(res, result.cartId);
    return noStore(res);
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}

export async function DELETE(req: NextRequest, ctx: RouteContext) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await cartRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const { variantId } = await ctx.params;
  const owner = await resolveCartOwner(req);
  try {
    const result = await removeItem(owner, variantId);
    const res = ok(result.view);
    if (owner.kind === "guest") writeCartCookie(res, result.cartId);
    return noStore(res);
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
