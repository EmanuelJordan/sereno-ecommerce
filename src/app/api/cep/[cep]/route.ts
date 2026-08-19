import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { lookupCep } from "@/server/address/cep.service";
import { getClientIp } from "@/server/http/request";
import { noStore, rateLimited } from "@/server/http/responses";
import { cepLookupRateLimiter } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/cep/[cep] — autopreenchimento de endereço a partir do CEP (proxy do
 * ViaCEP). Leitura pública sem sessão: rate limit por IP + sem cache. GET é
 * método seguro (sem mutação), então sem origin-check. 404 se o CEP não existe.
 * Mantém a CSP fechada — o browser só fala com `/api`, nunca com o ViaCEP direto.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ cep: string }> },
) {
  const limit = await cepLookupRateLimiter.check(getClientIp(req));
  if (!limit.ok) return rateLimited(limit);

  const { cep } = await ctx.params;
  const address = await lookupCep(cep);
  if (!address) return fail("cep_not_found", "CEP não encontrado.", 404);
  return noStore(ok(address));
}
