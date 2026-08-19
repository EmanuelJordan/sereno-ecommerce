import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { getUserFromRequest } from "@/server/auth/guards";
import { cartRateLimitKey } from "@/server/cart/identity";
import { noStore, rateLimited } from "@/server/http/responses";
import { orderLookupRateLimiter } from "@/server/security/rate-limit";
import { ServiceError } from "@/server/services/errors";
import { getOrderForView } from "@/server/services/order.service";

/**
 * GET /api/orders/[orderNumber]?email= — consulta um pedido.
 *
 * Autorização anti-IDOR no serviço: o dono logado (por sessão) OU quem informa o
 * e-mail correto do pedido (convidado). Quem não é o titular recebe 404 (não
 * confirma a existência). `force-dynamic`: depende de cookie e query.
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderNumber: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  const limit = await orderLookupRateLimiter.check(cartRateLimitKey(req));
  if (!limit.ok) return rateLimited(limit);

  const { orderNumber } = await ctx.params;
  const email = new URL(req.url).searchParams.get("email");
  const session = await getUserFromRequest(req);

  try {
    const view = await getOrderForView({
      orderNumber,
      userId: session?.user.id ?? null,
      email,
    });
    return noStore(ok(view));
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.code, err.message, err.status);
    throw err;
  }
}
