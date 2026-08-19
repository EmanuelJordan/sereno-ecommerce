import { cookies } from "next/headers";
import { getCurrentUser } from "@/server/auth/current-user";
import { CART_COOKIE } from "./constants";
import { unsignCartCookieValue } from "./cookies";
import type { CartOwner } from "./types";

/**
 * Resolve o dono do carrinho em Server Components (páginas /carrinho e
 * /checkout), onde não há objeto request — espelho read-only do
 * `resolveCartOwner` de identity.ts, usando `cookies()` de next/headers.
 *
 * LEITURA PURA: nunca cria carrinho nem grava/renova cookie — a escrita do
 * cookie assinado continua exclusiva das rotas API (cart/cookies.ts). A mesma
 * regra de precedência vale aqui: sessão válida ⇒ carrinho da conta; o cookie
 * de convidado é ignorado quando logado.
 */
export async function resolveCartOwnerFromCookies(): Promise<CartOwner> {
  const user = await getCurrentUser();
  if (user) return { kind: "user", userId: user.id };

  const raw = (await cookies()).get(CART_COOKIE)?.value;
  return { kind: "guest", guestCartId: raw ? unsignCartCookieValue(raw) : null };
}
