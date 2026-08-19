import type { NextRequest } from "next/server";
import type { User } from "@/generated/prisma/client";
import { getClientIp, getClientIpFromHeaders } from "@/server/http/request";

/**
 * Contexto do administrador que executa uma mutação. Todo serviço de admin recebe
 * um `AdminActor` para gravar o `AdminAuditLog` (quem, de onde) na MESMA transação
 * da mutação — a auditoria nunca fica "para depois" nem pode divergir do efeito.
 */
export interface AdminActor {
  userId: string;
  ip: string | null;
  userAgent: string | null;
}

function normalizeIp(ip: string): string | null {
  return ip === "direct" || ip === "unknown" ? null : ip;
}

/** Monta o ator a partir do request (route handler) e do usuário já autorizado. */
export function adminActorFromRequest(
  req: NextRequest,
  user: User,
): AdminActor {
  return {
    userId: user.id,
    ip: normalizeIp(getClientIp(req)),
    userAgent: req.headers.get("user-agent"),
  };
}

/**
 * Monta o ator a partir dos `headers()` de um Server Action (não há NextRequest
 * no contexto de action). Mesma normalização de IP.
 */
export function adminActorFromHeaders(
  headers: Headers,
  user: User,
): AdminActor {
  return {
    userId: user.id,
    ip: normalizeIp(getClientIpFromHeaders(headers)),
    userAgent: headers.get("user-agent"),
  };
}
