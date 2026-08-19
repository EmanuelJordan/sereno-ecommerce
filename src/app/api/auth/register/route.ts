import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { writeSessionCookie } from "@/server/auth/cookies";
import { toUserDTO } from "@/server/auth/dto";
import { AuthError } from "@/server/auth/errors";
import { registerSchema } from "@/server/auth/schemas";
import { registerUser } from "@/server/auth/service";
import { createSession } from "@/server/auth/session";
import { clearCartCookie, readGuestCartId } from "@/server/cart/cookies";
import { mergeGuestCartIntoUser } from "@/server/cart/service";
import { getClientIp, getUserAgent } from "@/server/http/request";
import { noStore, rateLimited } from "@/server/http/responses";
import { parseBody } from "@/server/http/validate";
import { checkOrigin } from "@/server/security/origin";
import { registerRateLimiter } from "@/server/security/rate-limit";

/**
 * POST /api/auth/register — cadastra um CUSTOMER e já cria a sessão (auto-login).
 * Handler fino: origin-check → valida → rate limit → service → sessão + cookie.
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, registerSchema);
  if (!parsed.ok) return parsed.response;

  const ip = getClientIp(req);
  const limit = await registerRateLimiter.check(ip);
  if (!limit.ok) return rateLimited(limit);

  try {
    const user = await registerUser(parsed.data);
    const session = await createSession(user.id, {
      ipAddress: ip,
      userAgent: getUserAgent(req),
    });

    // Reivindica o carrinho de convidado (cookie) para a conta recém-criada.
    // Best-effort: uma falha aqui não pode derrubar o cadastro.
    const guestCartId = readGuestCartId(req);
    if (guestCartId) {
      try {
        await mergeGuestCartIntoUser(user.id, guestCartId);
      } catch {
        // Merge é acessório ao cadastro — segue mesmo se falhar.
      }
    }

    const res = ok(toUserDTO(user), { status: 201 });
    writeSessionCookie(res, session.token, session.expiresAt);
    if (guestCartId) clearCartCookie(res);
    return noStore(res);
  } catch (err) {
    if (err instanceof AuthError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
