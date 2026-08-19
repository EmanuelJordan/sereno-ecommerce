import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readCappedRawBody } from "@/server/http/body";
import { getClientIp } from "@/server/http/request";
import { rateLimited } from "@/server/http/responses";
import {
  getAppmaxInstallSecret,
} from "@/server/payments/appmax/config";
import {
  handleAppmaxHealthCheck,
  InstallValidationError,
} from "@/server/payments/appmax/install.service";
import { logger } from "@/server/observability/logger";
import { constantTimeEqual } from "@/server/security/crypto";
import { webhookRateLimiter } from "@/server/security/rate-limit";

/**
 * POST /api/appmax/validate/[secret] — URL DE VALIDAÇÃO da instalação Appmax
 * (health check server-to-server durante `POST /app/client/generate`;
 * a integração Appmax). Precisa responder em < 5 s com HTTP 200 e o corpo CRU
 * `{"external_id":"<uuid>"}` — sem o envelope `{ok,data}` do resto da API.
 *
 * Sem sessão e sem origin-check (o chamador é a Appmax): a defesa é o segredo
 * do path (comparado em tempo constante; sem APPMAX_INSTALL_SECRET a rota
 * responde 503, nunca aberta por omissão).
 *
 * ⚠ Duas chamadas MUITO diferentes batem aqui — a distinção custou a
 * instalação de produção de 2026-08-06:
 *
 *  - **Sonda de validação**: a Appmax testa a URL por conta própria (o painel
 *    diz: "a resposta deve retornar external_id em formato UUID e com valor
 *    dinâmico a cada instalação"), sem `external_key` nenhuma. Recusar essa
 *    sonda marca a URL como reprovada no aplicativo, e a partir daí o
 *    `/app/client/generate` falha SEM sequer nos chamar — foi exatamente o que
 *    aconteceu: erro "re-check your validation URL" e zero requisições nos
 *    nossos logs. Por isso qualquer requisição com o segredo certo recebe 200
 *    e um UUID NOVO, mesmo sem payload válido.
 *  - **Health check real**: traz `{app_id, client_id, client_secret,
 *    external_key}`. Só aqui há gravação, e só se a `external_key` (gerada por
 *    NÓS no `/app/authorize`) e o `app_id` conferirem.
 *
 * O UUID devolvido à sonda é descartável: não é persistido e não vale nada
 * sozinho. O portão de verdade — aceitar credenciais de merchant — continua
 * exigindo a chave que só nós e a Appmax conhecemos.
 *
 * Toda chegada e todo motivo de recusa são logados (sem valores).
 *
 * ⚠ O payload do health check contém o `client_secret` do merchant — NUNCA
 * logar o corpo.
 */
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;

type RouteContext = { params: Promise<{ secret: string }> };

/** Resposta EXATA que a Appmax espera: 200 + `{"external_id": "<uuid>"}`. */
function externalIdResponse(externalId: string) {
  return NextResponse.json(
    { external_id: externalId },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Portaria comum a GET e POST: rate limit e segredo do path. Devolve a resposta
 * de recusa, ou `null` quando o caminho está liberado.
 */
async function guard(
  req: NextRequest,
  ctx: RouteContext,
): Promise<NextResponse | null> {
  const limit = await webhookRateLimiter.check(
    `appmax-install:${getClientIp(req)}`,
  );
  if (!limit.ok) return rateLimited(limit);

  const configured = getAppmaxInstallSecret();
  if (!configured) {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  const { secret } = await ctx.params;
  if (!constantTimeEqual(secret, configured)) {
    logger.warn(
      { provider: "appmax", ip: getClientIp(req) },
      "appmax: health check recusado — segredo do path não confere",
    );
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

/**
 * GET — a sonda da Appmax pode chegar por aqui (o painel não documenta o
 * método). Responder 405 seria reprovação automática da URL; devolvemos um
 * UUID descartável, sem tocar em nada.
 */
export async function GET(req: NextRequest, ctx: RouteContext) {
  const denied = await guard(req, ctx);
  if (denied) return denied;

  logger.info(
    { provider: "appmax", metodo: "GET" },
    "appmax: sonda de validação respondida",
  );
  return externalIdResponse(randomUUID());
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  const denied = await guard(req, ctx);
  if (denied) return denied;

  logger.info(
    { provider: "appmax", ip: getClientIp(req) },
    "appmax: health check recebido",
  );

  const rawBody = await readCappedRawBody(req, MAX_BODY_BYTES);
  if (rawBody === null) {
    // Nem sonda nem health check mandam 16 KB — aqui é abuso, não validação.
    logger.warn(
      { provider: "appmax" },
      "appmax: health check recusado — corpo acima do teto",
    );
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    logger.info(
      { provider: "appmax", motivo: "corpo não é JSON" },
      "appmax: sonda de validação respondida",
    );
    return externalIdResponse(randomUUID());
  }

  try {
    const result = await handleAppmaxHealthCheck(payload);
    return externalIdResponse(result.external_id);
  } catch (err) {
    if (err instanceof InstallValidationError) {
      // Sonda (ou handshake fora de contexto): 200 com UUID descartável e
      // NADA gravado. O motivo fica no log — se um health check real cair
      // aqui, a instalação vai parecer concluída para a Appmax e não para
      // nós, e este warn é o que denuncia.
      logger.warn(
        { provider: "appmax", motivo: err.message },
        "appmax: validação sem handshake — UUID descartável devolvido",
      );
      return externalIdResponse(randomUUID());
    }
    throw err;
  }
}
