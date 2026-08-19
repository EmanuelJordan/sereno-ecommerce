import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CheckoutForm } from "@/components/shop/checkout-form";
import { getCurrentUser } from "@/server/auth/current-user";
import { resolveCartOwnerFromCookies } from "@/server/cart/rsc";
import { getCart } from "@/server/cart/service";
import { getPaymentUiConfig } from "@/server/payments/ui-config";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Finalizar compra — Sereno",
  robots: { index: false },
};

/**
 * Checkout: o carrinho e o prefill de conta nascem no servidor; o formulário
 * client envia POST /api/checkout (compra de convidado é first-class — para
 * logado o servidor usa o e-mail da conta, ignorando o do corpo). O visual
 * (duas colunas, cabeçalho mínimo) vive no layout deste segmento e no form.
 */
export default async function CheckoutPage() {
  const owner = await resolveCartOwnerFromCookies();
  const cart = await getCart(owner);
  if (cart.itemCount === 0) redirect("/carrinho");

  const user = await getCurrentUser();
  const paymentConfig = await getPaymentUiConfig();

  return (
    <CheckoutForm
      cart={cart}
      account={user ? { email: user.email, name: user.fullName ?? "" } : null}
      paymentConfig={paymentConfig}
    />
  );
}
