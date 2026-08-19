/**
 * Constantes do carrinho sem dependências — espelha `auth/constants.ts`.
 *
 * Em produção o cookie do carrinho usa o prefixo `__Host-`: o browser só o aceita
 * se for Secure, Path=/ e SEM Domain, o que impede um subdomínio de gravar/sombrear
 * o cookie do domínio apex. Em dev (HTTP) o prefixo é omitido (exige Secure). Lemos
 * `process.env.NODE_ENV` direto (única exceção à regra do `@/env`) para manter este
 * módulo sem imports.
 */
export const CART_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-sereno_cart" : "sereno_cart";

/** Validade do cookie de carrinho de convidado (30 dias, renovado a cada escrita). */
export const CART_COOKIE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Teto de quantidade por item (linha do carrinho). Guarda anti-abuso independente
 * do estoque: mesmo com muito estoque, ninguém compra 100 óculos. O estoque real
 * é o outro limite (o menor dos dois vale).
 */
export const MAX_ITEM_QUANTITY = 99;
