/**
 * Rate limiting por janela fixa, em memória.
 *
 * A interface `RateLimiter` é `async` de propósito: hoje a implementação é um
 * `Map` em processo (ok para nó único em dev/VPS), mas o contrato já permite
 * trocar por Redis na Fase 8 sem mexer nos chamadores. Janela fixa tem o
 * clássico efeito de rajada na virada da janela — aceitável para throttle de
 * auth; o Redis trará janela deslizante.
 *
 * Eviction: as chaves são influenciadas pelo cliente (IP/e-mail), então sem
 * limpeza o `Map` cresceria sem limite (DoS de memória). Fazemos uma varredura
 * oportunista de buckets expirados quando o mapa passa de `maxBuckets`.
 */
export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
  reset(key?: string): void;
  /** Nº de buckets vivos no mapa (observabilidade/testes). */
  size(): number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

// Todos os limiters criados, para os testes poderem zerar o estado global.
const registry: RateLimiter[] = [];

export function createRateLimiter(opts: {
  name: string;
  limit: number;
  windowMs: number;
  /** Acima disto, varre e remove buckets expirados. Default 10k. */
  maxBuckets?: number;
}): RateLimiter {
  const buckets = new Map<string, Bucket>();
  const maxBuckets = opts.maxBuckets ?? 10_000;

  function sweepExpired(now: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  const limiter: RateLimiter = {
    async check(key) {
      const now = Date.now();
      let bucket = buckets.get(key);

      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + opts.windowMs };
        buckets.set(key, bucket);
      }

      bucket.count += 1;

      // Limpa buckets mortos quando o mapa incha (evita crescimento ilimitado).
      if (buckets.size > maxBuckets) sweepExpired(now);

      return {
        ok: bucket.count <= opts.limit,
        limit: opts.limit,
        remaining: Math.max(0, opts.limit - bucket.count),
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    },
    reset(key) {
      if (key === undefined) buckets.clear();
      else buckets.delete(key);
    },
    size() {
      return buckets.size;
    },
  };

  registry.push(limiter);
  return limiter;
}

/** Zera todos os limiters. Uso exclusivo de testes (estado global em memória). */
export function resetAllRateLimiters(): void {
  for (const limiter of registry) limiter.reset();
}

// ── Tiers de auth ─────────────────────────────────────────────────────────────
// Login tem DOIS limites checados em conjunto:
//  - fino, por (IP + e-mail): trava brute force VERTICAL (muitas senhas p/ 1 conta).
//  - grosso, por IP: trava password spraying HORIZONTAL (1 senha em N contas) —
//    sem ele, variar o e-mail daria um balde novo a cada tentativa.
export const loginRateLimiter = createRateLimiter({
  name: "login",
  limit: 5,
  windowMs: 15 * 60 * 1000,
});

export const loginIpRateLimiter = createRateLimiter({
  name: "login-ip",
  limit: 30,
  windowMs: 15 * 60 * 1000,
});

// Cadastro: 5 / hora por IP.
export const registerRateLimiter = createRateLimiter({
  name: "register",
  limit: 5,
  windowMs: 60 * 60 * 1000,
});

// Carrinho: teto por IP para conter criação abusiva de carrinhos de convidado
// (cada add sem cookie cria uma linha Cart) e spam de mutações. Generoso para o
// uso normal (navegar + montar o carrinho). A coleta de carrinhos órfãos/antigos
// fica para o sweep da Fase 8.
export const cartRateLimiter = createRateLimiter({
  name: "cart",
  limit: 100,
  windowMs: 60 * 1000,
});

// Checkout: mais apertado que o carrinho — cada tentativa cria um pedido e chama o
// provedor de pagamento. Chaveado por identidade (sessão/cookie de carrinho), como
// o carrinho, para não colapsar todos no balde "direct" sem proxy confiável.
export const checkoutRateLimiter = createRateLimiter({
  name: "checkout",
  limit: 20,
  windowMs: 60 * 1000,
});

// Cotação de frete: leitura barata, mas bate no provider (um carrier real cobra
// por chamada). Teto por identidade (sessão/cookie de carrinho), como o carrinho.
export const shippingQuoteRateLimiter = createRateLimiter({
  name: "shipping-quote",
  limit: 60,
  windowMs: 60 * 1000,
});

// Opções de parcelamento: cada total DIFERENTE fura o cache de 10 min do
// adapter e vira chamada real ao gateway (quota Appmax: 100k req/mês). O uso
// legítimo refaz a consulta só quando frete/cupom mudam — 10/min é folgado
// para UX e corta abuso de quota. Chaveado por identidade, como o carrinho.
export const installmentsRateLimiter = createRateLimiter({
  name: "installments",
  limit: 10,
  windowMs: 60 * 1000,
});

// Webhook de pagamento: por IP. Não protege contra forja (o segredo/assinatura
// faz isso) — corta flood barato num endpoint sem sessão. Generoso o bastante
// para os retries legítimos do gateway.
export const webhookRateLimiter = createRateLimiter({
  name: "webhook",
  limit: 120,
  windowMs: 60 * 1000,
});

// Consulta de CEP (autopreenchimento do checkout): leitura pública que faz um
// proxy ao ViaCEP. Teto por IP para não virarmos um proxy aberto de abuso.
// Generoso para o uso normal (uma consulta por CEP digitado).
export const cepLookupRateLimiter = createRateLimiter({
  name: "cep-lookup",
  limit: 60,
  windowMs: 60 * 1000,
});

// Consulta de pedido: teto para encarecer a enumeração (número sequencial + e-mail
// da vítima), que vazaria PII de entrega. Chaveado por identidade (sessão do dono),
// senão por IP — logado fica por usuário; convidado cai no balde por IP (real só
// atrás de proxy confiável, Fase 8). Generoso para acompanhar o próprio pedido.
export const orderLookupRateLimiter = createRateLimiter({
  name: "order-lookup",
  limit: 60,
  windowMs: 60 * 1000,
});
