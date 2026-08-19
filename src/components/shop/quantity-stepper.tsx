"use client";

/**
 * Stepper de quantidade (1–99, limite do carrinho no servidor). Controlado
 * pelo pai — usado no buy-box da página de produto e nas linhas do carrinho.
 */
export function QuantityStepper({
  value,
  onChange,
  disabled = false,
  label = "Quantidade",
}: {
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  label?: string;
}) {
  const btn =
    "grid size-9 place-items-center rounded-full text-lg leading-none text-noite transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-full border border-noite/20 px-1 py-0.5"
    >
      <button
        type="button"
        aria-label="Diminuir quantidade"
        disabled={disabled || value <= 1}
        onClick={() => onChange(Math.max(1, value - 1))}
        className={btn}
      >
        −
      </button>
      <span aria-live="polite" className="min-w-7 text-center text-sm tabular-nums text-noite">
        {value}
      </span>
      <button
        type="button"
        aria-label="Aumentar quantidade"
        disabled={disabled || value >= 99}
        onClick={() => onChange(Math.min(99, value + 1))}
        className={btn}
      >
        +
      </button>
    </div>
  );
}
