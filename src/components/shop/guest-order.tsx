"use client";

import { useCallback, useEffect, useState } from "react";

import { apiFetch } from "@/lib/api-client";
import type { OrderView } from "@/server/services/order.dto";
import { OrderConfirmation } from "./order-confirmation";

/**
 * Consulta de pedido do convidado. O e-mail nunca vai na URL da página: vem do
 * sessionStorage (gravado no sucesso do checkout) ou do formulário, e viaja só
 * na query do fetch same-origin para GET /api/orders/[orderNumber] — que exige
 * o e-mail exato do pedido (senão 404 neutro, anti-IDOR/anti-enumeração).
 */

const storageKey = (orderNumber: string) => `sereno:pedido:${orderNumber}`;

export function GuestOrder({ orderNumber }: { orderNumber: string }) {
  const [email, setEmail] = useState("");
  const [order, setOrder] = useState<OrderView | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buscar = useCallback(
    async (emailBusca: string, primeira: boolean) => {
      setPending(true);
      setError(null);
      const result = await apiFetch<OrderView>(
        `/api/orders/${encodeURIComponent(orderNumber)}?email=${encodeURIComponent(emailBusca)}`,
      );
      setPending(false);
      if (result.ok) {
        setOrder(result.data);
        try {
          sessionStorage.setItem(storageKey(orderNumber), emailBusca);
        } catch {
          // storage indisponível — só perde o preenchimento automático.
        }
      } else if (!primeira) {
        // Mensagem única e neutra: não distingue "não existe" de "e-mail errado".
        setError("Pedido não encontrado para este e-mail.");
      }
    },
    [orderNumber],
  );

  // Primeira carga: tenta o e-mail guardado no checkout (mesma aba). O estado
  // só muda após um await — nada de setState síncrono no corpo do effect.
  useEffect(() => {
    let ativo = true;
    void (async () => {
      await Promise.resolve();
      let guardado: string | null = null;
      try {
        guardado = sessionStorage.getItem(storageKey(orderNumber));
      } catch {
        // storage indisponível.
      }
      if (!ativo) return;
      if (guardado) {
        setEmail(guardado);
        void buscar(guardado, true);
      } else {
        setPending(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [orderNumber, buscar]);

  if (order) return <OrderConfirmation order={order} onRefresh={() => void buscar(email, false)} />;

  return (
    <div className="mx-auto max-w-md rounded-2xl bg-offwhite p-6">
      <h2 className="font-sans text-base font-medium text-noite">
        Confirme o e-mail do pedido
      </h2>
      <p className="mt-2 text-sm text-noite/70">
        Para proteger seus dados, informe o e-mail usado na compra.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) void buscar(email.trim(), false);
        }}
        className="mt-4 space-y-3"
      >
        <label htmlFor="email-pedido" className="sr-only">
          E-mail do pedido
        </label>
        <input
          id="email-pedido"
          type="email"
          required
          autoComplete="email"
          placeholder="voce@exemplo.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          className="w-full rounded-xl border border-noite/20 bg-white px-4 py-2.5 text-sm text-noite placeholder:text-noite/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
        />
        <button
          type="submit"
          disabled={pending || !email.trim()}
          className="w-full rounded-full bg-lente px-6 py-3 text-sm font-medium text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60 disabled:pointer-events-none disabled:opacity-60"
        >
          {pending ? "Buscando…" : "Ver pedido"}
        </button>
      </form>
      {error && (
        <p aria-live="polite" className="mt-3 text-sm text-lente">
          {error}
        </p>
      )}
    </div>
  );
}
