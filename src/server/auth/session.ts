import type { Session, User } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { generateSessionToken, hashToken } from "./tokens";

/**
 * Sessões de servidor com token opaco (padrão Lucia).
 *
 * - O token em claro só existe no cookie do cliente; o banco guarda o SHA-256.
 * - Expiração de 30 dias com renovação deslizante: quando falta menos que o
 *   limiar, estende a validade (sem trocar o token) para manter logado quem
 *   volta. Trocar a senha invalida todas as sessões (invalidateUserSessions).
 */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
export const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // renova na 2ª metade

export interface SessionMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
  sessionId: string;
}

export interface ValidatedSession {
  user: User;
  session: Session;
  /** true se a validade foi estendida agora (o cookie deve ser reescrito). */
  renewed: boolean;
}

/** Cria uma sessão nova e devolve o token em claro (só aqui ele existe). */
export async function createSession(
  userId: string,
  meta: SessionMeta = {},
): Promise<CreatedSession> {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  const session = await db.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    },
  });

  return { token, expiresAt, sessionId: session.id };
}

/**
 * Valida um token de sessão. Retorna o usuário e a sessão, ou `null` se o token
 * é desconhecido, expirou, ou pertence a um usuário anonimizado/excluído.
 * Sessões expiradas são apagadas de forma oportunista.
 */
export async function validateSessionToken(
  token: string,
): Promise<ValidatedSession | null> {
  const tokenHash = hashToken(token);

  const session = await db.session.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!session) return null;

  const now = Date.now();

  // Expirada → limpa e trata como inválida.
  if (session.expiresAt.getTime() <= now) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  // Usuário anonimizado/excluído (LGPD) não autentica mais.
  if (session.user.deletedAt) {
    await db.session.deleteMany({ where: { userId: session.user.id } });
    return null;
  }

  // Renovação deslizante: estende quando entrou na 2ª metade da validade.
  let renewed = false;
  let { expiresAt } = session;
  if (expiresAt.getTime() - now < SESSION_RENEW_THRESHOLD_MS) {
    expiresAt = new Date(now + SESSION_TTL_MS);
    await db.session.update({ where: { id: session.id }, data: { expiresAt } });
    renewed = true;
  }

  const { user, ...sessionOnly } = session;
  return { user, session: { ...sessionOnly, expiresAt }, renewed };
}

/** Invalida (logout) a sessão dona deste token. Idempotente. */
export async function invalidateSessionToken(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  await db.session.deleteMany({ where: { tokenHash } });
}

/** Invalida TODAS as sessões de um usuário (troca de senha, "sair de todos"). */
export async function invalidateUserSessions(userId: string): Promise<void> {
  await db.session.deleteMany({ where: { userId } });
}
