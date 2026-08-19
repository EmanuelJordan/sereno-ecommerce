import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { readSessionToken, writeSessionCookie } from "@/server/auth/cookies";
import { toUserDTO } from "@/server/auth/dto";
import { requireUserRequest } from "@/server/auth/guards";
import { noStore } from "@/server/http/responses";

// Depende do cookie do request — nunca prerenderizar/cachear.
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/me — retorna o usuário autenticado (DTO seguro) ou 401.
 * Verificação real de sessão contra o banco (não é checagem otimista).
 */
export async function GET(req: NextRequest) {
  const guard = await requireUserRequest(req);
  if (!guard.ok) return noStore(guard.response);

  const res = ok(toUserDTO(guard.user));

  // Se a janela deslizante renovou a sessão, sincroniza a validade do cookie.
  if (guard.renewed) {
    const token = readSessionToken(req);
    if (token) writeSessionCookie(res, token, guard.session.expiresAt);
  }

  return noStore(res);
}
