import type { CartOwner } from "@/server/cart/types";
import { getCart } from "@/server/cart/service";
import { logger } from "@/server/observability/logger";
import { getPaymentProvider } from "@/server/payments/registry";
import type { InstallmentOption } from "@/server/payments/types";
import { resolveShippingOption } from "@/server/shipping/service";
import { CART_EMPTY } from "./order.errors";

/**
 * Opções de parcelamento para o seletor do checkout.
 *
 * Segurança: nenhum valor monetário vem do cliente — a base é SEMPRE
 * `carrinho do cookie (subtotal − desconto) + frete re-cotado no servidor`.
 * O cliente só informa CEP e método de frete (mesma regra do checkout).
 *
 * Fail-safe D6: qualquer falha do gateway na consulta vira `[1x]` na base —
 * 1x é sempre cobrável, então o seletor nunca quebra a compra por
 * instabilidade do provedor (e nunca vazamos o erro cru dele ao cliente).
 */
export async function listCheckoutInstallmentOptions(
  owner: CartOwner,
  input: { cep: string; shippingMethod: string },
): Promise<InstallmentOption[]> {
  const cart = await getCart(owner);
  if (cart.itemCount === 0) throw CART_EMPTY;

  const shipping = await resolveShippingOption({
    cep: input.cep,
    subtotalCents: cart.subtotalCents,
    method: input.shippingMethod,
  });

  // Base do parcelamento = total base do pedido (subtotal − desconto + frete).
  const baseTotalCents = cart.totalCents + shipping.priceCents;
  const oneShot: InstallmentOption = {
    installments: 1,
    totalCents: baseTotalCents,
    installmentCents: baseTotalCents,
    interestCents: 0,
  };

  const provider = getPaymentProvider();
  if (!provider.listInstallmentOptions) return [oneShot];

  try {
    const options = await provider.listInstallmentOptions(baseTotalCents);
    return options.length > 0 ? options : [oneShot];
  } catch (err) {
    logger.error(
      { err, provider: provider.name, baseTotalCents },
      "installments: falha ao consultar opções — degradando para 1x",
    );
    return [oneShot];
  }
}
