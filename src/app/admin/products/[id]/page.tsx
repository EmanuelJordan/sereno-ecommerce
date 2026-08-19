import Link from "next/link";
import { notFound } from "next/navigation";
import { formatBRL } from "@/lib/money";
import { getAdminProduct } from "@/server/admin/product.service";
import { ServiceError } from "@/server/services/errors";
import {
  Card,
  Field,
  FeedbackBanner,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  StockReadout,
  inputCls,
} from "@/components/admin/ui";
import type { AdminVariantView } from "@/server/admin/dto";
import {
  adjustStockAction,
  createVariantAction,
  updateProductAction,
  updateVariantAction,
} from "../../actions";

export const dynamic = "force-dynamic";

const FEEDBACK: Record<string, string> = {
  product: "Produto atualizado.",
  variant: "Variação salva.",
  stock: "Estoque ajustado.",
  slug_taken: "Slug já em uso.",
  sku_taken: "SKU já em uso.",
  insufficient_stock: "Estoque insuficiente para essa baixa.",
  variant_not_found: "Variação não encontrada.",
  validation: "Dados inválidos.",
};

const STOCK_REASONS = [
  { value: "RESTOCK", label: "Reposição" },
  { value: "ADJUSTMENT", label: "Ajuste/inventário" },
  { value: "RETURN", label: "Devolução" },
];

export default async function AdminProductDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { id } = await params;
  const { ok, error } = await searchParams;

  let product;
  try {
    product = await getAdminProduct(id);
  } catch (err) {
    if (err instanceof ServiceError) notFound();
    throw err;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/products"
          className="text-sm text-noite/50 underline-offset-4 hover:text-noite hover:underline"
        >
          ← Produtos
        </Link>
        <h1 className="mt-2 font-display text-3xl text-noite">{product.name}</h1>
        <p className="mt-1 text-sm text-noite/40">
          /{product.slug} · {product.category.name}
        </p>
      </div>

      <FeedbackBanner ok={ok} error={error} messages={FEEDBACK} />

      <Card>
        <SectionTitle>Dados do produto</SectionTitle>
        <form action={updateProductAction} className="mt-4 space-y-4">
          <input type="hidden" name="id" value={product.id} />
          <Field label="Nome">
            <input
              name="name"
              className={inputCls}
              defaultValue={product.name}
              required
              maxLength={200}
            />
          </Field>
          <Field label="Descrição">
            <textarea
              name="description"
              className={inputCls}
              rows={3}
              defaultValue={product.description ?? ""}
              maxLength={5000}
            />
          </Field>
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-sm text-noite/80">
              <input type="checkbox" name="active" defaultChecked={product.active} />{" "}
              Ativo
            </label>
            <label className="flex items-center gap-2 text-sm text-noite/80">
              <input
                type="checkbox"
                name="featured"
                defaultChecked={product.featured}
              />{" "}
              Destaque
            </label>
          </div>
          <GhostButton type="submit">Salvar produto</GhostButton>
        </form>
      </Card>

      <div className="space-y-4">
        <SectionTitle>Variações</SectionTitle>
        {product.variants.length === 0 && (
          <p className="text-sm text-noite/50">
            Nenhuma variação. Adicione uma abaixo para o produto entrar no catálogo.
          </p>
        )}
        {product.variants.map((v) => (
          <VariantCard key={v.id} productId={product.id} v={v} />
        ))}
      </div>

      <Card>
        <SectionTitle>Nova variação</SectionTitle>
        <form action={createVariantAction} className="mt-4 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="productId" value={product.id} />
          <Field label="SKU">
            <input name="sku" className={inputCls} required maxLength={64} />
          </Field>
          <Field label="Nome (opcional)" hint="ex.: Âmbar / M">
            <input name="name" className={inputCls} maxLength={120} />
          </Field>
          <Field label="Preço (centavos)" hint="24990 = R$ 249,90">
            <input
              name="priceCents"
              type="number"
              min={0}
              className={inputCls}
              required
            />
          </Field>
          <Field label="Preço 'de' (centavos, opcional)">
            <input name="compareAtPriceCents" type="number" min={0} className={inputCls} />
          </Field>
          <Field label="Cor (opcional)">
            <input name="color" className={inputCls} maxLength={60} />
          </Field>
          <Field label="Tamanho (opcional)">
            <input name="size" className={inputCls} maxLength={40} />
          </Field>
          <Field label="Estoque inicial">
            <input
              name="initialStock"
              type="number"
              min={0}
              defaultValue={0}
              className={inputCls}
            />
          </Field>
          <Field label="Ordem">
            <input name="position" type="number" min={0} defaultValue={0} className={inputCls} />
          </Field>
          <div className="sm:col-span-2">
            <PrimaryButton type="submit">Adicionar variação</PrimaryButton>
          </div>
        </form>
      </Card>
    </div>
  );
}

function VariantCard({
  productId,
  v,
}: {
  productId: string;
  v: AdminVariantView;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-medium text-noite">
            {v.name ?? v.sku}
            {!v.active && (
              <span className="ml-2 text-xs text-noite/40">(inativa)</span>
            )}
          </p>
          <p className="text-xs text-noite/40">{v.sku}</p>
        </div>
        <div className="flex items-center gap-5">
          <StockReadout quantity={v.stockQuantity} />
          <p className="tabular-nums text-noite">{formatBRL(v.priceCents)}</p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 border-t border-noite/10 pt-4 md:grid-cols-2">
        <form action={updateVariantAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={v.id} />
          <input type="hidden" name="productId" value={productId} />
          <Field label="Preço (centavos)">
            <input
              name="priceCents"
              type="number"
              min={0}
              defaultValue={v.priceCents}
              className={`${inputCls} w-32`}
            />
          </Field>
          <label className="flex items-center gap-2 pb-2 text-sm text-noite/80">
            <input type="checkbox" name="active" defaultChecked={v.active} /> Ativa
          </label>
          <GhostButton type="submit" className="mb-0.5">
            Salvar
          </GhostButton>
        </form>

        <form action={adjustStockAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="variantId" value={v.id} />
          <input type="hidden" name="productId" value={productId} />
          <Field label="Ajuste (±)" hint="negativo dá baixa">
            <input name="delta" type="number" className={`${inputCls} w-24`} required />
          </Field>
          <Field label="Motivo">
            <select name="reason" className={`${inputCls} w-40`} defaultValue="RESTOCK">
              {STOCK_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>
          <GhostButton type="submit" className="mb-0.5">
            Ajustar
          </GhostButton>
        </form>
      </div>
    </Card>
  );
}
