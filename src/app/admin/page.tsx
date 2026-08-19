import Link from "next/link";
import { OrderStatus } from "@/generated/prisma/enums";
import { getAdminOverview } from "@/server/admin/metrics.service";
import { Card, statusLabel } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

const STATUS_ORDER: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
  OrderStatus.EXTRAVIADO,
  OrderStatus.PAYMENT_FAILED,
  OrderStatus.CANCELED,
  OrderStatus.REFUNDED,
];

export default async function AdminHome() {
  const overview = await getAdminOverview();

  return (
    <div className="space-y-8">
      <header>
        <p className="text-sm font-medium uppercase tracking-wide text-noite/40">
          Painel
        </p>
        <h1 className="mt-1 text-3xl text-noite">Visão geral</h1>
      </header>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Stat
          label="Precisam de atenção"
          value={overview.needsAttention}
          href="/admin/orders?needsAttention=true"
          accent={overview.needsAttention > 0}
        />
        <Stat
          label={
            overview.overdue > 0
              ? `A postar · ${overview.overdue} atrasado${overview.overdue > 1 ? "s" : ""}`
              : "A postar"
          }
          value={overview.toShip}
          href="/admin/logistics"
          accent={overview.overdue > 0}
        />
        <Stat
          label="Produtos ativos"
          value={overview.activeProducts}
          href="/admin/products"
        />
        <Stat
          label="Cupons ativos"
          value={overview.activeCoupons}
          href="/admin/coupons"
        />
        <Stat
          label="Estoque baixo"
          value={overview.lowStock.length}
          accent={overview.lowStock.length > 0}
        />
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-display text-xl text-noite">Pedidos por status</h2>
          <ul className="mt-4 divide-y divide-noite/5">
            {STATUS_ORDER.map((status) => (
              <li key={status} className="flex items-center justify-between py-2 text-sm">
                <Link
                  href={`/admin/orders?status=${status}`}
                  className="text-noite/70 transition hover:text-noite"
                >
                  {statusLabel(status)}
                </Link>
                <span className="font-medium tabular-nums text-noite">
                  {overview.ordersByStatus[status] ?? 0}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="font-display text-xl text-noite">Estoque baixo</h2>
          {overview.lowStock.length === 0 ? (
            <p className="mt-4 text-sm text-noite/50">
              Nenhuma variação ativa com ≤ 5 unidades.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-noite/5">
              {overview.lowStock.map((v) => (
                <li key={v.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="text-noite/70">
                    {v.productName}{" "}
                    <span className="text-noite/40">· {v.sku}</span>
                  </span>
                  <span className="font-medium tabular-nums text-lente">
                    {v.stockQuantity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  href,
  accent,
}: {
  label: string;
  value: number;
  href?: string;
  accent?: boolean;
}) {
  const inner = (
    <Card className="h-full">
      <p className="text-xs font-medium uppercase tracking-wide text-noite/40">
        {label}
      </p>
      <p
        className={`mt-2 text-3xl tabular-nums ${accent ? "text-lente" : "text-noite"}`}
      >
        {value}
      </p>
    </Card>
  );
  return href ? (
    <Link href={href} className="block transition hover:opacity-90">
      {inner}
    </Link>
  ) : (
    inner
  );
}
