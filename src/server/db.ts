import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "@/env";

/**
 * Cliente Prisma (singleton).
 *
 * Prisma 7: a conexão é feita por um driver adapter — o adapter (não o schema)
 * carrega a connection string. `env.DATABASE_URL` é validado em `src/env.ts`.
 * Nos testes de integração, o setup reescreve `process.env.DATABASE_URL` para o
 * banco `sereno_test` ANTES deste módulo ser importado, então o singleton já
 * conecta no banco de teste.
 *
 * O `globalThis` cache evita esgotar conexões com o hot-reload do Next em dev.
 */
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (env.NODE_ENV !== "production") globalForPrisma.prisma = db;
