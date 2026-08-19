import type { NextResponse } from "next/server";
import { fail } from "@/lib/api-response";
import type { RateLimitResult } from "@/server/security/rate-limit";

/** Resposta 429 padronizada com header `Retry-After`. */
export function rateLimited(result: RateLimitResult): NextResponse {
  const res = fail(
    "rate_limited",
    "Muitas tentativas. Tente novamente em instantes.",
    429,
  );
  res.headers.set("Retry-After", String(result.retryAfterSeconds));
  return res;
}

/** Resposta 413 para corpo acima do limite. */
export function payloadTooLarge(): NextResponse {
  return fail("payload_too_large", "Corpo da requisição excede o limite.", 413);
}

/**
 * Marca a resposta como não-cacheável. Usada em respostas autenticadas (ex.:
 * /me devolve PII do usuário) para impedir que um cache/CDN intermediário
 * armazene e sirva a resposta de um usuário a outro.
 */
export function noStore<T extends NextResponse>(res: T): T {
  res.headers.set("Cache-Control", "no-store");
  return res;
}
