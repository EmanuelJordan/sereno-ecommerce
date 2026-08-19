import { formatDateTimeBR } from "@/lib/dates";
import { maskCEP } from "@/lib/masks";
import { formatBRL } from "@/lib/money";
import type { OrderView } from "@/server/services/order.dto";
import { PaymentPanel } from "./payment-panel";

/**
 * Exibição de um pedido (confirmação pós-checkout e consulta posterior).
 * Componente compartilhado: renderizado no servidor para o dono logado e no
 * cliente pelo GuestOrder (convidado). Recebe só o OrderView — a autorização
 * (anti-IDOR) já aconteceu em quem buscou o pedido.
 */

const STATUS_LABEL: Record<string, { titulo: string; texto: string }> = {
  PENDING_PAYMENT: {
    titulo: "Pedido recebido",
    texto: "Aguardando o pagamento para confirmar.",
  },
  PAID: { titulo: "Pagamento confirmado", texto: "Já estamos preparando o envio." },
  PROCESSING: { titulo: "Em preparação", texto: "Seu pedido está sendo separado." },
  SHIPPED: { titulo: "A caminho", texto: "Seu pedido foi despachado." },
  DELIVERED: { titulo: "Entregue", texto: "Bom descanso — aproveite." },
  PAYMENT_FAILED: {
    titulo: "Pagamento não aprovado",
    texto: "O pagamento não foi concluído. Você pode fazer um novo pedido.",
  },
  CANCELED: { titulo: "Pedido cancelado", texto: "Este pedido foi cancelado." },
  REFUNDED: { titulo: "Pedido reembolsado", texto: "O valor foi estornado." },
  EXTRAVIADO: {
    titulo: "Extravio em apuração",
    texto:
      "A transportadora sinalizou um problema na entrega. Já estamos cuidando disso e vamos falar com você.",
  },
};

interface EnderecoSnapshot {
  recipientName?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  cep?: string;
}

function lerEndereco(raw: unknown): EnderecoSnapshot | null {
  if (typeof raw !== "object" || raw === null) return null;
  return raw as EnderecoSnapshot;
}

export function OrderConfirmation({
  order,
  onRefresh,
}: {
  order: OrderView;
  onRefresh?: () => void;
}) {
  const status = STATUS_LABEL[order.status] ?? {
    titulo: order.status,
    texto: "",
  };
  const endereco = lerEndereco(order.shippingAddress);
  const pendente = order.status === "PENDING_PAYMENT";

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-offwhite p-6">
        <p className="text-sm text-noite/60">Pedido {order.orderNumber}</p>
        <h2 className="mt-1 font-sans text-2xl font-semibold tracking-tight text-noite sm:text-3xl">
          {status.titulo}
        </h2>
        {status.texto && <p className="mt-2 text-noite/70">{status.texto}</p>}
        <p className="mt-2 text-sm text-noite/60">
          Feito em {formatDateTimeBR(new Date(order.placedAt))}
        </p>
      </div>

      {order.payment && (
        <PaymentPanel
          payment={order.payment}
          pending={pendente}
          onRefresh={onRefresh}
        />
      )}

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="rounded-2xl bg-offwhite p-6">
          <h3 className="font-sans text-base font-medium text-noite">Itens</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {order.items.map((item) => (
              <li key={item.sku} className="flex justify-between gap-3">
                <span className="min-w-0 text-noite/80">
                  {item.quantity}× {item.productName}
                  {item.variantName ? ` — ${item.variantName}` : ""}
                </span>
                <span className="shrink-0 tabular-nums text-noite">
                  {formatBRL(item.totalCents)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 border-t border-noite/10 pt-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-noite/70">Subtotal</dt>
              <dd className="tabular-nums text-noite">{formatBRL(order.subtotalCents)}</dd>
            </div>
            {order.discountCents > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-noite/70">
                  Desconto{order.couponCode ? ` (${order.couponCode})` : ""}
                </dt>
                <dd className="tabular-nums text-noite">
                  −{formatBRL(order.discountCents)}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-noite/70">Frete</dt>
              <dd className="tabular-nums text-noite">
                {order.shippingCents === 0 ? "Grátis" : formatBRL(order.shippingCents)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 pt-1 text-base">
              <dt className="font-medium text-noite">Total</dt>
              <dd className="font-medium tabular-nums text-noite">
                {formatBRL(order.totalCents)}
              </dd>
            </div>
          </dl>
        </div>

        {endereco && (
          <div className="rounded-2xl bg-offwhite p-6">
            <h3 className="font-sans text-base font-medium text-noite">Entrega</h3>
            <address className="mt-3 text-sm not-italic leading-relaxed text-noite/80">
              {endereco.recipientName}
              <br />
              {endereco.street}, {endereco.number}
              {endereco.complement ? ` — ${endereco.complement}` : ""}
              <br />
              {endereco.district} · {endereco.city}/{endereco.state}
              <br />
              CEP {endereco.cep ? maskCEP(endereco.cep) : "—"}
            </address>
          </div>
        )}
      </div>
    </div>
  );
}
