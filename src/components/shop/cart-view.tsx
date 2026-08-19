"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { publishCartCount } from "@/components/cart-count";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { formatBRL } from "@/lib/money";
import type { CartView } from "@/server/cart/types";
import { CouponForm } from "./coupon-form";
import { QuantityStepper } from "./quantity-stepper";

/**
 * Carrinho interativo. Nasce com a view do SSR (page.tsx lê o service) e toda
 * mutação (PATCH/DELETE de item, cupom) devolve a CartView recalculada do
 * banco — o estado local é sempre substituído pela resposta, nunca derivado no
 * cliente. Frete fica de fora: é cotado no checkout.
 */
export function CartManager({ initial }: { initial: CartView }) {
  const [cart, setCart] = useState(initial);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const temIndisponivel = cart.items.some((item) => !item.inStock);

  async function mutateItem(variantId: string, init: Parameters<typeof apiFetch>[1]) {
    setPendingId(variantId);
    setError(null);
    const result = await apiFetch<CartView>(`/api/cart/items/${variantId}`, init);
    setPendingId(null);
    if (result.ok) {
      setCart(result.data);
      publishCartCount(result.data.itemCount);
    } else setError(errorMessage(result.code));
  }

  if (cart.items.length === 0) {
    return (
      <div className="py-16 text-center">
        <p className="text-noite/70">Seu carrinho está vazio.</p>
        <Link
          href="/produtos"
          className="mt-4 inline-block rounded-full bg-lente px-7 py-3 text-sm font-medium text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60"
        >
          Ver os óculos
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_22rem] lg:items-start">
      <ul className="space-y-4">
        {cart.items.map((item) => {
          const pendente = pendingId === item.variantId;
          return (
            <li
              key={item.variantId}
              className="flex gap-4 rounded-2xl bg-offwhite p-4"
            >
              <Link
                href={`/produtos/${item.productSlug}`}
                className="relative block size-24 shrink-0 overflow-hidden rounded-xl bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
              >
                {item.image && (
                  <Image
                    src={item.image}
                    alt={item.productName}
                    fill
                    sizes="96px"
                    className="object-contain p-2"
                  />
                )}
              </Link>

              <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/produtos/${item.productSlug}`}
                      className="rounded font-medium text-noite underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
                    >
                      {item.productName}
                    </Link>
                    {item.variantName && (
                      <p className="mt-0.5 text-sm text-noite/70">{item.variantName}</p>
                    )}
                    {!item.inStock && (
                      <p className="mt-1 text-sm text-lente">
                        Indisponível na quantidade escolhida — ajuste ou remova.
                      </p>
                    )}
                  </div>
                  <p className="shrink-0 text-right">
                    <span className="font-medium tabular-nums text-noite">
                      {formatBRL(item.lineTotalCents)}
                    </span>
                    {item.compareAtPriceCents !== null && (
                      <s className="block text-xs tabular-nums text-noite/60">
                        {formatBRL(item.compareAtPriceCents * item.quantity)}
                      </s>
                    )}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <QuantityStepper
                    value={item.quantity}
                    disabled={pendente}
                    label={`Quantidade de ${item.productName}`}
                    onChange={(n) =>
                      void mutateItem(item.variantId, {
                        method: "PATCH",
                        body: { quantity: n },
                      })
                    }
                  />
                  <button
                    type="button"
                    disabled={pendente}
                    onClick={() => void mutateItem(item.variantId, { method: "DELETE" })}
                    className="rounded text-sm text-noite/70 underline underline-offset-4 transition-colors duration-200 hover:text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-50"
                  >
                    Remover
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <aside className="rounded-2xl bg-offwhite p-6 lg:sticky lg:top-24">
        <h2 className="font-sans text-base font-medium text-noite">Resumo</h2>

        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-noite/70">
              Subtotal ({cart.itemCount} {cart.itemCount === 1 ? "item" : "itens"})
            </dt>
            <dd className="tabular-nums text-noite">{formatBRL(cart.subtotalCents)}</dd>
          </div>
          {cart.discountCents > 0 && (
            <div className="flex justify-between gap-4">
              <dt className="text-noite/70">Desconto</dt>
              <dd className="tabular-nums text-noite">
                −{formatBRL(cart.discountCents)}
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-noite/70">Frete</dt>
            <dd className="text-noite/70">calculado no checkout</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-noite/10 pt-3 text-base">
            <dt className="font-medium text-noite">Total</dt>
            <dd className="font-medium tabular-nums text-noite">
              {formatBRL(cart.totalCents)}
            </dd>
          </div>
        </dl>

        <p className="mt-2 text-xs text-noite/60">
          Frete PAC grátis em compras acima de R$ 300.
        </p>

        <div className="mt-5">
          <CouponForm coupon={cart.coupon} onUpdate={setCart} />
        </div>

        {error && (
          <p aria-live="polite" className="mt-4 text-sm text-lente">
            {error}
          </p>
        )}

        {temIndisponivel ? (
          <p className="mt-5 rounded-xl bg-noite/5 px-4 py-3 text-sm text-noite/80">
            Ajuste os itens indisponíveis para continuar.
          </p>
        ) : (
          <Link
            href="/checkout"
            className="mt-5 block rounded-full bg-lente px-7 py-3.5 text-center text-base font-medium text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60"
          >
            Finalizar compra
          </Link>
        )}
      </aside>
    </div>
  );
}
