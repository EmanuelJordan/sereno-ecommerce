"use client";

import { formatBRL } from "@/lib/money";
import type { InstallmentOption } from "@/server/payments/types";

/**
 * Campos de cartão do checkout. O PAN NUNCA entra no corpo do checkout — a
 * tokenização acontece no submit do form (`src/lib/card-tokenizer.ts`): com o
 * gateway real, fetch direto do browser para a CDN da Appmax; com o mock,
 * token local de dev. O escopo PCI segue SAQ-A: o servidor só vê o token.
 *
 * As parcelas exibidas vêm de `/api/checkout/installments` (totais
 * AUTORITATIVOS calculados no servidor a partir da rota do gateway) — este
 * componente nunca faz aritmética de juros.
 */

export interface CardState {
  number: string;
  holder: string;
  expiry: string;
  cvv: string;
  installments: number;
}

export const CARD_INICIAL: CardState = {
  number: "",
  holder: "",
  expiry: "",
  cvv: "",
  installments: 1,
};

function maskCardNumber(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 16);
  return d.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function maskExpiry(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, 2)}/${d.slice(2)}`;
}

const inputCls =
  "w-full rounded-xl border border-noite/20 bg-white px-4 py-2.5 text-sm text-noite placeholder:text-noite/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60";

export function CardFields({
  card,
  onChange,
  options,
  optionsLoading,
  optionsError,
  onRetryOptions,
  disabled,
}: {
  card: CardState;
  onChange: (next: CardState) => void;
  /** Opções reais do servidor; `null` = ainda sem cotação/falha (mostra só 1x). */
  options: InstallmentOption[] | null;
  optionsLoading: boolean;
  optionsError: string | null;
  onRetryOptions: () => void;
  disabled: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor="card-number" className="mb-1 block text-sm text-noite/80">
          Número do cartão
        </label>
        <input
          id="card-number"
          inputMode="numeric"
          autoComplete="cc-number"
          placeholder="0000 0000 0000 0000"
          value={card.number}
          disabled={disabled}
          required
          onChange={(e) => onChange({ ...card, number: maskCardNumber(e.target.value) })}
          className={inputCls}
        />
      </div>

      <div>
        <label htmlFor="card-expiry" className="mb-1 block text-sm text-noite/80">
          Data de vencimento (MM/AA)
        </label>
        <input
          id="card-expiry"
          inputMode="numeric"
          autoComplete="cc-exp"
          placeholder="MM/AA"
          value={card.expiry}
          disabled={disabled}
          required
          onChange={(e) => onChange({ ...card, expiry: maskExpiry(e.target.value) })}
          className={inputCls}
        />
      </div>

      <div>
        <label htmlFor="card-cvv" className="mb-1 block text-sm text-noite/80">
          Código de segurança
        </label>
        <input
          id="card-cvv"
          inputMode="numeric"
          autoComplete="cc-csc"
          placeholder="000"
          value={card.cvv}
          disabled={disabled}
          required
          onChange={(e) =>
            onChange({ ...card, cvv: e.target.value.replace(/\D/g, "").slice(0, 4) })
          }
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor="card-holder" className="mb-1 block text-sm text-noite/80">
          Nome no cartão
        </label>
        <input
          id="card-holder"
          autoComplete="cc-name"
          value={card.holder}
          disabled={disabled}
          required
          onChange={(e) => onChange({ ...card, holder: e.target.value })}
          className={inputCls}
        />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor="card-installments" className="mb-1 block text-sm text-noite/80">
          Parcelas
        </label>
        <select
          id="card-installments"
          value={card.installments}
          disabled={disabled || optionsLoading || !options}
          onChange={(e) => onChange({ ...card, installments: Number(e.target.value) })}
          className={inputCls}
        >
          {optionsLoading && <option value={1}>Calculando parcelas…</option>}
          {!optionsLoading && !options && (
            <option value={1}>
              {optionsError ? "1x (à vista)" : "Informe o CEP e o frete para parcelar"}
            </option>
          )}
          {!optionsLoading &&
            options?.map((opt) => (
              <option key={opt.installments} value={opt.installments}>
                {opt.installments}x de {formatBRL(opt.installmentCents)}
                {opt.interestCents === 0
                  ? " sem juros"
                  : ` · total ${formatBRL(opt.totalCents)}`}
              </option>
            ))}
        </select>
        {optionsError && (
          <p className="mt-1 text-xs text-noite/60">
            Não deu para calcular as parcelas agora.{" "}
            <button
              type="button"
              onClick={onRetryOptions}
              className="underline underline-offset-2 hover:text-noite"
            >
              Tentar de novo
            </button>{" "}
            ou pague em 1x.
          </p>
        )}
      </div>
    </div>
  );
}
