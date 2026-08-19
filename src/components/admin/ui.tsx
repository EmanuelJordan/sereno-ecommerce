import type { ReactNode } from "react";
import { OrderStatus } from "@/generated/prisma/enums";
import { LOW_STOCK_THRESHOLD } from "@/server/admin/dto";
import { cn } from "@/lib/utils";

/**
 * Kit visual mínimo do painel admin (Fase 6). Componentes server-only, sobre os
 * tokens da marca (areia/off-white/noite; Vermelho Lente só em ação). Nada de
 * client JS — o painel é 100% server-rendered com Server Actions.
 */

export function Card({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-noite/10 bg-offwhite p-6 shadow-[0_1px_0_rgba(22,39,59,0.04)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="font-display text-xl text-noite">{children}</h2>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium text-noite/80">{label}</span>
      {children}
      {hint && <span className="block text-xs text-noite/50">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full rounded-md border border-noite/15 bg-areia/40 px-3 py-2 text-sm text-noite outline-none transition focus:border-noite/40 focus:ring-2 focus:ring-noite/10";

export function PrimaryButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        "inline-flex items-center justify-center rounded-md bg-lente px-4 py-2 text-sm font-medium text-offwhite transition hover:bg-lente/90 focus:outline-none focus:ring-2 focus:ring-lente/40 disabled:opacity-50",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        "inline-flex items-center justify-center rounded-md border border-noite/20 px-4 py-2 text-sm font-medium text-noite transition hover:bg-noite/5 focus:outline-none focus:ring-2 focus:ring-noite/10",
        className,
      )}
    >
      {children}
    </button>
  );
}

const STATUS_META: Record<OrderStatus, { label: string; cls: string }> = {
  [OrderStatus.PENDING_PAYMENT]: {
    label: "Aguardando pagamento",
    cls: "bg-ambar-de/15 text-ambar-para",
  },
  [OrderStatus.PAYMENT_FAILED]: {
    label: "Pagamento recusado",
    cls: "bg-lente/10 text-lente",
  },
  [OrderStatus.PAID]: { label: "Pago", cls: "bg-azul/25 text-noite" },
  [OrderStatus.PROCESSING]: {
    label: "Embalado",
    cls: "bg-azul/20 text-noite",
  },
  [OrderStatus.SHIPPED]: { label: "Postado", cls: "bg-noite/10 text-noite" },
  [OrderStatus.DELIVERED]: {
    label: "Finalizado",
    cls: "bg-noite text-offwhite",
  },
  [OrderStatus.CANCELED]: {
    label: "Cancelado",
    cls: "bg-noite/5 text-noite/50",
  },
  [OrderStatus.REFUNDED]: {
    label: "Estornado",
    cls: "bg-noite/5 text-noite/50",
  },
  [OrderStatus.EXTRAVIADO]: {
    label: "Extraviado",
    cls: "bg-lente/10 text-lente",
  },
};

export function statusLabel(status: OrderStatus): string {
  return STATUS_META[status].label;
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        meta.cls,
      )}
    >
      {meta.label}
    </span>
  );
}

/**
 * Saldo de estoque com peso visual: o número é o que o admin procura, a palavra
 * só qualifica. Vermelho Lente aqui é alarme (0 ou ≤ limiar), não ação — é a
 * única exceção da regra "lente = CTA" no painel, alinhada com o card de estoque
 * baixo da visão geral.
 */
export function StockReadout({ quantity }: { quantity: number }) {
  const low = quantity <= LOW_STOCK_THRESHOLD;
  const tone = low ? "text-lente" : "text-noite";

  return (
    <p className="text-right leading-none">
      <span className={cn("text-xl tabular-nums", tone, low && "font-medium")}>
        {quantity}
      </span>
      <span
        className={cn("mt-1 block text-xs", low ? "text-lente" : "text-noite/40")}
      >
        {quantity === 0 ? "esgotada" : "em estoque"}
      </span>
    </p>
  );
}

export function AttentionBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-lente/10 px-2.5 py-0.5 text-xs font-medium text-lente">
      Atenção
    </span>
  );
}

/** Banner de feedback lido do querystring (?ok / ?error) após um Server Action. */
export function FeedbackBanner({
  ok,
  error,
  messages,
}: {
  ok?: string;
  error?: string;
  messages?: Record<string, string>;
}) {
  if (!ok && !error) return null;
  const isError = Boolean(error);
  const text = isError
    ? messages?.[error!] ?? "Não foi possível concluir a ação."
    : messages?.[ok!] ?? "Ação concluída.";
  return (
    <div
      role="status"
      className={cn(
        "rounded-md border px-4 py-3 text-sm",
        isError
          ? "border-lente/30 bg-lente/5 text-lente"
          : "border-azul/40 bg-azul/10 text-noite",
      )}
    >
      {text}
    </div>
  );
}
