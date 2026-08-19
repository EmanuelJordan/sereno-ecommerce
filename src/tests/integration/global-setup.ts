import { execSync } from "node:child_process";
import { config } from "dotenv";

/**
 * Roda uma vez, antes de os workers subirem: garante que o banco `sereno_test`
 * está com todas as migrações aplicadas. `NODE_ENV=test` faz o prisma.config.ts
 * escolher TEST_DATABASE_URL; `migrate deploy` só reaplica migrações commitadas
 * (sem shadow db, não-interativo — ideal para teste/CI).
 */
export default function setup() {
  config();
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error(
      "TEST_DATABASE_URL ausente — testes de integração exigem o banco sereno_test.",
    );
  }

  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "test" },
  });
}
