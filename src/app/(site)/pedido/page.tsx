import type { Metadata } from "next";

import { OrderLookup } from "@/components/shop/order-lookup";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Acompanhar pedido — Sereno",
  robots: { index: false },
};

/** Entrada da consulta de pedido (link "Acompanhar pedido" do footer). */
export default function PedidoIndexPage() {
  return (
    <>
      <section className="bg-noite px-6 pb-14 pt-32 sm:pb-16 sm:pt-36">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-sans text-3xl font-semibold tracking-tight text-offwhite sm:text-4xl">
            Acompanhar pedido
          </h1>
          <p className="mt-3 text-offwhite/70">
            Consulte o status com o número do pedido e o e-mail da compra.
          </p>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="mx-auto max-w-3xl">
          <OrderLookup />
        </div>
      </section>
    </>
  );
}
