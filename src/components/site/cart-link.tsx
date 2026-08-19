"use client";

import Link from "next/link";
import { useEffect } from "react";

import { publishCartCount, useCartCount } from "@/components/cart-count";
import { CartIcon } from "./icons";

/**
 * Atalho do carrinho na navbar, com o badge de quantidade. A contagem inicial
 * vem do servidor (leitura pura por cookies) e é atualizada na hora por
 * qualquer mutação de carrinho da sessão — ver `cart-count.ts`.
 */
export function CartLink({ initialCount }: { initialCount: number }) {
  const count = useCartCount(initialCount);

  // O layout do site não remonta em navegação SPA, então uma contagem nova do
  // servidor só chega em carga cheia — e quando chega ela é a verdade (ex.:
  // carrinho zerado depois de finalizar o pedido). Publicar aqui substitui o
  // que o cliente vinha acumulando.
  useEffect(() => {
    publishCartCount(initialCount);
  }, [initialCount]);

  return (
    <Link
      href="/carrinho"
      aria-label={
        count > 0
          ? `Carrinho — ${count} ${count === 1 ? "item" : "itens"}`
          : "Carrinho vazio"
      }
      className="relative grid size-11 place-items-center rounded-full transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
    >
      <CartIcon size={23} />
      {count > 0 && (
        <span
          aria-hidden
          className="absolute right-0.5 top-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-lente px-1 text-[10px] font-semibold leading-none text-offwhite tabular-nums"
        >
          {count > 9 ? "9+" : count}
        </span>
      )}
    </Link>
  );
}
