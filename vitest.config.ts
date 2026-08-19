import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Dois projetos de teste (Vitest 4 usa `test.projects`; `workspace` saiu):
 *  - unit: puro, roda em qualquer lugar (money, CPF, máquina de estados…).
 *  - integration: conecta no Postgres `sereno_test`. Roda serial (um banco só
 *    compartilhado) e migra o banco antes via globalSetup.
 *
 * O alias `@` → src é necessário porque o Vitest não lê os paths do tsconfig.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts"],
          exclude: ["src/tests/integration/**"],
          // Preenche placeholders de env para os unit tests que importam @/env
          // (ex.: assinatura do cookie de carrinho). Não conecta em banco.
          setupFiles: ["./src/tests/unit/setup.env.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["src/tests/integration/**/*.test.ts"],
          // Ordem importa: 1) troca DATABASE_URL p/ o banco de teste,
          //               2) só então liga o Prisma e registra o truncate.
          setupFiles: [
            "./src/tests/integration/setup.env.ts",
            "./src/tests/integration/setup.db.ts",
          ],
          globalSetup: ["./src/tests/integration/global-setup.ts"],
          // Um banco compartilhado ⇒ nunca rodar arquivos em paralelo.
          fileParallelism: false,
          maxWorkers: 1,
          sequence: { concurrent: false },
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
