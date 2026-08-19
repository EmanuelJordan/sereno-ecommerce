import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { writeCartCookie } from "@/server/cart/cookies";
import { cartRateLimitKey, resolveCartOwner } from "@/server/cart/identity";
import { applyCouponSchema } from "@/server/cart/schemas";
import { applyCoupon, removeCoupon } from "@/server/cart/service";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import { cartRateLimiter } from "@/server/security/rate-limit";
import { ServiceError } from "@/server/services/errors";

/**
 * POST   /api/cart/coupon — aplica um cupom ao carrinho ({ code }).
 * DELETE /api/cart/coupon — remove o cupom (idempotente).
 * Handler fino: origin-check → rate limit → (valida) → resolve dono → service.
 * Para convidado, (re)grava o cookie do carrinho na resposta.
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await cartRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const parsed = await parseBody(req, applyCouponSchema);
  if (!parsed.ok) return parsed.response;

  const owner = await resolveCartOwner(req);
  try {
    const result = await applyCoupon(owner, parsed.data.code);
    const res = ok(result.view);
    if (owner.kind === "guest") writeCartCookie(res, result.cartId);
    return noStore(res);
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}

export async function DELETE(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await cartRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const owner = await resolveCartOwner(req);
  try {
    const result = await removeCoupon(owner);
    const res = ok(result.view);
    if (owner.kind === "guest") writeCartCookie(res, result.cartId);
    return noStore(res);
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
