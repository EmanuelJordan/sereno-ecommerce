import Link from "next/link";
import { formatBRL } from "@/lib/money";
import { listAdminProducts } from "@/server/admin/product.service";
import { LOW_STOCK_THRESHOLD } from "@/server/admin/dto";
import { Card, PrimaryButton } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const { products, total, pageSize } = await listAdminProducts({ page });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl text-noite">Produtos</h1>
          <p className="mt-1 text-sm text-noite/50">{total} no total.</p>
        </div>
        <Link href="/admin/products/new">
          <PrimaryButton>Novo produto</PrimaryButton>
        </Link>
      </header>

      <Card className="p-0">
        {products.length === 0 ? (
          <p className="p-6 text-sm text-noite/50">
            Nenhum produto ainda. Crie o primeiro.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-noite/10 text-left text-xs uppercase tracking-wide text-noite/40">
                  <th className="px-5 py-3 font-medium">Produto</th>
                  <th className="px-5 py-3 font-medium">Categoria</th>
                  <th className="px-5 py-3 font-medium">Variações</th>
                  <th className="px-5 py-3 text-right font-medium">Estoque</th>
                  <th className="px-5 py-3 text-right font-medium">A partir de</th>
                  <th className="px-5 py-3 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-noite/5">
                {products.map((p) => {
                  const prices = p.variants.map((v) => v.priceCents);
                  const from = prices.length ? Math.min(...prices) : null;
                  const stock = p.variants.reduce((sum, v) => sum + v.stockQuantity, 0);
                  // O total esconde a variação individual: um produto com 20 de uma
                  // cor e 0 de outra somaria 20 e pareceria saudável. Por isso o
                  // alarme olha a MENOR variação, não o total.
                  const menor = p.variants.length
                    ? Math.min(...p.variants.map((v) => v.stockQuantity))
                    : 0;
                  const alarme = menor <= LOW_STOCK_THRESHOLD;
                  return (
                    <tr key={p.id} className="transition hover:bg-areia/40">
                      <td className="px-5 py-3">
                        <Link
                          href={`/admin/products/${p.id}`}
                          className="font-medium text-noite underline-offset-4 hover:underline"
                        >
                          {p.name}
                        </Link>
                        <span className="block text-xs text-noite/40">/{p.slug}</span>
                      </td>
                      <td className="px-5 py-3 text-noite/70">{p.category.name}</td>
                      <td className="px-5 py-3 tabular-nums text-noite/70">
                        {p.variants.length}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {stock === 0 ? (
                          <span className="font-medium text-lente">Esgotado</span>
                        ) : (
                          <span
                            className={
                              alarme
                                ? "font-medium tabular-nums text-lente"
                                : "tabular-nums text-noite/70"
                            }
                            title={
                              alarme
                                ? `${stock} no total, mas há variação com ${menor}`
                                : `${stock} unidades`
                            }
                          >
                            {stock}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-noite">
                        {from != null ? formatBRL(from) : "—"}
                      </td>
                      <td className="px-5 py-3">
                        {p.active ? (
                          <span className="text-noite/70">Ativo</span>
                        ) : (
                          <span className="text-noite/40">Inativo</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-noite/60">
          {page > 1 ? (
            <Link href={`/admin/products?page=${page - 1}`} className="hover:text-noite">
              ← Anterior
            </Link>
          ) : (
            <span />
          )}
          <span>
            {page} / {totalPages}
          </span>
          {page < totalPages ? (
            <Link href={`/admin/products?page=${page + 1}`} className="hover:text-noite">
              Próxima →
            </Link>
          ) : (
            <span />
          )}
        </div>
      )}
    </div>
  );
}
