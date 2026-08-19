import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderStatus } from "@/generated/prisma/enums";
import { formatBRL } from "@/lib/money";
import { formatDateTimeBR } from "@/lib/dates";
import { getAdminOrder } from "@/server/admin/order-admin.service";
import { ORDER_TRANSITIONS } from "@/server/services/order.state";
import { ServiceError } from "@/server/services/errors";
import {
  AttentionBadge,
  Card,
  Field,
  FeedbackBanner,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  StatusBadge,
  statusLabel,
  inputCls,
} from "@/components/admin/ui";
import { shipOrderAction, transitionOrderAction } from "../../actions";

export const dynamic = "force-dynamic";

const FEEDBACK: Record<string, string> = {
  status: "Status atualizado.",
  ship: "Pedido despachado.",
  invalid_transition: "Essa transição de status não é permitida.",
  manual_status_forbidden: "Esse status não pode ser definido manualmente.",
  order_not_shippable: "O pedido não está em um estado que permita despacho.",
  validation: "Dados inválidos.",
};

interface Addr {
  recipientName?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  cep?: string;
}

export default async function AdminOrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { orderNumber } = await params;
  const { ok, error } = await searchParams;

  let order;
  try {
    order = await getAdminOrder(orderNumber);
  } catch (err) {
    if (err instanceof ServiceError) notFound();
    throw err;
  }

  const addr = (order.shippingAddress ?? {}) as Addr;
  const targets = ORDER_TRANSITIONS[order.status].filter(
    (t) => t !== OrderStatus.PAID && t !== OrderStatus.SHIPPED,
  );
  const canShip =
    order.status === OrderStatus.PAID ||
    order.status === OrderStatus.PROCESSING;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/orders"
          className="text-sm text-noite/50 underline-offset-4 hover:text-noite hover:underline"
        >
          ← Pedidos
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl text-noite">{order.orderNumber}</h1>
          <StatusBadge status={order.status} />
          {order.needsAttention && <AttentionBadge />}
        </div>
        <p className="mt-1 text-sm text-noite/50">
          Recebido em {formatDateTimeBR(new Date(order.placedAt))}
        </p>
      </div>

      <FeedbackBanner ok={ok} error={error} messages={FEEDBACK} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <SectionTitle>Itens</SectionTitle>
            <ul className="mt-4 divide-y divide-noite/5">
              {order.items.map((it, i) => (
                <li key={i} className="flex justify-between gap-4 py-2 text-sm">
                  <span className="text-noite/80">
                    {it.quantity}× {it.productName}
                    {it.variantName ? ` — ${it.variantName}` : ""}
                    <span className="block text-xs text-noite/40">{it.sku}</span>
                  </span>
                  <span className="tabular-nums text-noite">
                    {formatBRL(it.totalCents)}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1 border-t border-noite/10 pt-4 text-sm">
              <Row label="Subtotal" value={formatBRL(order.subtotalCents)} />
              {order.discountCents > 0 && (
                <Row label="Desconto" value={`− ${formatBRL(order.discountCents)}`} />
              )}
              <Row label="Frete" value={formatBRL(order.shippingCents)} />
              <Row label="Total" value={formatBRL(order.totalCents)} strong />
            </dl>
          </Card>

          <Card>
            <SectionTitle>Histórico</SectionTitle>
            <ol className="mt-4 space-y-3">
              {order.history.map((h, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-noite/30" />
                  <div>
                    <p className="text-noite/80">
                      {h.fromStatus ? `${statusLabel(h.fromStatus)} → ` : ""}
                      {statusLabel(h.toStatus)}
                    </p>
                    <p className="text-xs text-noite/40">
                      {formatDateTimeBR(new Date(h.createdAt))}
                      {h.actorEmail ? ` · ${h.actorEmail}` : " · sistema"}
                      {h.note ? ` · ${h.note}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <SectionTitle>Cliente</SectionTitle>
            <div className="mt-3 space-y-1 text-sm text-noite/70">
              <p className="text-noite">{order.customerName ?? "—"}</p>
              <p>{order.email}</p>
            </div>
            <div className="mt-4 border-t border-noite/10 pt-4 text-sm text-noite/70">
              <p className="text-xs uppercase tracking-wide text-noite/40">Entrega</p>
              <p className="mt-1">
                {addr.street}, {addr.number}
                {addr.complement ? ` — ${addr.complement}` : ""}
              </p>
              <p>
                {addr.district} · {addr.city}/{addr.state}
              </p>
              <p>CEP {addr.cep}</p>
            </div>
            {order.trackingCode && (
              <div className="mt-4 border-t border-noite/10 pt-4 text-sm text-noite/70">
                <p className="text-xs uppercase tracking-wide text-noite/40">Rastreio</p>
                <p className="mt-1 text-noite">
                  {order.shippingCarrier} · {order.trackingCode}
                </p>
              </div>
            )}
          </Card>

          <Card>
            <SectionTitle>Pagamento</SectionTitle>
            {order.payments.length === 0 ? (
              <p className="mt-3 text-sm text-noite/50">Sem registro.</p>
            ) : (
              <div className="mt-3 space-y-1 text-sm text-noite/70">
                <p className="text-noite">{order.payments[0]!.method}</p>
                <p>Status: {order.payments[0]!.status}</p>
                {order.payments[0]!.cardLast4 && (
                  <p>Cartão final {order.payments[0]!.cardLast4}</p>
                )}
                <p className="tabular-nums">
                  {formatBRL(order.payments[0]!.amountCents)}
                  {order.payments[0]!.installments > 1
                    ? ` em ${order.payments[0]!.installments}×`
                    : ""}
                </p>
              </div>
            )}
          </Card>

          {targets.length > 0 && (
            <Card>
              <SectionTitle>Alterar status</SectionTitle>
              <form action={transitionOrderAction} className="mt-4 space-y-3">
                <input type="hidden" name="orderNumber" value={order.orderNumber} />
                <Field label="Novo status">
                  <select name="to" className={inputCls} defaultValue={targets[0]}>
                    {targets.map((t) => (
                      <option key={t} value={t}>
                        {statusLabel(t)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Nota (opcional)">
                  <input name="note" className={inputCls} maxLength={500} />
                </Field>
                <GhostButton type="submit">Aplicar</GhostButton>
              </form>
            </Card>
          )}

          {canShip && (
            <Card>
              <SectionTitle>Despachar</SectionTitle>
              <form action={shipOrderAction} className="mt-4 space-y-3">
                <input type="hidden" name="orderNumber" value={order.orderNumber} />
                <Field label="Transportadora">
                  <input
                    name="shippingCarrier"
                    className={inputCls}
                    defaultValue="Correios"
                    required
                    maxLength={80}
                  />
                </Field>
                <Field label="Código de rastreio">
                  <input name="trackingCode" className={inputCls} required maxLength={80} />
                </Field>
                <PrimaryButton type="submit">Marcar como enviado</PrimaryButton>
              </form>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between">
      <dt className={strong ? "font-medium text-noite" : "text-noite/60"}>{label}</dt>
      <dd
        className={`tabular-nums ${strong ? "font-medium text-noite" : "text-noite/80"}`}
      >
        {value}
      </dd>
    </div>
  );
}
