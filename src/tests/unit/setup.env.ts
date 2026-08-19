// Placeholders de ambiente para testes UNITÁRIOS que importam `@/env`
// (ex.: a assinatura do cookie de carrinho usa `SESSION_SECRET`).
//
// Não conecta em banco — só satisfaz a validação de boot do `src/env.ts`. Só
// preenche o que estiver ausente; valores reais do .env/CI têm precedência. O
// `DATABASE_URL` é um placeholder válido como URL, mas nenhum teste unitário
// importa o Prisma, então nenhuma conexão é aberta.
import { config } from "dotenv";

config();

// Herméticos (sempre forçados): o `.env` de dev pode apontar APP_URL para um
// túnel público e PAYMENT_PROVIDER/SHIPPING_PROVIDER para gateways reais — nada
// disso pode vazar para a suíte (origin-check e os registries devem ver o
// ambiente de teste; o provider real de frete chamaria a rede).
process.env.APP_URL = "http://localhost:3000";
process.env.PAYMENT_PROVIDER = "mock";
process.env.SHIPPING_PROVIDER = "mock";
process.env.DATABASE_URL ??= "postgresql://sereno:sereno@localhost:5433/sereno";
process.env.CPF_ENCRYPTION_KEY ??= "test-cpf-key".padEnd(32, "0"); // >= 32 chars
process.env.SESSION_SECRET ??= "test-session-secret-0123456789"; // >= 16 chars
process.env.MOCK_WEBHOOK_SECRET ??= "test-webhook-secret";
