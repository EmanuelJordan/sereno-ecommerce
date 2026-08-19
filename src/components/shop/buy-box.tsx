"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { publishCartCount } from "@/components/cart-count";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CartView } from "@/server/cart/types";
import type { CatalogVariant } from "@/server/services/catalog.service";
import { CartDrawer, openCartDrawer } from "./cart-drawer";

/**
 * Painel de compra da página de produto: seletor de oferta (unidade ou o par
 * dia+noite) + CTA. O preço do par é a SOMA real dos preços das duas variações
 * — não existe desconto de kit inventado; o servidor recalcula tudo do banco na
 * hora de adicionar (POST /api/cart/items, com origin-check e rate limit).
 * Sucesso abre o drawer lateral de carrinho com a CartView fresca da resposta.
 */

/** Produto acompanhante da oferta "par completo" (a lente do outro turno). */
export interface OfferCompanion {
  slug: string;
  name: string;
  image: string | null;
  variantId: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  inStock: boolean;
}

type Oferta = "unidade" | "par";

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "error"; message: string };

export function BuyBox({
  product,
  variants,
  companion,
}: {
  product: { name: string; image: string | null };
  variants: CatalogVariant[];
  companion: OfferCompanion | null;
}) {
  const inicial = variants.find((v) => v.inStock) ?? variants[0];
  const [variantId, setVariantId] = useState(inicial?.id ?? "");
  const [oferta, setOferta] = useState<Oferta>("unidade");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [cart, setCart] = useState<CartView | null>(null);
  const abrirAoCommitarRef = useRef(false);

  // Na PRIMEIRA adição o drawer monta no mesmo commit que seta o carrinho —
  // showPopover() só funciona depois que o elemento existe no DOM, então a
  // abertura acontece num effect pós-commit, não no handler.
  useEffect(() => {
    if (!abrirAoCommitarRef.current) return;
    abrirAoCommitarRef.current = false;
    openCartDrawer();
  }, [cart]);

  const selecionada = variants.find((v) => v.id === variantId) ?? inicial;
  if (!selecionada) return null;

  const parDisponivel = companion !== null && companion.inStock;
  const parPreco = companion ? selecionada.priceCents + companion.priceCents : 0;
  const parDe = companion
    ? (selecionada.compareAtPriceCents ?? selecionada.priceCents) +
      (companion.compareAtPriceCents ?? companion.priceCents)
    : 0;
  const parTemDesconto = parDe > parPreco;

  const escolhidoPar = oferta === "par" && parDisponivel;
  const indisponivel = !selecionada.inStock;

  async function adicionar() {
    setStatus({ kind: "saving" });

    const principal = await apiFetch<CartView>("/api/cart/items", {
      method: "POST",
      body: { variantId, quantity: 1 },
    });
    if (!principal.ok) {
      setStatus({ kind: "error", message: errorMessage(principal.code) });
      return;
    }
    let view = principal.data;

    if (escolhidoPar && companion) {
      const segundo = await apiFetch<CartView>("/api/cart/items", {
        method: "POST",
        body: { variantId: companion.variantId, quantity: 1 },
      });
      if (!segundo.ok) {
        // O primeiro item já entrou — o aviso precisa dizer isso.
        setCart(view);
        publishCartCount(view.itemCount);
        setStatus({
          kind: "error",
          message: `${product.name} foi adicionado, mas o ${companion.name} não: ${errorMessage(segundo.code)}`,
        });
        return;
      }
      view = segundo.data;
    }

    abrirAoCommitarRef.current = true;
    setCart(view);
    publishCartCount(view.itemCount);
    setStatus({ kind: "idle" });
  }

  return (
    <div>
      {variants.length > 1 && (
        <fieldset className="mb-7">
          <legend className="text-sm text-noite/70">
            Cor:{" "}
            <span className="font-medium text-noite">
              {selecionada.color ?? selecionada.name}
            </span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {variants.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={v.id === selecionada.id}
                disabled={!v.inStock}
                onClick={() => {
                  setVariantId(v.id);
                  setStatus({ kind: "idle" });
                }}
                className={cn(
                  "rounded-lg border px-4 py-2 text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60",
                  v.id === selecionada.id
                    ? "border-noite bg-noite text-offwhite"
                    : "border-noite/20 text-noite hover:border-noite/50",
                  !v.inStock && "pointer-events-none opacity-40",
                )}
              >
                {v.color ?? v.name ?? v.sku}
                {!v.inStock && " · esgotado"}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {parDisponivel && companion && (
        <div role="radiogroup" aria-label="Escolha a oferta" className="space-y-4">
          <OfertaCard
            selecionado={oferta === "unidade"}
            onSelect={() => {
              setOferta("unidade");
              setStatus({ kind: "idle" });
            }}
            titulo={`1 ${product.name}`}
            precoCents={selecionada.priceCents}
            deCents={selecionada.compareAtPriceCents}
          />

          <OfertaCard
            selecionado={oferta === "par"}
            onSelect={() => {
              setOferta("par");
              setStatus({ kind: "idle" });
            }}
            titulo={`${product.name} + ${companion.name}`}
            precoCents={parPreco}
            deCents={parTemDesconto ? parDe : null}
            etiqueta="O par completo"
          >
            <div className="mt-4 rounded-lg border border-noite/10 bg-white p-3">
              <ItemDoPar
                image={product.image}
                nome={product.name}
                precoCents={selecionada.priceCents}
                deCents={selecionada.compareAtPriceCents}
              />
              <div className="relative my-2 flex justify-center">
                <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-noite/10" />
                <span className="relative grid size-6 place-items-center rounded-full bg-noite/5 text-sm leading-none text-noite/70">
                  +
                </span>
              </div>
              <ItemDoPar
                image={companion.image}
                nome={companion.name}
                precoCents={companion.priceCents}
                deCents={companion.compareAtPriceCents}
              />
            </div>
          </OfertaCard>
        </div>
      )}

      <button
        type="button"
        disabled={status.kind === "saving" || indisponivel}
        onClick={() => void adicionar()}
        className="mt-6 w-full rounded-lg bg-lente px-6 py-4 text-sm font-semibold uppercase tracking-[0.14em] text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60 focus-visible:ring-offset-2 focus-visible:ring-offset-areia disabled:pointer-events-none disabled:opacity-50"
      >
        {indisponivel
          ? "Esgotado"
          : status.kind === "saving"
            ? "Adicionando…"
            : "Adicionar ao carrinho"}
      </button>

      <div aria-live="polite" className="mt-3 min-h-6 text-sm">
        {status.kind === "error" && <p className="text-lente">{status.message}</p>}
      </div>

      {cart && (
        <CartDrawer cart={cart} onCartChange={setCart} upsell={companion} />
      )}
    </div>
  );
}

/** Cartão de oferta (radio grande), no molde das lojas de conversão. */
function OfertaCard({
  selecionado,
  onSelect,
  titulo,
  precoCents,
  deCents,
  etiqueta,
  children,
}: {
  selecionado: boolean;
  onSelect: () => void;
  titulo: string;
  precoCents: number;
  deCents: number | null;
  etiqueta?: string;
  children?: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        "relative block cursor-pointer rounded-xl border-2 bg-offwhite p-4 transition-colors duration-200 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lente/60",
        selecionado ? "border-noite" : "border-noite/15 hover:border-noite/40",
      )}
    >
      {etiqueta && (
        <span className="absolute -top-3 right-4 rounded-md bg-noite px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-offwhite">
          {etiqueta}
        </span>
      )}

      <div className="flex items-center gap-3">
        <input
          type="radio"
          name="oferta"
          checked={selecionado}
          onChange={onSelect}
          className="sr-only"
        />
        <span
          aria-hidden
          className={cn(
            "grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors duration-200",
            selecionado ? "border-noite" : "border-noite/30",
          )}
        >
          {selecionado && <span className="size-2.5 rounded-full bg-noite" />}
        </span>

        <span className="min-w-0 flex-1 font-medium text-noite">{titulo}</span>

        <span className="shrink-0 text-right">
          <span className="block font-semibold tabular-nums text-noite">
            {formatBRL(precoCents)}
          </span>
          {deCents !== null && (
            <s className="block text-xs tabular-nums text-noite/50">
              {formatBRL(deCents)}
            </s>
          )}
        </span>
      </div>

      {selecionado && children}
    </label>
  );
}

/** Linha de produto dentro do cartão do par. */
function ItemDoPar({
  image,
  nome,
  precoCents,
  deCents,
}: {
  image: string | null;
  nome: string;
  precoCents: number;
  deCents: number | null;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="relative size-10 shrink-0">
        {image && (
          <Image
            src={image}
            alt=""
            fill
            sizes="40px"
            loading="lazy"
            className="object-contain"
          />
        )}
      </div>
      <p className="min-w-0 flex-1 text-sm leading-snug text-noite/80">{nome}</p>
      <p className="shrink-0 text-right text-sm">
        <span className="block tabular-nums text-noite">{formatBRL(precoCents)}</span>
        {deCents !== null && (
          <s className="block text-xs tabular-nums text-noite/50">
            {formatBRL(deCents)}
          </s>
        )}
      </p>
    </div>
  );
}
