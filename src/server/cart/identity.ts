import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { getUserFromRequest } from "@/server/auth/guards";
import { getClientIp } from "@/server/http/request";
import { CART_COOKIE } from "./constants";
import { readGuestCartId } from "./cookies";
import type { CartOwner } from "./types";

/**
 * Resolve o dono do carrinho a partir do request.
 *
 * Usuário logado (sessão válida no banco) ⇒ carrinho por `userId` — o cookie de
 * convidado é IGNORADO (o carrinho da conta é a fonte de verdade, e segue o
 * usuário entre dispositivos). Sem sessão ⇒ convidado, identificado pelo cookie
 * assinado (que pode ainda não apontar para nenhum carrinho).
 */
export async function resolveCartOwner(req: NextRequest): Promise<CartOwner> {
  const session = await getUserFromRequest(req);
  if (session) return { kind: "user", userId: session.user.id };
  return { kind: "guest", guestCartId: readGuestCartId(req) };
}

/** Hash curto e estável de um valor de cookie, para não guardar tokens crus. */
function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("base64url").slice(0, 22);
}

/**
 * Chave de rate limit das mutações de carrinho. Preferimos a identidade do
 * cliente (sessão ou cookie de carrinho, ambos hasheados) ao IP: sem
 * `TRUST_PROXY_HEADERS` o IP colapsa no balde único "direct", e um só cliente
 * derrubaria o throttle de todos. Só o cliente SEM cookie algum (1º add anônimo)
 * cai no balde por IP. Não faz lookup no banco — lê os cookies do request direto.
 */
export function cartRateLimitKey(req: NextRequest): string {
  const session = req.cookies.get(SESSION_COOKIE)?.value;
  if (session) return `s:${shortHash(session)}`;
  const cart = req.cookies.get(CART_COOKIE)?.value;
  if (cart) return `c:${shortHash(cart)}`;
  return `ip:${getClientIp(req)}`;
}
