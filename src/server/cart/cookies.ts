import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { env, isProd } from "@/env";
import { CART_COOKIE, CART_COOKIE_TTL_MS } from "./constants";

/**
 * Cookie do carrinho de convidado — assinado (HMAC-SHA256) com `SESSION_SECRET`.
 *
 * O valor guardado é `<cartId>.<mac>`. A assinatura é defesa em profundidade: o
 * id já é um cuid não enumerável, mas sem a chave um cliente não forja nem chuta
 * o id de outro carrinho de convidado (nem injeta um id arbitrário que depois
 * seria "reivindicado" no login). A verificação do MAC é em tempo constante.
 *
 * Como no cookie de sessão, usamos os cookies do `NextRequest`/`NextResponse`
 * (não `cookies()` de next/headers) para manter os handlers testáveis como
 * funções puras. O carrinho do usuário LOGADO não usa este cookie — é achado
 * pelo `userId` (ver cart/service.ts).
 */
export { CART_COOKIE };

const BASE_COOKIE = {
  httpOnly: true, // invisível ao JS do cliente (anti-XSS)
  secure: isProd, // só sob HTTPS em produção
  sameSite: "lax", // barra envio em POST cross-site (anti-CSRF)
  path: "/",
} as const;

function sign(cartId: string): string {
  const mac = createHmac("sha256", env.SESSION_SECRET)
    .update(cartId)
    .digest("base64url");
  return `${cartId}.${mac}`;
}

/**
 * Verifica a assinatura e devolve o cartId, ou `null` se o valor foi
 * adulterado/forjado. Exportado para a leitura SSR do carrinho (cart/rsc.ts);
 * a ESCRITA do cookie continua exclusiva das rotas API.
 */
export function unsignCartCookieValue(signed: string): string | null {
  const dot = signed.lastIndexOf(".");
  if (dot <= 0) return null;

  const cartId = signed.slice(0, dot);
  const mac = signed.slice(dot + 1);
  const expected = createHmac("sha256", env.SESSION_SECRET)
    .update(cartId)
    .digest("base64url");

  const macBuf = Buffer.from(mac);
  const expectedBuf = Buffer.from(expected);
  // Comprimentos diferentes: timingSafeEqual lançaria — rejeita antes.
  if (macBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(macBuf, expectedBuf)) return null;
  return cartId;
}

/** Lê o id do carrinho de convidado do cookie assinado. `null` se ausente/inválido. */
export function readGuestCartId(req: NextRequest): string | null {
  const raw = req.cookies.get(CART_COOKIE)?.value;
  if (!raw) return null;
  return unsignCartCookieValue(raw);
}

/** Grava (ou renova) o cookie assinado do carrinho de convidado. */
export function writeCartCookie(res: NextResponse, cartId: string): void {
  res.cookies.set(CART_COOKIE, sign(cartId), {
    ...BASE_COOKIE,
    expires: new Date(Date.now() + CART_COOKIE_TTL_MS),
  });
}

/** Apaga o cookie de carrinho de convidado (ex.: após fundir no login). */
export function clearCartCookie(res: NextResponse): void {
  res.cookies.set(CART_COOKIE, "", { ...BASE_COOKIE, maxAge: 0 });
}
