import { OrderStatus } from "@/generated/prisma/enums";
import { formatDateBR } from "@/lib/dates";
import { computeShipDeadline } from "@/lib/logistics";
import { listLogisticsQueue } from "@/server/admin/order-admin.service";
import type { LogisticsQueueItem } from "@/server/admin/dto";
import {
  Card,
  FeedbackBanner,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  inputCls,
} from "@/components/admin/ui";
import { logisticsShipAction, logisticsTransitionAction } from "../actions";

export const dynamic = "force-dynamic";

const FEEDBACK: Record<string, string> = {
  status: "Status atualizado.",
  ship: "Pedido postado.",
  invalid_transition: "Essa transição não é permitida.",
  manual_status_forbidden: "Esse status não pode ser definido aqui.",
  order_not_shippable: "O pedido não está em um estado que permita postagem.",
  order_not_found: "Pedido não encontrado.",
  validation: "Dados inválidos.",
};

/**
 * Painel de logística (o sócio de envio opera aqui). "A postar" é a fila de
 * trabalho, ordenada pelo prazo — o único elemento com peso visual é a célula de
 * prazo (neutro / âmbar "hoje" / vermelho "atrasado"). Tudo server-rendered, com
 * Server Actions; reaproveita os serviços auditados de pedido.
 */
export default async function AdminLogisticsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const { toPost, inTransit } = await listLogisticsQueue();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl text-noite">Logística</h1>
        <p className="mt-1 text-sm text-noite/50">
          O que embalar e postar, e até quando.
        </p>
      </div>

      <FeedbackBanner ok={ok} error={error} messages={FEEDBACK} />

      <Card className="p-0">
        <div className="border-b border-noite/10 px-5 py-4">
          <SectionTitle>A postar</SectionTitle>
          <p className="mt-0.5 text-sm text-noite/50">
            {toPost.length === 0
              ? "Nada na fila agora."
              : `${toPost.length} pedido${toPost.length > 1 ? "s" : ""} aguardando postagem.`}
          </p>
        </div>
        {toPost.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-noite/10 text-left text-xs uppercase tracking-wide text-noite/40">
                  <th className="px-5 py-3 font-medium">Pedido</th>
                  <th className="px-5 py-3 font-medium">Itens</th>
                  <th className="px-5 py-3 font-medium">Prazo p/ postar</th>
                  <th className="px-5 py-3 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-noite/5">
                {toPost.map((o) => (
                  <tr key={o.orderNumber} className="align-top">
                    <td className="px-5 py-4">
                      <p className="font-medium text-noite">{o.orderNumber}</p>
                      <p className="text-xs text-noite/50">
                        {o.customerName ?? o.email}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <ItemsList items={o.items} />
                    </td>
                    <td className="px-5 py-4">
                      <DeadlineCell item={o} />
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap items-start gap-2">
                        {o.status === OrderStatus.PAID && (
                          <form action={logisticsTransitionAction}>
                            <input type="hidden" name="orderNumber" value={o.orderNumber} />
                            <input type="hidden" name="to" value={OrderStatus.PROCESSING} />
                            <GhostButton type="submit" className="px-3 py-1.5 text-xs">
                              Embalar
                            </GhostButton>
                          </form>
                        )}
                        <form
                          action={logisticsShipAction}
                          className="flex items-center gap-2"
                        >
                          <input type="hidden" name="orderNumber" value={o.orderNumber} />
                          <input type="hidden" name="shippingCarrier" value="Correios" />
                          <input
                            name="trackingCode"
                            required
                            maxLength={80}
                            placeholder="Código de rastreio"
                            aria-label={`Código de rastreio do pedido ${o.orderNumber}`}
                            className={`${inputCls} w-44`}
                          />
                          <PrimaryButton type="submit" className="px-3 py-1.5 text-xs">
                            Postar
                          </PrimaryButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-0">
        <div className="border-b border-noite/10 px-5 py-4">
          <SectionTitle>A caminho</SectionTitle>
          <p className="mt-0.5 text-sm text-noite/50">
            {inTransit.length === 0
              ? "Nada a caminho."
              : `${inTransit.length} pedido${inTransit.length > 1 ? "s" : ""} postado${inTransit.length > 1 ? "s" : ""}, aguardando entrega.`}
          </p>
        </div>
        {inTransit.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-noite/10 text-left text-xs uppercase tracking-wide text-noite/40">
                  <th className="px-5 py-3 font-medium">Pedido</th>
                  <th className="px-5 py-3 font-medium">Itens</th>
                  <th className="px-5 py-3 font-medium">Rastreio</th>
                  <th className="px-5 py-3 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-noite/5">
                {inTransit.map((o) => (
                  <tr key={o.orderNumber} className="align-top">
                    <td className="px-5 py-4">
                      <p className="font-medium text-noite">{o.orderNumber}</p>
                      <p className="text-xs text-noite/50">
                        {o.customerName ?? o.email}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <ItemsList items={o.items} />
                    </td>
                    <td className="px-5 py-4 text-noite/70">
                      {o.trackingCode ? (
                        <>
                          <span className="text-noite">{o.trackingCode}</span>
                          <span className="block text-xs text-noite/40">
                            {o.shippingCarrier}
                            {o.shippedAt ? ` · ${formatDateBR(new Date(o.shippedAt))}` : ""}
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap items-start gap-2">
                        <form action={logisticsTransitionAction}>
                          <input type="hidden" name="orderNumber" value={o.orderNumber} />
                          <input type="hidden" name="to" value={OrderStatus.DELIVERED} />
                          <PrimaryButton type="submit" className="px-3 py-1.5 text-xs">
                            Finalizar
                          </PrimaryButton>
                        </form>
                        <form action={logisticsTransitionAction}>
                          <input type="hidden" name="orderNumber" value={o.orderNumber} />
                          <input type="hidden" name="to" value={OrderStatus.EXTRAVIADO} />
                          <GhostButton type="submit" className="px-3 py-1.5 text-xs">
                            Extraviado
                          </GhostButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function ItemsList({ items }: { items: LogisticsQueueItem["items"] }) {
  return (
    <ul className="space-y-0.5 text-noite/80">
      {items.map((i, idx) => (
        <li key={idx}>
          {i.quantity}× {i.productName}
          {i.variantName ? ` — ${i.variantName}` : ""}
        </li>
      ))}
    </ul>
  );
}

/**
 * Célula de prazo — o único elemento expressivo do painel. Deriva o prazo de
 * `paidAt` quando o pedido é anterior à coluna (`shipDeadlineAt` nulo). Vermelho =
 * atrasado; âmbar = vence hoje; neutro = no prazo.
 */
function DeadlineCell({ item }: { item: LogisticsQueueItem }) {
  const iso =
    item.shipDeadlineAt ??
    (item.paidAt ? computeShipDeadline(new Date(item.paidAt)).toISOString() : null);
  if (!iso) return <span className="text-noite/40">—</span>;

  const deadline = new Date(iso);
  const now = new Date();
  const overdue = now.getTime() > deadline.getTime();
  const today = formatDateBR(deadline) === formatDateBR(now);
  const dateLabel = formatDateBR(deadline);

  if (overdue) {
    return (
      <span className="font-medium text-lente">
        Atrasado
        <span className="block text-xs font-normal text-lente/80">{dateLabel}</span>
      </span>
    );
  }
  if (today) {
    return (
      <span className="font-medium text-ambar-para">
        Hoje
        <span className="block text-xs font-normal text-noite/50">{dateLabel}</span>
      </span>
    );
  }
  return <span className="text-noite/70">{dateLabel}</span>;
}
