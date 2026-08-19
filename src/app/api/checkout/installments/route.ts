import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { cartRateLimitKey, resolveCartOwner } from "@/server/cart/identity";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import { installmentsRateLimiter } from "@/server/security/rate-limit";
import { installmentOptionsSchema } from "@/server/services/checkout.schemas";
import { ServiceError } from "@/server/services/errors";
import { listCheckoutInstallmentOptions } from "@/server/services/installments.service";

// Depende do carrinho do request (totais server-side) — nunca cachear.
export const dynamic = "force-dynamic";

/**
 * POST /api/checkout/installments — opções de parcelamento para o seletor.
 * Handler fino: origin-check → rate limit → valida → carrinho do dono →
 * service. Nenhum valor monetário vem do cliente (só CEP + método de frete);
 * a base é recalculada no servidor e o total por parcela vem do provedor.
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const limit = await installmentsRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const parsed = await parseBody(req, installmentOptionsSchema);
  if (!parsed.ok) return parsed.response;

  const owner = await resolveCartOwner(req);
  try {
    const options = await listCheckoutInstallmentOptions(owner, {
      cep: parsed.data.cep,
      shippingMethod: parsed.data.shippingMethod,
    });
    return noStore(ok({ options }));
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
