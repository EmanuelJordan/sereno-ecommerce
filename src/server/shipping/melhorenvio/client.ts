import { env } from "@/env";

/**
 * Cliente HTTP mínimo do Melhor Envio — só o endpoint de COTAÇÃO da Fase 1
 * (`POST /api/v2/me/shipment/calculate`, somente leitura, não gasta crédito).
 * Ver `docs/FRETE.md`. A geração de etiqueta/rastreio (Fase 2) entra depois.
 *
 * Decisões de resiliência (o funil de compra nunca pode travar por frete):
 *  - timeout curto com AbortController;
 *  - erros viram `MelhorEnvioApiError` com mensagem GENÉRICA (nunca ecoam o
 *    token nem o corpo do gateway) — o provider loga e cai na tabela (mock).
 */

export class MelhorEnvioApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "MelhorEnvioApiError";
  }
}

const TIMEOUT_MS = 5_000;

/** E-mail de contato exigido pelo Melhor Envio no User-Agent (extraído do From). */
const CONTACT_EMAIL = (
  env.EMAIL_FROM.match(/<([^>]+)>/)?.[1] ?? env.EMAIL_FROM
).trim();

function apiBase(): string {
  return env.MELHOR_ENVIO_API_URL.replace(/\/+$/, "");
}

/**
 * Chama o cálculo de frete e devolve o JSON cru (o provider valida/curadoria).
 * Lança `MelhorEnvioApiError` em timeout, rede, status != 2xx ou token ausente.
 */
export async function calculateShipment(body: unknown): Promise<unknown> {
  const token = env.MELHOR_ENVIO_TOKEN;
  // Guarda defensiva: o preflight do env já exige o token com o provider ativo.
  if (!token) throw new MelhorEnvioApiError("MELHOR_ENVIO_TOKEN ausente.", 401);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${apiBase()}/api/v2/me/shipment/calculate`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        // O Melhor Envio EXIGE um User-Agent identificando a aplicação + um
        // e-mail de contato; sem ele a API recusa a requisição.
        "User-Agent": `Sereno (${CONTACT_EMAIL})`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      throw new MelhorEnvioApiError(
        `Melhor Envio respondeu ${res.status}.`,
        res.status,
      );
    }
    return (await res.json()) as unknown;
  } catch (err) {
    if (err instanceof MelhorEnvioApiError) throw err;
    // Timeout/abort/rede/JSON inválido — mensagem genérica (sem vazar detalhe).
    throw new MelhorEnvioApiError(
      err instanceof Error && err.name === "AbortError"
        ? "Tempo esgotado ao cotar o frete."
        : "Falha de rede ao cotar o frete.",
    );
  } finally {
    clearTimeout(timer);
  }
}
