import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { requireAdminActor } from "@/server/admin/route-helpers";
import { noStore } from "@/server/http/responses";
import { logger } from "@/server/observability/logger";
import { beginAppmaxInstallation } from "@/server/payments/appmax/install.service";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/appmax/install — inicia a instalação do app Appmax
 * (a integração Appmax): gera o hash em `/app/authorize` e devolve a
 * `redirectUrl` que o TITULAR da conta Appmax deve abrir para autorizar.
 * Só admin dispara; a conclusão acontece nas rotas públicas de
 * validate/callback (autenticadas por segredo de path + external_key).
 */
export async function POST(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  try {
    const result = await beginAppmaxInstallation(guard.actor);
    return noStore(ok(result));
  } catch (err) {
    // Config ausente ou falha na API da Appmax — mensagem genérica para fora,
    // detalhe no log (a mensagem interna pode citar nomes de env vars).
    logger.error({ err }, "appmax: falha ao iniciar instalação");
    return fail(
      "appmax_install_error",
      "Não foi possível iniciar a instalação Appmax. Veja os logs.",
      502,
    );
  }
}
