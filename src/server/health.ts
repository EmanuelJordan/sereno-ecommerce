import { db } from "@/server/db";

/**
 * Ping simples no Postgres para o endpoint /api/health.
 * A partir da Fase 1 usa o PrismaClient (`@/server/db`) em vez do `pg` cru.
 */
export async function checkDatabase(): Promise<boolean> {
  try {
    const rows = await db.$queryRaw<Array<{ up: number }>>`SELECT 1 AS up`;
    return rows[0]?.up === 1;
  } catch {
    return false;
  }
}
