/**
 * Abstração de frete (Fase 7). Como em `payments/`, uma interface provider-agnóstica
 * isola o carrier real (Correios/transportadora) do resto da aplicação. Hoje só há o
 * `mock` (cotação determinística por CEP); plugar um carrier real depois = escrever 1
 * adapter + registrar no registry, sem tocar em checkout/carrinho.
 *
 * Regra do PLANO: dinheiro SEMPRE em centavos; o preço do frete é SEMPRE calculado no
 * servidor (o cliente nunca envia valor de frete — só escolhe o método cotado).
 */
export interface ShippingQuoteInput {
  /** CEP de destino, só dígitos (8). */
  cep: string;
  /** Subtotal do pedido em centavos — usado por regras (ex.: frete grátis acima de X). */
  subtotalCents: number;
}

export interface ShippingOption {
  /** Id estável do método (ex.: "pac", "sedex") — é o que o cliente devolve no checkout. */
  method: string;
  /** Rótulo de exibição (ex.: "PAC", "SEDEX"). */
  label: string;
  /** Transportadora (ex.: "Correios"). */
  carrier: string;
  /** Preço em centavos (0 = frete grátis). */
  priceCents: number;
  /** Prazo estimado (dias úteis) — faixa min..max. */
  estimatedDaysMin: number;
  estimatedDaysMax: number;
}

export interface ShippingProvider {
  readonly name: string;
  /** Cota os métodos disponíveis para um destino. Lista vazia ⇒ destino não atendido. */
  quote(input: ShippingQuoteInput): Promise<ShippingOption[]>;
}
