import { db } from "@/server/db";
import { logger } from "@/server/observability/logger";
import { decrypt } from "@/server/security/crypto";
import { getAppmaxAppCredentials, getAppmaxHosts } from "./config";

/**
 * Cliente HTTP do adapter Appmax.
 *
 * Regras (a integração Appmax–§6):
 *  - OAuth2 client_credentials; token vale 1 h, SEM refresh token. Cachear é
 *    obrigatório: a autenticação consome a quota mensal (100k req/mês) e a rota
 *    é "sensível" (5 req/min por email+IP).
 *  - Auth e API são HOSTS DISTINTOS (403 = host errado).
 *  - 429 vem com Retry-After; a quota mensal estourada bloqueia a API inteira.
 *  - Nenhuma rota de escrita tem chave de idempotência — timeout é AMBÍGUO;
 *    quem chama nunca repete cegamente uma escrita (consultar antes).
 */

const DEFAULT_TIMEOUT_MS = 15_000;
const TOKEN_SAFETY_MARGIN_MS = 60_000; // renova 1 min antes de expirar

export class AppmaxApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "AppmaxApiError";
  }
}

// ── Cache de token por client_id (app e merchant compartilham a mecânica) ────
interface CachedToken {
  token: string;
  expiresAt: number;
}
const tokenCache = new Map<string, CachedToken>();

/** Uso exclusivo de testes: zera o cache de tokens. */
export function resetAppmaxTokenCache(): void {
  tokenCache.clear();
}

/**
 * Extrai uma mensagem legível dos formatos de erro INCONSISTENTES da Appmax
 * (§4): `{error}` string/objeto, `{errors}` array/mapa campo→array, `{message}`.
 * Nunca lança; sempre devolve algo utilizável em log.
 */
function extractErrorMessage(body: unknown): string {
  if (typeof body !== "object" || body === null) return "Erro Appmax sem corpo.";
  const b = body as Record<string, unknown>;
  const candidates = [b.error, b.errors, b.message];
  for (const c of candidates) {
    if (typeof c === "string" && c) return c;
    if (typeof c === "object" && c !== null) {
      try {
        return JSON.stringify(c).slice(0, 500);
      } catch {
        /* segue para o próximo candidato */
      }
    }
  }
  return "Erro Appmax sem mensagem.";
}

async function fetchJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ status: number; body: unknown; retryAfterSeconds?: number }> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Corpo vazio/não-JSON (ex.: 5xx de proxy) — o status já conta a história.
  }
  const retryAfterHeader = res.headers.get("retry-after");
  const retryAfterSeconds = retryAfterHeader
    ? Number.parseInt(retryAfterHeader, 10) || undefined
    : undefined;
  return { status: res.status, body, retryAfterSeconds };
}

/**
 * Obtém (com cache) um access token para o par de credenciais dado.
 * `POST {auth}/oauth2/token` responde PLANO (sem envelope `data`).
 */
export async function getAccessToken(
  clientId: string,
  clientSecret: string,
): Promise<string> {
  const cached = tokenCache.get(clientId);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const { authUrl } = getAppmaxHosts();
  const { status, body, retryAfterSeconds } = await fetchJson(
    `${authUrl}/oauth2/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      }),
    },
    DEFAULT_TIMEOUT_MS,
  );

  const token = (body as { access_token?: unknown } | null)?.access_token;
  const expiresIn = (body as { expires_in?: unknown } | null)?.expires_in;
  if (status < 200 || status >= 300 || typeof token !== "string" || !token) {
    // 403 aqui costuma ser host de auth errado (§5) — mensagem acionável.
    throw new AppmaxApiError(
      `Falha ao autenticar na Appmax (HTTP ${status}): ${extractErrorMessage(body)}` +
        (status === 403 ? " — confira APPMAX_AUTH_URL (auth ≠ api)." : ""),
      status,
      retryAfterSeconds,
    );
  }

  const ttlMs =
    (typeof expiresIn === "number" && expiresIn > 0 ? expiresIn : 3600) * 1000;
  tokenCache.set(clientId, {
    token,
    expiresAt: Date.now() + ttlMs - TOKEN_SAFETY_MARGIN_MS,
  });
  return token;
}

export interface AppmaxRequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  timeoutMs?: number;
}

/** Chamada crua à API (host de API) com um Bearer já resolvido. */
export async function appmaxRequest<T>(
  token: string,
  path: string,
  opts: AppmaxRequestOptions = {},
): Promise<T> {
  const { apiUrl } = getAppmaxHosts();
  const { status, body, retryAfterSeconds } = await fetchJson(
    `${apiUrl}${path}`,
    {
      method: opts.method ?? "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    },
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  if (status < 200 || status >= 300) {
    if (status === 429) {
      logger.warn(
        { path, retryAfterSeconds },
        "appmax: rate limit atingido (quota mensal estourada bloqueia tudo — §6)",
      );
    }
    throw new AppmaxApiError(
      `Appmax ${opts.method ?? "POST"} ${path} → HTTP ${status}: ${extractErrorMessage(body)}`,
      status,
      retryAfterSeconds,
    );
  }
  return body as T;
}

// ── Credenciais/token do MERCHANT (persistidas na instalação) ────────────────

export async function getMerchantCredentials(): Promise<{
  clientId: string;
  clientSecret: string;
}> {
  const installation = await db.gatewayInstallation.findUnique({
    where: { provider: "appmax" },
    select: { clientId: true, clientSecretEncrypted: true, installedAt: true },
  });
  if (!installation?.clientId || !installation.clientSecretEncrypted) {
    throw new Error(
      "Instalação Appmax ausente/incompleta: rode o fluxo de instalação " +
        "(a integração Appmax) antes de transacionar.",
    );
  }
  return {
    clientId: installation.clientId,
    clientSecret: decrypt(installation.clientSecretEncrypted),
  };
}

/**
 * Chamada transacional em nome do merchant. Num 401 (token revogado fora do
 * nosso controle — ex.: reinstalação) invalida o cache e re-tenta UMA vez.
 * Seguro mesmo em rotas sem idempotência: o retry só acontece quando a Appmax
 * respondeu 401, ou seja, a requisição foi REJEITADA antes de qualquer efeito.
 */
export async function merchantRequest<T>(
  path: string,
  opts: AppmaxRequestOptions = {},
): Promise<T> {
  const { clientId, clientSecret } = await getMerchantCredentials();
  const token = await getAccessToken(clientId, clientSecret);
  try {
    return await appmaxRequest<T>(token, path, opts);
  } catch (err) {
    if (err instanceof AppmaxApiError && err.status === 401) {
      tokenCache.delete(clientId);
      const fresh = await getAccessToken(clientId, clientSecret);
      return appmaxRequest<T>(fresh, path, opts);
    }
    throw err;
  }
}

/** Token do APP (fluxo de instalação). */
export async function getAppToken(): Promise<string> {
  const { clientId, clientSecret } = getAppmaxAppCredentials();
  return getAccessToken(clientId, clientSecret);
}
