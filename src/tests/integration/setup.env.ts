// Setup de ambiente para testes de integração — DEVE ser o primeiro setupFile.
//
// Não importa Prisma/env aqui: um `import` estático seria içado (hoisted) para
// cima da troca de variáveis abaixo, e o singleton do Prisma conectaria no banco
// de DEV. Por ser um módulo separado, os setups/testes seguintes já enxergam o
// DATABASE_URL apontando para `sereno_test`.
import { config } from "dotenv";

// dotenv não sobrescreve o que já está em process.env (útil em CI).
config();

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  throw new Error(
    "TEST_DATABASE_URL ausente — testes de integração exigem o banco sereno_test.",
  );
}

// A partir daqui, toda conexão Prisma deste worker vai para o banco de teste.
process.env.DATABASE_URL = testUrl;
// process.env.NODE_ENV é tipado como readonly (augmentation do Next) — cast p/ escrever.
(process.env as { NODE_ENV?: string }).NODE_ENV = "test";

// src/env.ts valida TODOS os segredos da app no boot, e db.ts importa @/env.
// Testes de schema não usam pagamento/cripto, mas o boot exigiria esses segredos.
// Preenchemos placeholders só se ausentes (CI sem .env) — valores reais têm
// precedência, então dev/local não são afetados.
//
// EXCEÇÕES herméticas (sempre forçadas): APP_URL ancora o origin-check (CSRF)
// dos handlers — os testes constroem requests contra localhost, e o `.env` de
// dev pode apontar para um túnel público (ngrok) sem que isso deva quebrar a
// suíte. PAYMENT_PROVIDER e SHIPPING_PROVIDER idem: a suíte é escrita contra os
// mocks; dev com `appmax`/`melhorenvio` ligado não pode vazar para cá (chamaria
// o gateway real / a rede).
process.env.APP_URL = "http://localhost:3000";
process.env.PAYMENT_PROVIDER = "mock";
process.env.SHIPPING_PROVIDER = "mock";
process.env.CPF_ENCRYPTION_KEY ??= "test-cpf-key".padEnd(32, "0"); // >= 32 chars
process.env.SESSION_SECRET ??= "test-session-secret-0123456789"; // >= 16 chars
process.env.MOCK_WEBHOOK_SECRET ??= "test-webhook-secret";
process.env.CRON_SECRET ??= "test-cron-secret-0123456789abcdef"; // >= 16 chars
