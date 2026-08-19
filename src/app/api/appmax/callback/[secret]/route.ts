import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { env } from "@/env";
import { getClientIp } from "@/server/http/request";
import { rateLimited } from "@/server/http/responses";
import { getAppmaxInstallSecret } from "@/server/payments/appmax/config";
import { completeAppmaxInstallation } from "@/server/payments/appmax/install.service";
import { logger } from "@/server/observability/logger";
import { constantTimeEqual } from "@/server/security/crypto";
import { webhookRateLimiter } from "@/server/security/rate-limit";

/**
 * GET /api/appmax/callback/[secret] — `url_callback` da instalação Appmax
 * (a integração Appmax). O TITULAR autoriza no painel da Appmax e o navegador
 * dele é redirecionado para cá com `?token=<hash de uso único>`; trocamos o
 * token pelas credenciais do merchant e persistimos.
 *
 * Sem sessão nossa (o navegador é o do titular, não necessariamente logado
 * aqui) — a autenticação é o segredo do path + o token de uso único (TTL 1 h,
 * consumido mesmo em falha). Resposta: redirect para /admin com o resultado.
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ secret: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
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
    // Espelha a telemetria da rota de validação (2026-08-06): recusa silenciosa
    // deixou o diagnóstico da instalação às cegas.
    logger.warn(
      { provider: "appmax", ip: getClientIp(req) },
      "appmax: callback recusado — segredo do path não confere",
    );
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // `req.url` só pelo query string — o host aqui é o interno do container.
  const token = new URL(req.url).searchParams.get("token");
  if (!token) {
    logger.warn(
      { provider: "appmax" },
      "appmax: callback sem token na query",
    );
    return NextResponse.json({ error: "missing_token" }, { status: 400 });
  }

  // Destino do redirect vem de APP_URL, nunca de `req.nextUrl`: atrás do proxy
  // o handler enxerga o endereço interno do container e mandava o titular para
  // `https://0.0.0.0:3000/admin` (visto na instalação de 2026-08-06 — o fluxo
  // deu certo até aqui e terminou numa página de erro do navegador).
  const admin = (resultado: string) =>
    NextResponse.redirect(new URL(`/admin?appmax=${resultado}`, env.APP_URL));

  try {
    await completeAppmaxInstallation(token);
    return admin("instalado");
  } catch (err) {
    // Token consumido/expirado ou health check falhou: o hash é de USO ÚNICO —
    // é preciso reiniciar a instalação do zero (novo /app/authorize).
    logger.error({ err }, "appmax: falha ao concluir instalação no callback");
    return admin("erro");
  }
}
