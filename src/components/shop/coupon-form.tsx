"use client";

import { useState } from "react";

import { apiFetch, errorMessage } from "@/lib/api-client";
import { formatBRL } from "@/lib/money";
import type { CartView } from "@/server/cart/types";

/**
 * Cupom do carrinho. Aplicar/remover devolve a CartView fresca — o pai
 * (CartManager) recebe via onUpdate e re-renderiza os totais.
 */
export function CouponForm({
  coupon,
  onUpdate,
}: {
  coupon: CartView["coupon"];
  onUpdate: (view: CartView) => void;
}) {
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function aplicar() {
    const trimmed = code.trim();
    if (!trimmed) return;
    setPending(true);
    setError(null);
    const result = await apiFetch<CartView>("/api/cart/coupon", {
      method: "POST",
      body: { code: trimmed },
    });
    setPending(false);
    if (result.ok) {
      setCode("");
      onUpdate(result.data);
    } else {
      setError(errorMessage(result.code));
    }
  }

  async function remover() {
    setPending(true);
    setError(null);
    const result = await apiFetch<CartView>("/api/cart/coupon", { method: "DELETE" });
    setPending(false);
    if (result.ok) onUpdate(result.data);
    else setError(errorMessage(result.code));
  }

  if (coupon) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl bg-noite/5 px-4 py-3">
        <p className="text-sm text-noite">
          Cupom <span className="font-medium">{coupon.code}</span>
          <span className="text-noite/70">
            {" "}
            (−<span className="tabular-nums">{formatBRL(coupon.discountCents)}</span>)
          </span>
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={remover}
          className="rounded text-sm text-noite/70 underline underline-offset-4 transition-colors duration-200 hover:text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-50"
        >
          Remover
        </button>
      </div>
    );
  }

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void aplicar();
        }}
        className="flex gap-2"
      >
        <label htmlFor="cupom" className="sr-only">
          Código do cupom
        </label>
        <input
          id="cupom"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            if (error) setError(null);
          }}
          placeholder="Cupom de desconto"
          maxLength={40}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-full border border-noite/20 bg-offwhite px-4 py-2 text-sm uppercase text-noite placeholder:normal-case placeholder:text-noite/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
        />
        <button
          type="submit"
          disabled={pending || !code.trim()}
          className="rounded-full border border-noite/20 px-4 py-2 text-sm text-noite transition-colors duration-200 hover:border-noite/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-50"
        >
          {pending ? "Aplicando…" : "Aplicar"}
        </button>
      </form>
      {error && (
        <p aria-live="polite" className="mt-2 text-sm text-lente">
          {error}
        </p>
      )}
    </div>
  );
}
