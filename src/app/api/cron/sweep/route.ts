import type { NextRequest } from "next/server";
import { env } from "@/env";
import { fail, ok } from "@/lib/api-response";
import { runSweep } from "@/server/maintenance/sweep.service";
import { constantTimeEqual } from "@/server/security/crypto";

/**
 * POST /api/cron/sweep — gatilho de manutenção (cancela pedidos pendentes
 * vencidos + limpa carrinhos de convidado abandonados).
 *
 * Autenticação por segredo Bearer (`CRON_SECRET`), comparado em tempo constante —
 * NÃO usa sessão/cookie (o chamador é o cron da VPS, não um browser, então não há
 * risco de CSRF e não fazemos origin-check). Sem `CRON_SECRET` configurado a rota
 * responde 503 (desabilitada por padrão — nunca fica aberta por omissão).
 *
 * Cron na VPS:
 *   curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" $APP_URL/api/cron/sweep
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const secret = env.CRON_SECRET;
  if (!secret) {
    return fail("not_configured", "Manutenção não configurada.", 503);
  }

  const header = req.headers.get("authorization");
  if (!header || !constantTimeEqual(header, `Bearer ${secret}`)) {
    return fail("unauthorized", "Não autorizado.", 401);
  }

  const result = await runSweep();
  return ok(result);
}
