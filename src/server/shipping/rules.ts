/**
 * Regras de negócio de frete independentes do provedor. Fonte única para que a
 * tabela (mock) e o carrier real (Melhor Envio) apliquem exatamente a mesma
 * política — o número nunca diverge entre um provider e outro, nem da copy do
 * site (a oferta é anunciada na PDP e no carrinho).
 */

/**
 * Frete ECONÔMICO grátis acima deste subtotal (regra da Fase 5). Anunciada em
 * `produtos/[slug]` e no carrinho — mudar aqui muda a oferta em toda a loja.
 * A copy client-side (`cart-drawer.tsx`) espelha este valor de propósito.
 */
export const FREE_ECONOMY_OVER_CENTS = 30_000; // R$ 300,00

/** O frete econômico sai grátis para este subtotal? (o expresso sempre cobra) */
export function economyIsFree(subtotalCents: number): boolean {
  return subtotalCents >= FREE_ECONOMY_OVER_CENTS;
}
