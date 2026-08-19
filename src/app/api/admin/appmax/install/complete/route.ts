import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { requireAdminActor } from "@/server/admin/route-helpers";
import { noStore } from "@/server/http/responses";
import { logger } from "@/server/observability/logger";
import {
  InstallHashUnavailableError,
  completeAppmaxInstallationFromStore,
} from "@/server/payments/appmax/install.service";
import { checkOrigin } from "@/server/security/origin";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/appmax/install/complete — resgate da instalação Appmax
 * (a integração Appmax): quando o titular autoriza mas o browser dele não
 * volta na `url_callback`, esta rota refaz o `/app/client/generate` com o hash
 * que o passo 1 guardou cifrado. Sem corpo — o hash mora no banco e não
 * trafega. Resposta nunca devolve credencial, só o desfecho.
 */
export async function POST(req: NextRequest) {
  const guard = await requireAdminActor(req);
  if (!guard.ok) return guard.response;

  const originError = checkOrigin(req);
  if (originError) return originError;

  try {
    await completeAppmaxInstallationFromStore(guard.actor);
    return noStore(ok({ installed: true }));
  } catch (err) {
    if (err instanceof InstallHashUnavailableError) {
      logger.warn(
        { provider: "appmax" },
        "appmax: resgate da instalação sem hash utilizável",
      );
      return fail("appmax_install_hash_unavailable", err.message, 409);
    }
    // Hash já consumido, health check reprovado ou API fora — detalhe no log.
    logger.error({ err }, "appmax: falha ao concluir instalação pelo hash guardado");
    return fail(
      "appmax_install_error",
      "Não foi possível concluir a instalação Appmax. Veja os logs.",
      502,
    );
  }
}
