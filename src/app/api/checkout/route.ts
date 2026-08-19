import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { clearCartCookie } from "@/server/cart/cookies";
import { cartRateLimitKey, resolveCartOwner } from "@/server/cart/identity";
import { getClientIp } from "@/server/http/request";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import { checkoutRateLimiter } from "@/server/security/rate-limit";
import { checkoutSchema } from "@/server/services/checkout.schemas";
import { checkout } from "@/server/services/checkout.service";
import { ServiceError } from "@/server/services/errors";

/**
 * POST /api/checkout — cria o pedido a partir do carrinho e inicia o pagamento.
 * Handler fino: origin-check → rate limit → valida → resolve dono → service.
 * Para convidado, limpa o cookie do carrinho (consumido no checkout).
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await checkoutRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const parsed = await parseBody(req, checkoutSchema);
  if (!parsed.ok) return parsed.response;

  const owner = await resolveCartOwner(req);
  try {
    const result = await checkout(owner, parsed.data, {
      clientIp: getClientIp(req),
    });
    const res = ok(result, { status: 201 });
    if (owner.kind === "guest") clearCartCookie(res);
    return noStore(res);
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
