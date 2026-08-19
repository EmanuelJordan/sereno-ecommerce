import { z } from "zod";

/**
 * Validação central de variáveis de ambiente.
 * Importar `env` daqui (nunca ler `process.env` direto no código de app)
 * garante que qualquer variável ausente/ inválida derrube o processo no boot,
 * com mensagem clara, em vez de causar um erro obscuro em runtime.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_URL: z.string().url(),

  DATABASE_URL: z.string().url(),
  TEST_DATABASE_URL: z.string().url().optional(),

  // Chave AES-256-GCM (32 bytes em base64 → 44 chars com padding).
  CPF_ENCRYPTION_KEY: z
    .string()
    .min(32, "CPF_ENCRYPTION_KEY deve ter pelo menos 32 caracteres"),
  SESSION_SECRET: z
    .string()
    .min(16, "SESSION_SECRET deve ter pelo menos 16 caracteres"),

  // Confiar nos cabeçalhos de encaminhamento (X-Forwarded-For/X-Real-IP) para
  // derivar o IP do cliente. Só habilite atrás de um proxy reverso confiável
  // que DEFINE esse cabeçalho e descarta o valor do cliente (VPS). Em conexão
  // direta, mantenha `false` — senão o IP é forjável e o rate limit por IP vira
  // inútil. (coerção explícita: só a string "true" liga.)
  TRUST_PROXY_HEADERS: z
    .string()
    .optional()
    .transform((v) => v === "true"),

  // Nº de proxies CONFIÁVEIS que anexam ao X-Forwarded-For entre o app e a
  // internet. O IP real do cliente é lido `TRUSTED_PROXY_COUNT` hops a partir da
  // direita da cadeia (a borda que nós controlamos escreve à direita; o que está
  // à esquerda é fornecido pelo cliente e não é confiável). Só tem efeito com
  // TRUST_PROXY_HEADERS=true. 1 = um único reverse proxy (nginx) na nossa frente.
  TRUSTED_PROXY_COUNT: z.coerce.number().int().min(1).default(1),

  // Nível de log (pino). Ausente → derivado do NODE_ENV (silent em test).
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .optional(),

  // Segredo Bearer para o endpoint de manutenção (/api/cron/sweep). Ausente →
  // o endpoint fica desabilitado (503). Defina no cron da VPS.
  CRON_SECRET: z.string().min(16).optional(),

  PAYMENT_PROVIDER: z.string().default("mock"),
  MOCK_WEBHOOK_SECRET: z.string().min(1),

  // ── Appmax (a integração Appmax) ──
  // Credenciais do APP (AppStore) — usadas SÓ no fluxo de instalação e no
  // cross-check de webhooks. As credenciais TRANSACIONAIS (merchant) não vivem
  // em env: são geradas na instalação e persistidas cifradas no banco
  // (GatewayInstallation). Hosts têm default de SANDBOX de propósito: produção
  // precisa sobrescrever explicitamente (fail-safe: esquecer = cobrar em
  // sandbox, que falha visível; o inverso seria cobrar de verdade em teste).
  APPMAX_APP_UUID: z.string().uuid().optional(),
  APPMAX_APP_NUMERICAL_ID: z.coerce.number().int().positive().optional(),
  APPMAX_APP_CLIENT_ID: z.string().min(1).optional(),
  APPMAX_APP_CLIENT_SECRET: z.string().min(1).optional(),
  APPMAX_AUTH_URL: z.string().url().default("https://auth.sandboxappmax.com.br"),
  APPMAX_API_URL: z.string().url().default("https://api.sandboxappmax.com.br"),
  APPMAX_ADMIN_URL: z
    .string()
    .url()
    .default("https://breakingcode.sandboxappmax.com.br"),
  // Segredos de path das rotas públicas do fluxo Appmax (webhook e instalação).
  // O webhook da Appmax NÃO tem assinatura — o segredo no path é a 1ª camada de
  // defesa (a 2ª é a reconsulta na API). Ausentes → as rotas ficam fechadas.
  APPMAX_WEBHOOK_SECRET: z.string().min(16).optional(),
  APPMAX_INSTALL_SECRET: z.string().min(16).optional(),
  // Gateway de TOKENIZAÇÃO do Appmax — o browser tokeniza o cartão direto
  // contra ele (o PAN nunca toca o nosso servidor — D7). HTTPS obrigatório: a
  // origem também entra na CSP (connect-src); http quebraria a
  // confidencialidade do PAN. ⚠ NÃO é o host `scripts.appmax.com.br` da doc
  // (aquele é CDN estática, bloqueia POST): os endpoints reais vivem DENTRO
  // dos bundles appmax.min.js (descoberto em 2026-08-04 — a integração Appmax).
  // Default = SANDBOX de propósito (mesma convenção dos outros hosts);
  // produção sobrescreve com o gateway do bundle de produção.
  APPMAX_TOKENIZE_URL: z
    .string()
    .url()
    .refine(
      (v) => v.startsWith("https://"),
      "APPMAX_TOKENIZE_URL precisa ser https",
    )
    .default(
      "https://2ufaxwvzb7.execute-api.us-east-1.amazonaws.com/development",
    ),

  SHIPPING_PROVIDER: z.string().default("mock"),

  // ── Melhor Envio (frete real; docs/FRETE.md) ──
  // Token PESSOAL gerado no painel do Melhor Envio (Bearer) — é SEGREDO. Sandbox
  // no dev, produção depois. Obrigatório com SHIPPING_PROVIDER=melhorenvio (o
  // preflight abaixo derruba o boot se faltar); ausente com o mock ativo = ok.
  MELHOR_ENVIO_TOKEN: z.string().min(1).optional(),
  // Base da API. Default = SANDBOX de propósito (mesma convenção do Appmax):
  // produção precisa sobrescrever com https://www.melhorenvio.com.br.
  MELHOR_ENVIO_API_URL: z
    .string()
    .url()
    .default("https://sandbox.melhorenvio.com.br"),
  // CEP de origem (de onde os pedidos são postados). Normaliza para 8 dígitos.
  SHIPPING_ORIGIN_CEP: z
    .string()
    .default("01001000")
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => /^\d{8}$/.test(v), "SHIPPING_ORIGIN_CEP deve ter 8 dígitos."),

  // SMTP: dev usa o Mailpit (localhost:1025, sem TLS); produção usa provedor
  // real (Zoho: smtp.zoho.com:465 + senha de aplicativo). TLS é derivado da
  // porta no provider (465 = implícito; outras + produção = STARTTLS
  // obrigatório). O From precisa ser a própria conta autenticada (Zoho recusa
  // remetente divergente).
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().default("Sereno <contato@your-domain.example>"),

  // Destino do aviso interno de "novo pedido pago" (o sócio da logística). Opcional
  // de propósito: sem ele o aviso é no-op e o pedido segue normal; defina na VPS
  // para o responsável pelo envio receber cada pedido a postar.
  OPS_EMAIL: z.string().email().optional(),
});

type EnvData = z.infer<typeof envSchema>;

/**
 * Preflight de PRODUÇÃO (exportado para os testes) — regras que só fazem
 * sentido em runtime real. Fail-closed: um `.env` de produção apontando para
 * sandbox, sem https ou sem os segredos operacionais derruba o boot com
 * mensagem clara, em vez de subir uma loja que cobra no lugar errado, perde
 * reconciliação ou manda e-mail em texto claro.
 */
export function productionPreflightIssues(
  data: Pick<
    EnvData,
    | "APP_URL"
    | "CRON_SECRET"
    | "SMTP_USER"
    | "SMTP_PASSWORD"
    | "PAYMENT_PROVIDER"
    | "APPMAX_AUTH_URL"
    | "APPMAX_API_URL"
    | "APPMAX_ADMIN_URL"
    | "APPMAX_TOKENIZE_URL"
    | "APPMAX_APP_CLIENT_ID"
    | "APPMAX_APP_CLIENT_SECRET"
    | "APPMAX_INSTALL_SECRET"
    | "SHIPPING_PROVIDER"
    | "MELHOR_ENVIO_API_URL"
  >,
): { path: keyof EnvData; message: string }[] {
  const issues: { path: keyof EnvData; message: string }[] = [];

  if (!data.APP_URL.startsWith("https://")) {
    issues.push({
      path: "APP_URL",
      message:
        "APP_URL precisa ser https em produção (cookies __Host- e origin-check dependem disso).",
    });
  }
  // O sweep é dependência funcional da reconciliação de pagamento (webhook da
  // Appmax re-tenta por ~6,5h e depois DESCARTA) — sem cron, pagamento pode sumir.
  if (!data.CRON_SECRET) {
    issues.push({
      path: "CRON_SECRET",
      message:
        "CRON_SECRET é obrigatório em produção (o cron do sweep reconcilia pagamentos com webhook perdido).",
    });
  }
  if (!data.SMTP_USER || !data.SMTP_PASSWORD) {
    issues.push({
      path: "SMTP_USER",
      message:
        "SMTP_USER e SMTP_PASSWORD são obrigatórios em produção (e-mail transacional sempre autenticado).",
    });
  }

  if (data.PAYMENT_PROVIDER === "appmax") {
    for (const key of [
      "APPMAX_AUTH_URL",
      "APPMAX_API_URL",
      "APPMAX_ADMIN_URL",
    ] as const) {
      if (data[key].includes("sandbox")) {
        issues.push({
          path: key,
          message: `${key} aponta para o SANDBOX — em produção use o host real (a integração Appmax).`,
        });
      }
    }
    if (
      data.APPMAX_TOKENIZE_URL.includes("sandbox") ||
      data.APPMAX_TOKENIZE_URL.includes("/development")
    ) {
      issues.push({
        path: "APPMAX_TOKENIZE_URL",
        message:
          "APPMAX_TOKENIZE_URL aponta para o gateway de sandbox — extraia o de produção do bundle appmax.min.js (a integração Appmax).",
      });
    }
    for (const key of [
      "APPMAX_APP_CLIENT_ID",
      "APPMAX_APP_CLIENT_SECRET",
      "APPMAX_INSTALL_SECRET",
    ] as const) {
      if (data[key] === undefined) {
        issues.push({
          path: key,
          message: `${key} é obrigatório em produção com PAYMENT_PROVIDER=appmax (instalação e rotas do fluxo Appmax).`,
        });
      }
    }
  }

  // Frete real: em produção o host não pode apontar para o sandbox (fail-safe —
  // esquecer cotaria contra o ambiente de teste, com preços/prazos irreais).
  if (
    data.SHIPPING_PROVIDER === "melhorenvio" &&
    data.MELHOR_ENVIO_API_URL.includes("sandbox")
  ) {
    issues.push({
      path: "MELHOR_ENVIO_API_URL",
      message:
        "MELHOR_ENVIO_API_URL aponta para o SANDBOX — em produção use https://www.melhorenvio.com.br.",
    });
  }

  return issues;
}

/** Schema completo (exportado só para os testes de preflight). */
export const refinedEnvSchema = envSchema.superRefine((data, ctx) => {
  // Com o provedor real ativo, o mínimo operacional precisa existir no boot:
  // sem o app UUID/ID o webhook não valida origem; sem o segredo de path o
  // endpoint de webhook fica inautenticável (a Appmax não assina webhooks).
  if (data.PAYMENT_PROVIDER === "appmax") {
    for (const key of [
      "APPMAX_APP_UUID",
      "APPMAX_APP_NUMERICAL_ID",
      "APPMAX_WEBHOOK_SECRET",
    ] as const) {
      if (data[key] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} é obrigatório com PAYMENT_PROVIDER=appmax.`,
        });
      }
    }
  }

  // Carrier real de frete ativo exige o token no boot (em qualquer ambiente) —
  // sem ele toda cotação cairia na tabela silenciosamente. Fail-closed.
  if (data.SHIPPING_PROVIDER === "melhorenvio" && !data.MELHOR_ENVIO_TOKEN) {
    ctx.addIssue({
      code: "custom",
      path: ["MELHOR_ENVIO_TOKEN"],
      message: "MELHOR_ENVIO_TOKEN é obrigatório com SHIPPING_PROVIDER=melhorenvio.",
    });
  }

  // Preflight de produção — só em RUNTIME real. Durante o `next build` o Next
  // força NODE_ENV=production e seta NEXT_PHASE=phase-production-build, e o
  // build roda com segredos dummy (Dockerfile builder, CI, `pnpm build` local);
  // o portão de verdade é o boot do servidor, onde NEXT_PHASE não existe.
  if (
    data.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    for (const issue of productionPreflightIssues(data)) {
      ctx.addIssue({
        code: "custom",
        path: [issue.path],
        message: issue.message,
      });
    }
  }
});

const parsed = refinedEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "❌ Variáveis de ambiente inválidas:",
    z.flattenError(parsed.error).fieldErrors,
  );
  throw new Error("Configuração de ambiente inválida. Veja .env.example.");
}

export const env = parsed.data;

export const isProd = env.NODE_ENV === "production";
export const isDev = env.NODE_ENV === "development";
export const isTest = env.NODE_ENV === "test";
