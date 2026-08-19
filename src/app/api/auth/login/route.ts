import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { writeSessionCookie } from "@/server/auth/cookies";
import { toUserDTO } from "@/server/auth/dto";
import { AuthError } from "@/server/auth/errors";
import { loginSchema } from "@/server/auth/schemas";
import { authenticateUser } from "@/server/auth/service";
import { createSession } from "@/server/auth/session";
import { clearCartCookie, readGuestCartId } from "@/server/cart/cookies";
import { mergeGuestCartIntoUser } from "@/server/cart/service";
import { getClientIp, getUserAgent } from "@/server/http/request";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import {
  loginIpRateLimiter,
  loginRateLimiter,
} from "@/server/security/rate-limit";

/**
 * POST /api/auth/login — valida credenciais e abre sessão.
 * Dois throttles: grosso por IP (barra password spraying horizontal) e fino por
 * (IP + e-mail) (barra brute force vertical numa conta). Só o fino zera no
 * sucesso; o por IP decai sozinho.
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, loginSchema);
  if (!parsed.ok) return parsed.response;

  const ip = getClientIp(req);
  const ipLimit = await loginIpRateLimiter.check(ip);
  if (!ipLimit.ok) return rateLimited(ipLimit);

  const rlKey = `${ip}:${parsed.data.email}`;
  const limit = await loginRateLimiter.check(rlKey);
  if (!limit.ok) return rateLimited(limit);

  try {
    const user = await authenticateUser(parsed.data);
    // Sucesso: zera só o balde fino (não penaliza quem errou e depois acertou).
    loginRateLimiter.reset(rlKey);

    const session = await createSession(user.id, {
      ipAddress: ip,
      userAgent: getUserAgent(req),
    });

    // Funde o carrinho de convidado (cookie) no carrinho da conta. Best-effort:
    // uma falha aqui não pode derrubar o login.
    const guestCartId = readGuestCartId(req);
    if (guestCartId) {
      try {
        await mergeGuestCartIntoUser(user.id, guestCartId);
      } catch {
        // Merge é acessório ao login — segue mesmo se falhar.
      }
    }

    const res = ok(toUserDTO(user));
    writeSessionCookie(res, session.token, session.expiresAt);
    if (guestCartId) clearCartCookie(res);
    return noStore(res);
  } catch (err) {
    if (err instanceof AuthError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
