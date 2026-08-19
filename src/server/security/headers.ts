/**
 * Cabeçalhos de segurança do app.
 *
 * `SECURITY_HEADERS` são estáticos (sem nonce) e aplicados a TODAS as respostas
 * pelo `next.config.ts` — inclusive rotas de API e assets. A CSP, que precisa de
 * um nonce por request, é montada em `src/proxy.ts` só para as rotas de HTML
 * (`buildContentSecurityPolicy`). Manter a lista aqui, num módulo, deixa os dois
 * pontos (config + proxy) em sincronia e permite testar como função pura.
 */

/** Cabeçalhos estáticos de segurança (aplicados a todas as respostas). */
export const SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  // Impede o browser de "adivinhar" o content-type (anti MIME-sniffing).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Anti-clickjacking legado (a CSP `frame-ancestors` é a versão moderna).
  { key: "X-Frame-Options", value: "DENY" },
  // Não vaza a URL completa (com querystring — pode ter e-mail/nº de pedido)
  // para origens externas.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Desliga APIs sensíveis do browser que a aplicação não usa.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  // Força HTTPS por 2 anos (só tem efeito sob TLS — na VPS). Declarado já.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

/**
 * Monta o valor do cabeçalho `Content-Security-Policy` com um nonce por request.
 *
 * `script-src` é ESTRITO: só scripts com o nonce do request (o Next injeta o
 * nonce nos seus próprios scripts ao renderizar dinamicamente) + `strict-dynamic`
 * (deixa esses scripts carregarem os chunks do framework, ignorando allowlists
 * de host, que são a parte fraca da CSP). Sem `unsafe-inline` em script → um XSS
 * refletido não consegue injetar `<script>` executável.
 *
 * `style-src` mantém `unsafe-inline`: o Next/React emitem estilos inline
 * (atributos `style=`) que um nonce não cobre; CSS injetado é risco baixo perto
 * de script. Em dev, `unsafe-eval` é exigido pelo React (stacks de erro).
 */
// Dois papéis externos distintos do Appmax (a integração Appmax):
//  - CDN ESTÁTICA (`appmax.min.js`) — entraria em script-src se o SDK for
//    carregado um dia (hoje adiado; a entrada é fallback inofensivo).
//  - Gateway de TOKENIZAÇÃO — o browser faz o POST do PAN direto nele; a
//    ORIGEM entra em connect-src (origem, nunca URL com path: CSP só faz
//    prefix-match de path com barra final — origem é mais simples e correto).
const APPMAX_SCRIPTS_CDN = "https://scripts.appmax.com.br";
const DEFAULT_TOKENIZE_ORIGIN = APPMAX_SCRIPTS_CDN;

/** Extrai a origem de uma URL válida; fallback conservador se não parsear. */
function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return DEFAULT_TOKENIZE_ORIGIN;
  }
}

export function buildContentSecurityPolicy(
  nonce: string,
  opts: { isDev: boolean; appmaxTokenizeUrl?: string },
): string {
  const tokenizeOrigin = originOf(
    opts.appmaxTokenizeUrl ?? DEFAULT_TOKENIZE_ORIGIN,
  );
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    // Com `strict-dynamic`, navegadores modernos ignoram allowlist de host —
    // o <script> do Appmax carregaria pelo NONCE. O host fica como fallback
    // para navegadores sem suporte a strict-dynamic.
    APPMAX_SCRIPTS_CDN,
    opts.isDev ? "'unsafe-eval'" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    // Tokenização de cartão: fetch direto do browser para o gateway Appmax
    // (POST /v1/payments/tokenize com header external-id — o PAN vai só p/ lá).
    `connect-src 'self' ${tokenizeOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}
