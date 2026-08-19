import type { NextRequest, NextResponse } from "next/server";
import { isProd } from "@/env";
import { SESSION_COOKIE } from "./constants";

/**
 * Leitura/escrita do cookie de sessão no nível do route handler.
 *
 * Usamos os cookies do `NextRequest`/`NextResponse` (e não `cookies()` de
 * `next/headers`) porque assim os handlers são funções puras testáveis: nos
 * testes construímos um `NextRequest` e inspecionamos `response.cookies`, sem
 * precisar do contexto de request do Next. Server Components (layout do admin)
 * usam `cookies()` — ver current-user.ts.
 */
export { SESSION_COOKIE };

const BASE_COOKIE = {
  httpOnly: true, // invisível ao JS do cliente (anti-XSS)
  secure: isProd, // só sob HTTPS em produção (em dev/http o browser dropa secure)
  sameSite: "lax", // envia em navegação top-level; barra POST cross-site (anti-CSRF)
  path: "/",
} as const;

/**
 * Opções do cookie de sessão para o `cookies()` de `next/headers` (Server Actions
 * — ex.: login do admin no browser). Mantém os MESMOS atributos do handler para o
 * browser casar o cookie ao apagar/renovar.
 */
export function sessionCookieOptions(expiresAt: Date) {
  return { ...BASE_COOKIE, expires: expiresAt };
}

export function readSessionToken(req: NextRequest): string | undefined {
  return req.cookies.get(SESSION_COOKIE)?.value;
}

export function writeSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date,
): void {
  res.cookies.set(SESSION_COOKIE, token, { ...BASE_COOKIE, expires: expiresAt });
}

export function clearSessionCookie(res: NextResponse): void {
  // maxAge 0 expira imediatamente; mesmos atributos p/ o browser casar e apagar.
  res.cookies.set(SESSION_COOKIE, "", { ...BASE_COOKIE, maxAge: 0 });
}
