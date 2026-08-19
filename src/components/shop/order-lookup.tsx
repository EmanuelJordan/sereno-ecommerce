"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Porta de entrada de "Acompanhar pedido" (/pedido): pede só o número e navega
 * para /pedido/[orderNumber] — lá o convidado confirma o e-mail (anti-IDOR).
 */
export function OrderLookup() {
  const router = useRouter();
  const [numero, setNumero] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const limpo = numero.trim().toUpperCase();
        if (limpo) router.push(`/pedido/${encodeURIComponent(limpo)}`);
      }}
      className="mx-auto max-w-md rounded-2xl bg-offwhite p-6"
    >
      <label htmlFor="numero-pedido" className="block text-sm text-noite/80">
        Número do pedido
      </label>
      <input
        id="numero-pedido"
        required
        placeholder="SRN-2026-000123"
        value={numero}
        onChange={(e) => setNumero(e.target.value)}
        className="mt-1 w-full rounded-xl border border-noite/20 bg-white px-4 py-2.5 text-sm uppercase text-noite placeholder:normal-case placeholder:text-noite/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
      />
      <p className="mt-2 text-xs text-noite/60">
        Está no e-mail de confirmação da compra.
      </p>
      <button
        type="submit"
        className="mt-4 w-full rounded-full bg-lente px-6 py-3 text-sm font-medium text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60"
      >
        Acompanhar pedido
      </button>
    </form>
  );
}
