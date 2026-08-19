/**
 * Tipos do carrinho.
 *
 * `CartOwner` é a identidade resolvida do request: usuário logado (carrinho por
 * `userId`) OU convidado (carrinho pelo cookie assinado, que pode ainda não
 * existir). A camada de serviço nunca lê cookies nem sessão — recebe o dono
 * pronto; quem resolve isso é `cart/identity.ts` (no route handler).
 */
export type CartOwner =
  | { kind: "user"; userId: string }
  | { kind: "guest"; guestCartId: string | null };

/**
 * Linha do carrinho já projetada para o cliente. Preço e disponibilidade vêm
 * SEMPRE do banco no momento da leitura (nunca do cliente). Como no catálogo, o
 * estoque exato não vaza — só o booleano `inStock`.
 */
export interface CartItemView {
  variantId: string;
  productSlug: string;
  productName: string;
  variantName: string | null;
  sku: string;
  image: string | null;
  unitPriceCents: number;
  compareAtPriceCents: number | null;
  quantity: number;
  lineTotalCents: number;
  /** Linha atendível agora: variante ativa/no catálogo e saldo >= a quantidade. */
  inStock: boolean;
}

/** Cupom aplicado ao carrinho, já revalidado do banco no momento da leitura. */
export interface CartCouponView {
  code: string;
  discountCents: number;
}

export interface CartView {
  items: CartItemView[];
  subtotalCents: number;
  /** Cupom válido aplicado (revalidado do banco), ou `null`. */
  coupon: CartCouponView | null;
  /** Desconto do cupom em centavos (0 se não há cupom válido). */
  discountCents: number;
  /** Subtotal − desconto (ainda SEM frete — o frete é cotado à parte). */
  totalCents: number;
  itemCount: number;
}

/** Resultado de uma mutação: a view atualizada + o id do carrinho tocado. */
export interface CartMutationResult {
  view: CartView;
  cartId: string;
}
