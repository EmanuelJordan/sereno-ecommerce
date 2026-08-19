import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Configuração de tooling do Prisma 7 (CLI: migrate, generate, db seed, studio).
 *
 * IMPORTANTE — por que `process.env` direto (e não `src/env.ts`):
 *  - Prisma 7 NÃO carrega `.env` automaticamente; por isso o `dotenv/config` acima.
 *  - Isto é config de build/tooling, executado fora do runtime da aplicação. Usar
 *    `src/env.ts` aqui exigiria TODOS os segredos da app (CPF_ENCRYPTION_KEY,
 *    SESSION_SECRET, …) só para rodar uma migração, e quebraria `generate` em CI.
 *  - A URL pode ficar indefinida durante `generate` (que não conecta ao banco);
 *    comandos que precisam do banco (migrate/seed) falham com erro claro se faltar.
 *
 * Troca dev/test: `NODE_ENV=test` seleciona TEST_DATABASE_URL (banco `sereno_test`),
 * usado pelos testes de integração e pelo `migrate deploy` do globalSetup do Vitest.
 */
const url =
  process.env.NODE_ENV === "test"
    ? process.env.TEST_DATABASE_URL
    : process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: { url },
});
