import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { clearSessionCookie, readSessionToken } from "@/server/auth/cookies";
import { invalidateSessionToken } from "@/server/auth/session";
import { noStore } from "@/server/http/responses";
import { checkOrigin } from "@/server/security/origin";

/**
 * POST /api/auth/logout — encerra a sessão atual (apaga do banco) e limpa o
 * cookie. Idempotente: sem sessão, ainda responde 200 e limpa o cookie.
 */
export async function POST(req: NextRequest) {
  const originError = checkOrigin(req);
  if (originError) return originError;

  const token = readSessionToken(req);
  if (token) await invalidateSessionToken(token);

  const res = ok({ loggedOut: true });
  clearSessionCookie(res);
  return noStore(res);
}
