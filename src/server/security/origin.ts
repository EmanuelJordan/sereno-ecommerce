import type { NextResponse } from "next/server";
import { env } from "@/env";
import { fail } from "@/lib/api-response";

/**
 * Verificação de origem (defesa contra CSRF) para mutações.
 *
 * O cookie de sessão é `SameSite=Lax`, o que já impede que um POST cross-site
 * carregue o cookie da vítima — a principal via de CSRF. Esta checagem é uma
 * segunda camada: quando o cabeçalho `Origin` está presente (todo browser o
 * envia em POST), ele PRECISA bater com APP_URL. Requisições sem `Origin`
 * (curl, server-to-server, testes) não são bloqueadas aqui.
 */
export function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // sem Origin → SameSite=Lax já cobre o caso browser
  try {
    return new URL(origin).origin === new URL(env.APP_URL).origin;
  } catch {
    return false; // Origin malformado
  }
}

/** Retorna uma resposta 403 se a origem não for permitida; senão `null`. */
export function checkOrigin(req: Request): NextResponse | null {
  if (isAllowedOrigin(req)) return null;
  return fail("bad_origin", "Origem da requisição não permitida.", 403);
}
