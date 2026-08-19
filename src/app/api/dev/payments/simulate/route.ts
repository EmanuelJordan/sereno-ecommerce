import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isDev } from "@/env";
import { fail, ok } from "@/lib/api-response";
import { db } from "@/server/db";
import { parseBody } from "@/server/http/validate";
import { signMockPayload } from "@/server/payments/mock/signature";
import { processWebhook } from "@/server/payments/webhook-handler";
import { checkOrigin } from "@/server/security/origin";

/**
 * POST /api/dev/payments/simulate — dispara, em DEV, um webhook do provedor mock
 * como se o gateway tivesse confirmado/recusado a cobrança de pix/boleto.
 *
 * Ponto-chave: o payload é ASSINADO de verdade (mesmo segredo do mock), então
 * passa pelo MESMO caminho verificado de um webhook real. Fora de development a
 * rota responde 404 (não existe em produção). `force-dynamic`.
 */
export const dynamic = "force-dynamic";

const simulateSchema = z
  .object({
    orderNumber: z.string().trim().min(1).max(40),
    outcome: z.enum(["paid", "failed", "expired"]).default("paid"),
  })
  .strict();

const EVENT_TYPE = {
  paid: "charge.paid",
  failed: "charge.failed",
  expired: "charge.expired",
} as const;

export async function POST(req: NextRequest) {
  if (!isDev) return fail("not_found", "Rota indisponível.", 404);

  const originError = checkOrigin(req);
  if (originError) return originError;

  const parsed = await parseBody(req, simulateSchema);
  if (!parsed.ok) return parsed.response;

  // Localiza a cobrança do pedido no provedor mock → externalId.
  const order = await db.order.findUnique({
    where: { orderNumber: parsed.data.orderNumber },
    select: {
      payments: {
        where: { provider: "mock" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { externalId: true },
      },
    },
  });
  const externalId = order?.payments[0]?.externalId;
  if (!externalId) {
    return fail("charge_not_found", "Cobrança mock não encontrada para o pedido.", 404);
  }

  const payload = JSON.stringify({
    id: `evt_${randomBytes(10).toString("hex")}`,
    type: EVENT_TYPE[parsed.data.outcome],
    data: { chargeId: externalId },
  });
  const signature = signMockPayload(payload);

  // Fases A+B na mesma chamada (dev quer o efeito completo na resposta).
  const result = await processWebhook("mock", payload, {
    headers: new Headers({ "x-webhook-signature": signature }),
    pathSecret: null,
  });
  return ok({ outcome: result.outcome });
}
