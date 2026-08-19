import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { env, isDev } from "@/env";
import { SESSION_COOKIE } from "@/server/auth/constants";
import {
  buildContentSecurityPolicy,
  SECURITY_HEADERS,
} from "@/server/security/headers";

/**
 * Proxy — no Next 16 este é o antigo "middleware" (renomeado; função exportada
 * como `proxy`, runtime Node). Faz DUAS coisas nas rotas de HTML:
 *
 * 1. **Content-Security-Policy com nonce por request.** Gera um nonce, monta a
 *    CSP (script-src estrito: nonce + strict-dynamic, sem unsafe-inline) e a
 *    coloca tanto no request (para o Next injetar o nonce nos seus scripts ao
 *    renderizar) quanto na response. Exige render dinâmico das páginas — as
 *    páginas estáticas ganharam `export const dynamic = "force-dynamic"`. Os
 *    demais cabeçalhos de segurança (nosniff, HSTS, frame-options…) são estáticos
 *    e vêm do `next.config.ts`, cobrindo também a API.
 *
 * 2. **Portão OTIMISTA de UX para /admin.** Se não há sequer cookie de sessão,
 *    redireciona ao login. NÃO é a checagem de segurança — a verificação real
 *    (sessão válida + papel ADMIN) fica em requireAdmin() no layout do admin e em
 *    cada route handler. O token é opaco: aqui só dá para checar presença, e o
 *    proxy roda em toda navegação (tocar o banco aqui seria custoso).
 */
export function proxy(req: NextRequest): NextResponse {
  const pathname = req.nextUrl.pathname;

  // Portão de /admin: sem cookie de sessão → login (com retorno). Redireciona
  // antes de montar a CSP (a resposta é um 3xx sem corpo HTML). Respostas
  // curto-circuitadas aqui não passam pelo headers() do next.config, então
  // aplicamos os cabeçalhos estáticos de segurança à mão (uniformidade).
  if (pathname.startsWith("/admin") && !req.cookies.has(SESSION_COOKIE)) {
    const loginUrl = new URL("/login", req.nextUrl);
    loginUrl.searchParams.set("redirect", pathname);
    const redirect = NextResponse.redirect(loginUrl);
    for (const { key, value } of SECURITY_HEADERS) {
      redirect.headers.set(key, value);
    }
    return redirect;
  }

  const nonce = randomBytes(16).toString("base64");
  const csp = buildContentSecurityPolicy(nonce, {
    isDev,
    appmaxTokenizeUrl: env.APPMAX_TOKENIZE_URL,
  });

  // O nonce vai no request para o SSR do Next o aplicar nos próprios scripts;
  // `x-nonce` fica disponível para Server Components que precisem lê-lo.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  // Roda em todas as rotas de HTML; pula API (envelope JSON, sem CSP de página),
  // assets estáticos, otimização de imagem, favicon e prefetches do next/link.
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
