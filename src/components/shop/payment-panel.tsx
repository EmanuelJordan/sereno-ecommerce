"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { formatDateTimeBR } from "@/lib/dates";
import type { OrderPaymentView } from "@/server/services/order.dto";

/**
 * Painel de pagamento da confirmação: PIX (QR escaneável + copia-e-cola),
 * boleto (linha digitável + link) ou cartão. Pedido pendente auto-atualiza por
 * polling limitado (a confirmação chega por webhook do gateway) e mantém o
 * botão manual: logado usa router.refresh(); convidado recebe onRefresh do
 * GuestOrder (re-fetch da API, que é anti-enumeração e rate-limited).
 */

// Cadência/orçamento de polling por método. Cartão confirma em segundos
// (webhook); Pix depende do cliente pagar; boleto compensa em dias — o polling
// curto só cobre o retorno imediato. Pior caso somado: 12 req/min, bem abaixo
// do orderLookupRateLimiter (60/min).
const POLLING: Record<string, { intervalMs: number; budgetMs: number }> = {
  CREDIT_CARD: { intervalMs: 5_000, budgetMs: 3 * 60_000 },
  PIX: { intervalMs: 10_000, budgetMs: 10 * 60_000 },
  BOLETO: { intervalMs: 30_000, budgetMs: 5 * 60_000 },
};

export function PaymentPanel({
  payment,
  pending,
  onRefresh,
}: {
  payment: OrderPaymentView;
  pending: boolean;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const [copiado, setCopiado] = useState(false);
  const [autoRefreshEsgotado, setAutoRefreshEsgotado] = useState(false);

  // Ref para o tick não recriar o intervalo (onRefresh muda de identidade a
  // cada render do GuestOrder); atualizada em effect, nunca durante o render.
  const refreshRef = useRef(onRefresh);
  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!pending) return;
    const config = POLLING[payment.method];
    if (!config) return;

    const startedAt = Date.now();
    const interval = setInterval(() => {
      // Aba oculta: não gasta rede (o orçamento segue correndo — aceitável).
      if (document.visibilityState === "hidden") return;
      if (Date.now() - startedAt > config.budgetMs) {
        clearInterval(interval);
        setAutoRefreshEsgotado(true);
        return;
      }
      const refresh = refreshRef.current;
      if (refresh) refresh();
      else router.refresh();
    }, config.intervalMs);

    return () => clearInterval(interval);
    // `payment.status` nas deps: quando o status muda (re-render com dados
    // novos), o efeito reinicia — e se `pending` virou false, não agenda nada.
  }, [pending, payment.method, payment.status, router]);

  async function copiarPix(codigo: string) {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // clipboard bloqueado — o código continua selecionável no <code>.
    }
  }

  return (
    <div className="rounded-2xl bg-offwhite p-6">
      <h2 className="font-sans text-base font-medium text-noite">Pagamento</h2>

      {!pending && payment.pix && (
        <p className="mt-4 text-sm text-noite/80">
          {payment.status === "PAID" ? "Pago via PIX." : "PIX não concluído."}
        </p>
      )}
      {!pending && payment.boleto && (
        <p className="mt-4 text-sm text-noite/80">
          {payment.status === "PAID" ? "Pago via boleto." : "Boleto não concluído."}
        </p>
      )}

      {pending && payment.pix && (
        <div className="mt-4">
          <p className="text-sm text-noite/80">
            Pague com PIX pelo QR Code ou copia-e-cola. O pedido confirma em
            minutos após o pagamento — esta página atualiza sozinha.
          </p>
          {payment.pix.qrImage && (
            <div className="mt-4 flex justify-center">
              {/* Base64 validado no servidor (adapter); data: URI permitido na CSP. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt="QR Code do PIX"
                src={`data:image/png;base64,${payment.pix.qrImage}`}
                width={176}
                height={176}
                className="rounded-xl border border-noite/10 bg-white p-2"
              />
            </div>
          )}
          {payment.pix.qrCode && (
            <>
              <code className="mt-3 block select-all break-all rounded-xl bg-noite/5 px-4 py-3 text-xs text-noite">
                {payment.pix.qrCode}
              </code>
              <button
                type="button"
                onClick={() => void copiarPix(payment.pix?.qrCode ?? "")}
                className="mt-3 rounded-full bg-noite px-5 py-2 text-sm font-medium text-offwhite transition-colors duration-200 hover:bg-noite/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
              >
                {copiado ? "Copiado ✓" : "Copiar código PIX"}
              </button>
            </>
          )}
          {payment.pix.expiresAt && (
            <p className="mt-2 text-xs text-noite/60">
              Válido até {formatDateTimeBR(new Date(payment.pix.expiresAt))}.
            </p>
          )}
        </div>
      )}

      {pending && payment.boleto && (
        <div className="mt-4">
          <p className="text-sm text-noite/80">
            Pague o boleto até o vencimento — a compensação leva até 3 dias
            úteis.
          </p>
          {payment.boleto.barcode && (
            <code className="mt-3 block select-all break-all rounded-xl bg-noite/5 px-4 py-3 text-xs text-noite">
              {payment.boleto.barcode}
            </code>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {payment.boleto.url && (
              <a
                href={payment.boleto.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-full bg-noite px-5 py-2 text-sm font-medium text-offwhite transition-colors duration-200 hover:bg-noite/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
              >
                Abrir boleto
              </a>
            )}
            {payment.boleto.expiresAt && (
              <span className="text-xs text-noite/60">
                Vence em {formatDateTimeBR(new Date(payment.boleto.expiresAt))}.
              </span>
            )}
          </div>
        </div>
      )}

      {pending && payment.card && (
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-noite/5 px-4 py-3.5">
          <span
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 animate-spin rounded-full border-2 border-noite/30 border-t-noite"
          />
          <div>
            <p className="text-sm font-medium text-noite">
              Pagamento em processamento
            </p>
            <p className="mt-0.5 text-sm text-noite/70">
              Estamos confirmando com a operadora — leva alguns instantes. Esta
              página atualiza sozinha.
            </p>
          </div>
        </div>
      )}

      {payment.card && (
        <p className="mt-4 text-sm text-noite/80">
          {payment.card.brand || payment.card.last4
            ? `Cartão ${payment.card.brand ?? ""} final ${payment.card.last4 ?? "····"}`
            : "Cartão de crédito"}{" "}
          · {payment.installments}x
        </p>
      )}

      {pending && (
        <div className="mt-5">
          {autoRefreshEsgotado && (
            <p className="mb-2 text-xs text-noite/60">
              A confirmação está demorando mais que o normal — atualize
              manualmente ou aguarde o e-mail de confirmação.
            </p>
          )}
          <button
            type="button"
            onClick={() => (onRefresh ? onRefresh() : router.refresh())}
            className="rounded-full border border-noite/20 px-5 py-2 text-sm text-noite transition-colors duration-200 hover:border-noite/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
          >
            Atualizar status
          </button>
        </div>
      )}
    </div>
  );
}
