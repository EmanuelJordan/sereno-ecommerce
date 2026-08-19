/**
 * Resolve um alvo de redirecionamento pós-login para um caminho SEGURO da própria
 * origem (anti open-redirect). Valida por RESOLUÇÃO, não por prefixo de string:
 * `"/\\evil.com"` e `"//evil.com"` começam com "/" mas o browser os resolve para
 * outra origem — comparamos a origem resolvida contra a base.
 */
export function safeRedirect(target: string | null, baseUrl: string): string {
  const fallback = "/admin";
  if (!target) return fallback;
  try {
    const base = new URL(baseUrl);
    const resolved = new URL(target, base);
    if (resolved.origin === base.origin) {
      return resolved.pathname + resolved.search;
    }
  } catch {
    // alvo ou base malformados → default seguro
  }
  return fallback;
}
