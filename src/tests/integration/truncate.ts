import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Limpa todas as tabelas do schema `public` entre testes.
 *
 * Lê os nomes das tabelas do próprio banco (pg_tables), então nunca desatualiza
 * quando o schema cresce. Um único TRUNCATE ... RESTART IDENTITY CASCADE zera
 * linhas, sequences e respeita as FKs de uma vez.
 */
const PROTECTED = new Set(["_prisma_migrations"]);

let cachedList: string | null = null; // o schema é estático dentro de um run

export async function truncateAll(db: PrismaClient): Promise<void> {
  if (cachedList === null) {
    // Salvaguarda: só truncamos um banco cujo nome termina em "_test".
    // Um TEST_DATABASE_URL mal configurado apontando p/ dev/prod seria
    // catastrófico (TRUNCATE CASCADE apaga tudo) — abortamos antes.
    const dbRows = await db.$queryRaw<Array<{ current_database: string }>>`
      SELECT current_database()
    `;
    const dbName = dbRows[0]?.current_database;
    if (!dbName || !/_test$/.test(dbName)) {
      throw new Error(
        `truncateAll recusado: conectado ao banco "${dbName}", que não termina ` +
          `em "_test". Abortando para não apagar dados de desenvolvimento/produção.`,
      );
    }

    const tableRows = await db.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    `;
    const tables = tableRows
      .map((r) => r.tablename)
      .filter((t) => !PROTECTED.has(t))
      .map((t) => `"public"."${t}"`); // aspas p/ sobreviver a maiúsculas/reservadas

    if (tables.length === 0) return;
    cachedList = tables.join(", ");
  }

  await db.$executeRawUnsafe(
    `TRUNCATE TABLE ${cachedList} RESTART IDENTITY CASCADE;`,
  );
}
