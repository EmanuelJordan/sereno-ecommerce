import type { Prisma } from "@/generated/prisma/client";
import type { AdminActor } from "./context";

/**
 * Trilha de auditoria de admin (append-only). `writeAudit` é chamado DENTRO da
 * mesma transação da mutação — se a mutação reverte, o log some junto (nunca
 * registra um efeito que não aconteceu; nunca omite um que aconteceu).
 *
 * `metadata` guarda o contexto/diff da ação (ex.: campos alterados, transição de
 * status). NUNCA colocar PII sensível em claro aqui (CPF, senha) — este log é lido
 * por operadores e retido por muito tempo.
 */
export interface AuditEntry {
  action: string; // ex.: "product.update", "order.ship"
  entityType: string; // ex.: "Product", "Order"
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
}

export async function writeAudit(
  tx: Prisma.TransactionClient,
  actor: AdminActor,
  entry: AuditEntry,
): Promise<void> {
  await tx.adminAuditLog.create({
    data: {
      actorUserId: actor.userId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata ?? undefined,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    },
  });
}
