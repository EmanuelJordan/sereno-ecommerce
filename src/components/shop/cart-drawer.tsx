"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { apiFetch, errorMessage } from "@/lib/api-client";
import { formatBRL } from "@/lib/money";
import { publishCartCount } from "@/components/cart-count";
import { SerenoLens } from "@/components/sereno-lens";
import { CloseIcon } from "@/components/site/icons";
import type { CartView } from "@/server/cart/types";
import type { OfferCompanion } from "./buy-box";
import { QuantityStepper } from "./quantity-stepper";

/**
 * Drawer lateral de carrinho (abre após "adicionar ao carrinho" na PDP).
 * Mesmo molde de overlay do menu mobile: Popover API nativa — top layer,
 * Esc e light-dismiss do browser, zero script inline (CSP estrita).
 * Toda mutação devolve a CartView recalculada do banco e substitui o estado
 * no pai (onCartChange) — o drawer nunca deriva totais no cliente.
 */

export const CART_DRAWER_ID = "carrinho-drawer";

export function openCartDrawer(): void {
  document.getElementById(CART_DRAWER_ID)?.showPopover();
}

// Espelho do FREE_ECONOMY_OVER_CENTS da regra de frete (server/shipping/rules).
// Copy estática: a regra de verdade vive no servidor, na cotação.
const FRETE_GRATIS_CENTS = 30_000;

export function CartDrawer({
  cart,
  onCartChange,
  upsell,
}: {
  cart: CartView;
  onCartChange: (view: CartView) => void;
  upsell: OfferCompanion | null;
}) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [addingUpsell, setAddingUpsell] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const progresso = Math.min(1, cart.subtotalCents / FRETE_GRATIS_CENTS);
  const faltam = Math.max(0, FRETE_GRATIS_CENTS - cart.subtotalCents);
  const upsellVisivel =
    upsell !== null &&
    upsell.inStock &&
    !cart.items.some((item) => item.variantId === upsell.variantId);

  async function mutateItem(variantId: string, init: Parameters<typeof apiFetch>[1]) {
    setPendingId(variantId);
    setError(null);
    const result = await apiFetch<CartView>(`/api/cart/items/${variantId}`, init);
    setPendingId(null);
    if (result.ok) {
      onCartChange(result.data);
      publishCartCount(result.data.itemCount);
    } else setError(errorMessage(result.code));
  }

  async function adicionarUpsell() {
    if (!upsell) return;
    setAddingUpsell(true);
    setError(null);
    const result = await apiFetch<CartView>("/api/cart/items", {
      method: "POST",
      body: { variantId: upsell.variantId, quantity: 1 },
    });
    setAddingUpsell(false);
    if (result.ok) {
      onCartChange(result.data);
      publishCartCount(result.data.itemCount);
    } else setError(errorMessage(result.code));
  }

  function fechar() {
    document.getElementById(CART_DRAWER_ID)?.hidePopover();
  }

  return (
    // ATENÇÃO: nada de utilitário de display (flex etc.) no root do popover —
    // sobrescreveria o display:none do user-agent para popover FECHADO e o
    // drawer viraria uma div fixa sempre visível, fora do top layer (sem
    // backdrop/Esc e com a navbar pintando por cima). O flex fica no wrapper.
    <div
      popover="auto"
      id={CART_DRAWER_ID}
      aria-label="Carrinho"
      className="fixed inset-y-0 left-auto right-0 m-0 h-full max-h-none w-full max-w-md border-0 bg-offwhite p-0 text-noite shadow-[-24px_0_60px_rgba(22,39,59,0.25)] backdrop:bg-noite/40 motion-safe:translate-x-0 motion-safe:transition-[translate,display] motion-safe:duration-300 motion-safe:ease-out motion-safe:transition-discrete motion-safe:starting:translate-x-full"
    >
     <div className="flex h-full flex-col">
      {/* Cabeçalho: wordmark centralizado, fechar à direita. O título fica
          só para leitores de tela (o popover já se anuncia como "Carrinho"). */}
      <div className="relative flex items-center justify-center border-b border-noite/10 px-5 py-4">
        <h2 className="sr-only">Seu carrinho</h2>
        <span
          aria-hidden
          className="flex items-baseline gap-[0.04em] text-3xl leading-none"
        >
          <span className="font-display font-light lowercase tracking-tight">
            seren
          </span>
          <SerenoLens size={21} className="translate-y-[0.08em]" />
        </span>
        <button
          type="button"
          popoverTarget={CART_DRAWER_ID}
          popoverTargetAction="hide"
          aria-label="Fechar carrinho"
          className="absolute right-4 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
        >
          <CloseIcon size={18} />
        </button>
      </div>

      {/* Barra de frete grátis */}
      <div className="border-b border-noite/10 px-5 py-4">
        <p aria-live="polite" className="text-center text-sm text-noite/80">
          {faltam === 0 ? (
            <>
              Parabéns, você ganhou{" "}
              <span className="font-semibold text-noite">frete grátis!</span>
            </>
          ) : (
            <>
              Faltam{" "}
              <span className="font-semibold tabular-nums text-noite">
                {formatBRL(faltam)}
              </span>{" "}
              para o frete grátis
            </>
          )}
        </p>
        <div
          role="progressbar"
          aria-label="Progresso até o frete grátis"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progresso * 100)}
          className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-noite/10"
        >
          <div
            className="h-full rounded-full bg-lente transition-[width] duration-500 ease-out"
            style={{ width: `${progresso * 100}%` }}
          />
        </div>
      </div>

      {/* Itens */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {cart.items.length === 0 ? (
          <p className="py-8 text-center text-sm text-noite/60">
            Seu carrinho está vazio.
          </p>
        ) : (
          <ul className="divide-y divide-noite/10">
            {cart.items.map((item) => {
              const pendente = pendingId === item.variantId;
              return (
                <li key={item.variantId} className="flex gap-3 py-4 first:pt-0">
                  <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-noite/10">
                    {item.image && (
                      <Image
                        src={item.image}
                        alt=""
                        fill
                        sizes="64px"
                        className="object-contain p-1"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium leading-snug">
                        {item.productName}
                        {item.variantName && (
                          <span className="block text-xs font-normal text-noite/60">
                            {item.variantName}
                          </span>
                        )}
                      </p>
                      <button
                        type="button"
                        disabled={pendente}
                        onClick={() =>
                          void mutateItem(item.variantId, { method: "DELETE" })
                        }
                        aria-label={`Remover ${item.productName}`}
                        className="grid size-7 shrink-0 place-items-center rounded-full text-noite/50 transition-colors duration-200 hover:bg-noite/5 hover:text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-40"
                      >
                        <CloseIcon size={14} />
                      </button>
                    </div>

                    <p className="mt-1 text-sm">
                      {item.compareAtPriceCents !== null && (
                        <s className="mr-1.5 text-xs tabular-nums text-noite/45">
                          {formatBRL(item.compareAtPriceCents * item.quantity)}
                        </s>
                      )}
                      <span className="font-semibold tabular-nums">
                        {formatBRL(item.lineTotalCents)}
                      </span>
                    </p>

                    <div className="mt-2">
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
                    </div>

                    {!item.inStock && (
                      <p className="mt-1.5 text-xs text-lente">
                        Indisponível na quantidade escolhida.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {error && (
          <p aria-live="polite" className="mt-2 text-sm text-lente">
            {error}
          </p>
        )}

        {/* Upsell: o óculos do outro turno */}
        {upsellVisivel && upsell && (
          <div className="mt-4 border-t border-noite/10 pt-4">
            <h3 className="text-center text-sm font-semibold tracking-tight">
              Aproveite o frete e leve:
            </h3>
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-noite/10 bg-white p-3">
              <div className="relative size-14 shrink-0">
                {upsell.image && (
                  <Image
                    src={upsell.image}
                    alt=""
                    fill
                    sizes="56px"
                    className="object-contain"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug">{upsell.name}</p>
                <p className="mt-0.5 text-sm">
                  {upsell.compareAtPriceCents !== null && (
                    <s className="mr-1.5 text-xs tabular-nums text-noite/45">
                      {formatBRL(upsell.compareAtPriceCents)}
                    </s>
                  )}
                  <span className="tabular-nums text-noite/80">
                    {formatBRL(upsell.priceCents)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={addingUpsell}
                onClick={() => void adicionarUpsell()}
                className="shrink-0 rounded-lg border border-noite px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-noite transition-colors duration-200 hover:bg-noite hover:text-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-50"
              >
                {addingUpsell ? "…" : "Adicionar"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Rodapé */}
      <div className="border-t border-noite/10 px-5 py-4">
        <div className="flex items-baseline justify-between">
          <span className="text-base font-semibold tracking-tight">Subtotal</span>
          <span className="text-base font-semibold tabular-nums">
            {formatBRL(cart.totalCents)}
          </span>
        </div>
        {cart.discountCents > 0 && (
          <p className="mt-1 text-xs text-noite/60">
            Já com {formatBRL(cart.discountCents)} de desconto
            {cart.coupon ? ` (${cart.coupon.code})` : ""}.
          </p>
        )}
        <Link
          href="/checkout"
          onClick={fechar}
          className="mt-3 block rounded-lg bg-lente px-6 py-3.5 text-center text-sm font-semibold uppercase tracking-[0.12em] text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60"
        >
          Finalizar compra · {formatBRL(cart.totalCents)}
        </Link>
        <button
          type="button"
          popoverTarget={CART_DRAWER_ID}
          popoverTargetAction="hide"
          className="mt-2 w-full rounded text-center text-sm text-noite/70 underline underline-offset-4 transition-colors duration-200 hover:text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
        >
          Continuar comprando
        </button>
      </div>
     </div>
    </div>
  );
}
