import type { NextRequest, NextResponse } from "next/server";
import type { User } from "@/generated/prisma/client";
import { fail } from "@/lib/api-response";
import { requireAdminRequest } from "@/server/auth/guards";
import { ServiceError } from "@/server/services/errors";
import { type AdminActor, adminActorFromRequest } from "./context";

/**
 * Utilitários dos route handlers de admin (Fase 6). Todo handler começa exigindo
 * ADMIN (o proxy é só UX; a checagem real está aqui, no banco) e mapeia qualquer
 * `ServiceError` para o envelope `{ ok:false, error }`.
 */

export type AdminGuard =
  | { ok: true; user: User; actor: AdminActor }
  | { ok: false; response: NextResponse };

/** Exige ADMIN e já devolve o ator de auditoria (userId + IP + user-agent). */
export async function requireAdminActor(req: NextRequest): Promise<AdminGuard> {
  const guard = await requireAdminRequest(req);
  if (!guard.ok) return { ok: false, response: guard.response };
  return { ok: true, user: guard.user, actor: adminActorFromRequest(req, guard.user) };
}

/** Mapeia um erro de serviço para resposta; relança o que não for de domínio. */
export function serviceErrorResponse(err: unknown): NextResponse {
  if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
  throw err;
}
