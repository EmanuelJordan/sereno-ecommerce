import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { cartRateLimitKey, resolveCartOwner } from "@/server/cart/identity";
import { getCart } from "@/server/cart/service";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import { shippingQuoteRateLimiter } from "@/server/security/rate-limit";
import { ServiceError } from "@/server/services/errors";
import { shippingQuoteSchema } from "@/server/shipping/schemas";
import { quoteShipping } from "@/server/shipping/service";

// Depende do carrinho do request (subtotal server-side) — nunca cachear.
export const dynamic = "force-dynamic";

/**
 * POST /api/shipping/quote — cota o frete para um CEP. Handler fino: origin-check →
 * rate limit → valida CEP → subtotal DO CARRINHO (nunca do cliente) → service.
 * O cliente só informa o destino; preço e prazo saem do servidor.
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await shippingQuoteRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const parsed = await parseBody(req, shippingQuoteSchema);
  if (!parsed.ok) return parsed.response;

  const owner = await resolveCartOwner(req);
  const cart = await getCart(owner);

  try {
    const options = await quoteShipping({
      cep: parsed.data.cep,
      subtotalCents: cart.subtotalCents,
    });
    return noStore(ok({ cep: parsed.data.cep, options }));
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
