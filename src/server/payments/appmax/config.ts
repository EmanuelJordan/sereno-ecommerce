import { env } from "@/env";

/**
 * Config do adapter Appmax — a costura única entre `env` e o módulo.
 *
 * Getters LAZY de propósito: o registry importa o provider em todo boot
 * (inclusive com PAYMENT_PROVIDER=mock em dev/CI), então nada aqui pode lançar
 * em import-time. Cada fluxo valida o que precisa na hora e falha com mensagem
 * acionável. Os testes unitários mockam ESTE módulo (seam de teste).
 */

export interface AppmaxHosts {
  authUrl: string;
  apiUrl: string;
  adminUrl: string;
}

export function getAppmaxHosts(): AppmaxHosts {
  return {
    authUrl: env.APPMAX_AUTH_URL,
    apiUrl: env.APPMAX_API_URL,
    adminUrl: env.APPMAX_ADMIN_URL,
  };
}

export interface AppmaxAppCredentials {
  uuid: string;
  numericalId: number;
  clientId: string;
  clientSecret: string;
}

/** Credenciais do APP (AppStore) — só o fluxo de instalação usa. */
export function getAppmaxAppCredentials(): AppmaxAppCredentials {
  const uuid = env.APPMAX_APP_UUID;
  const numericalId = env.APPMAX_APP_NUMERICAL_ID;
  const clientId = env.APPMAX_APP_CLIENT_ID;
  const clientSecret = env.APPMAX_APP_CLIENT_SECRET;
  if (!uuid || !numericalId || !clientId || !clientSecret) {
    throw new Error(
      "Credenciais do app Appmax ausentes no ambiente (APPMAX_APP_UUID, " +
        "APPMAX_APP_NUMERICAL_ID, APPMAX_APP_CLIENT_ID, APPMAX_APP_CLIENT_SECRET). " +
        "Ver a integração Appmax",
    );
  }
  return { uuid, numericalId, clientId, clientSecret };
}

/** UUID do app para cross-check do envelope de webhook. null = não configurado. */
export function getAppmaxAppUuid(): string | null {
  return env.APPMAX_APP_UUID ?? null;
}

/** Numerical ID do app para cross-check do health check. null = não configurado. */
export function getAppmaxAppNumericalId(): number | null {
  return env.APPMAX_APP_NUMERICAL_ID ?? null;
}

/**
 * Segredo de path do webhook (`/api/webhooks/payments/appmax/[secret]`).
 * null = webhook Appmax fechado (verify falha sempre — nunca aberto por omissão).
 */
export function getAppmaxWebhookSecret(): string | null {
  return env.APPMAX_WEBHOOK_SECRET ?? null;
}

/**
 * Segredo de path das rotas de instalação (validate/callback).
 * null = rotas de instalação desabilitadas (503, padrão CRON_SECRET).
 */
export function getAppmaxInstallSecret(): string | null {
  return env.APPMAX_INSTALL_SECRET ?? null;
}
