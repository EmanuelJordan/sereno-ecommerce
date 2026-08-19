import Link from "next/link";
import { OrderStatus } from "@/generated/prisma/enums";
import { formatBRL } from "@/lib/money";
import { formatDateTimeBR } from "@/lib/dates";
import { listAdminOrders } from "@/server/admin/order-admin.service";
import { orderListQuerySchema } from "@/server/admin/schemas";
import { AttentionBadge, Card, StatusBadge, statusLabel } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Todos" },
  ...Object.values(OrderStatus).map((s) => ({ value: s, label: statusLabel(s) })),
];

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const parsed = orderListQuerySchema.safeParse({
    ...(sp.status ? { status: sp.status } : {}),
    ...(sp.needsAttention ? { needsAttention: sp.needsAttention } : {}),
    ...(sp.page ? { page: sp.page } : {}),
  });
  const filter = parsed.success ? parsed.data : {};
  const { orders, total, page, pageSize } = await listAdminOrders(filter);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const activeStatus = sp.status ?? "";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl text-noite">Pedidos</h1>
          <p className="mt-1 text-sm text-noite/50">{total} no filtro atual.</p>
        </div>
        <Link
          href="/admin/orders?needsAttention=true"
          className="text-sm text-lente underline-offset-4 hover:underline"
        >
          Ver os que precisam de atenção
        </Link>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.value || "all"}
            href={f.value ? `/admin/orders?status=${f.value}` : "/admin/orders"}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              activeStatus === f.value && !sp.needsAttention
                ? "bg-noite text-offwhite"
                : "bg-noite/5 text-noite/60 hover:bg-noite/10"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <Card className="p-0">
        {orders.length === 0 ? (
          <p className="p-6 text-sm text-noite/50">Nenhum pedido encontrado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-noite/10 text-left text-xs uppercase tracking-wide text-noite/40">
                  <th className="px-5 py-3 font-medium">Pedido</th>
                  <th className="px-5 py-3 font-medium">Cliente</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Total</th>
                  <th className="px-5 py-3 font-medium">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-noite/5">
                {orders.map((o) => (
                  <tr key={o.orderNumber} className="transition hover:bg-areia/40">
                    <td className="px-5 py-3">
                      <Link
                        href={`/admin/orders/${o.orderNumber}`}
                        className="font-medium text-noite underline-offset-4 hover:underline"
                      >
                        {o.orderNumber}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-noite/70">
                      {o.customerName ?? o.email}
                    </td>
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2">
                        <StatusBadge status={o.status} />
                        {o.needsAttention && <AttentionBadge />}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-noite">
                      {formatBRL(o.totalCents)}
                    </td>
                    <td className="px-5 py-3 text-noite/60">
                      {formatDateTimeBR(new Date(o.placedAt))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} sp={sp} />
      )}
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  sp,
}: {
  page: number;
  totalPages: number;
  sp: Record<string, string | undefined>;
}) {
  const build = (p: number) => {
    const params = new URLSearchParams();
    if (sp.status) params.set("status", sp.status);
    if (sp.needsAttention) params.set("needsAttention", sp.needsAttention);
    params.set("page", String(p));
    return `/admin/orders?${params.toString()}`;
  };
  return (
    <div className="flex items-center justify-between text-sm text-noite/60">
      {page > 1 ? (
        <Link href={build(page - 1)} className="hover:text-noite">
          ← Anterior
        </Link>
      ) : (
        <span />
      )}
      <span>
        {page} / {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={build(page + 1)} className="hover:text-noite">
          Próxima →
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}
