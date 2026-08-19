import { env } from "@/env";

/**
 * Extração de metadados do request (IP e user-agent) para rate limiting,
 * registro de sessão e auditoria.
 *
 * `x-forwarded-for` é forjável pelo cliente em conexão direta — confiar nele
 * deixaria o rate limit por IP inútil (basta rotacionar o cabeçalho). Por isso
 * só lemos cabeçalhos de encaminhamento quando `TRUST_PROXY_HEADERS=true`, o que
 * deve ser ligado apenas atrás de um proxy reverso confiável (VPS). Sem
 * confiança, todos caem no bucket "direct" (throttle mais grosso, porém seguro).
 *
 * Escolha do hop (hardening): cada proxy confiável ANEXA à DIREITA da cadeia o
 * IP do peer que o chamou. Logo os últimos `TRUSTED_PROXY_COUNT` itens foram
 * escritos pela NOSSA borda; tudo à esquerda deles é fornecido pelo cliente e
 * NÃO é confiável. O IP real do cliente é o item na posição
 * `length - TRUSTED_PROXY_COUNT`. Um cliente que forja `XFF: 1.2.3.4` não engana:
 * o nginx anexa o peer real à direita, e é esse hop (não o forjado à esquerda)
 * que selecionamos. Se a cadeia vier mais curta que o esperado (header removido /
 * config errada), caímos no item mais à DIREITA — a borda que nós escrevemos —
 * nunca no valor forjável à esquerda (degrada para menos baldes, jamais
 * sub-throttle).
 */
/**
 * Escolhe o hop do cliente numa cadeia `X-Forwarded-For` dado o nº de proxies
 * confiáveis. PURA (sem env) — testável em unidade. Ver o racional acima.
 * Devolve `null` se a cadeia estiver vazia.
 */
export function selectForwardedHop(
  forwarded: string | null,
  trustedProxyCount: number,
): string | null {
  if (!forwarded) return null;
  const parts = forwarded
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const idx = parts.length - trustedProxyCount;
  // idx dentro da faixa → hop confiável escolhido; fora (cadeia mais curta que o
  // esperado) → borda mais à direita (segura), nunca o hop forjável à esquerda.
  return (idx >= 0 && idx < parts.length ? parts[idx] : parts.at(-1)) ?? null;
}

export function getClientIpFromHeaders(headers: Headers): string {
  if (!env.TRUST_PROXY_HEADERS) return "direct";

  const chosen = selectForwardedHop(
    headers.get("x-forwarded-for"),
    env.TRUSTED_PROXY_COUNT,
  );
  if (chosen) return chosen;

  const real = headers.get("x-real-ip");
  if (real) return real.trim();
  return "unknown";
}

export function getClientIp(req: Request): string {
  return getClientIpFromHeaders(req.headers);
}

export function getUserAgent(req: Request): string | null {
  return req.headers.get("user-agent");
}
