import type { Metadata } from "next";

import { CartManager } from "@/components/shop/cart-view";
import { resolveCartOwnerFromCookies } from "@/server/cart/rsc";
import { getCart } from "@/server/cart/service";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Carrinho — Sereno",
  robots: { index: false },
};

/**
 * Carrinho: a view nasce no servidor (leitura pura por cookies — nunca cria
 * carrinho nem grava cookie) e o CartManager client assume as mutações via
 * /api/cart, que devolvem sempre a view recalculada do banco.
 */
export default async function CarrinhoPage() {
  const owner = await resolveCartOwnerFromCookies();
  const cart = await getCart(owner);

  return (
    <>
      <section className="bg-noite px-6 pb-14 pt-32 sm:pb-16 sm:pt-36">
        <div className="mx-auto max-w-5xl">
          <h1 className="font-sans text-3xl font-semibold tracking-tight text-offwhite sm:text-4xl">
            Carrinho
          </h1>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="mx-auto max-w-5xl">
          <CartManager initial={cart} />
        </div>
      </section>
    </>
  );
}
