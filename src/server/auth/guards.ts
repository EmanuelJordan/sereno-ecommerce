import type { NextRequest, NextResponse } from "next/server";
import type { Session, User } from "@/generated/prisma/client";
import { UserRole } from "@/generated/prisma/enums";
import { fail } from "@/lib/api-response";
import { readSessionToken } from "./cookies";
import { type ValidatedSession, validateSessionToken } from "./session";

/**
 * Guards de autorização para route handlers.
 *
 * Retornam uma união discriminada em vez de lançar: o handler faz
 * `if (!guard.ok) return guard.response;` e segue com `guard.user` já tipado.
 * A verificação REAL de sessão acontece aqui (no banco) — o proxy.ts é só um
 * portão otimista de UX. (Server Components usam current-user.ts.)
 */
export type GuardResult =
  | { ok: true; user: User; session: Session; renewed: boolean }
  | { ok: false; response: NextResponse };

/** Resolve o usuário a partir do cookie do request. `null` se não autenticado. */
export async function getUserFromRequest(
  req: NextRequest,
): Promise<ValidatedSession | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  return validateSessionToken(token);
}

/** Exige um usuário autenticado (qualquer papel). */
export async function requireUserRequest(req: NextRequest): Promise<GuardResult> {
  const result = await getUserFromRequest(req);
  if (!result) {
    return { ok: false, response: fail("unauthorized", "Autenticação necessária.", 401) };
  }
  return { ok: true, ...result };
}

/** Exige um usuário autenticado COM papel ADMIN. Bloqueia CUSTOMER com 403. */
export async function requireAdminRequest(req: NextRequest): Promise<GuardResult> {
  const guard = await requireUserRequest(req);
  if (!guard.ok) return guard;
  if (guard.user.role !== UserRole.ADMIN) {
    return { ok: false, response: fail("forbidden", "Acesso restrito.", 403) };
  }
  return guard;
}
