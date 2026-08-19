import type { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";
import { resolveCartOwner } from "@/server/cart/identity";
import { getCart } from "@/server/cart/service";
import { noStore } from "@/server/http/responses";

// Depende do cookie/sessão do request — nunca prerenderizar/cachear.
export const dynamic = "force-dynamic";

/**
 * GET /api/cart — carrinho atual do dono (usuário logado por `userId`, ou
 * convidado pelo cookie). Leitura pura: nunca cria carrinho nem grava cookie.
 * Convidado sem carrinho ⇒ carrinho vazio.
 */
export async function GET(req: NextRequest) {
  const owner = await resolveCartOwner(req);
  const view = await getCart(owner);
  return noStore(ok(view));
}
