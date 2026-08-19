import Link from "next/link";
import { listCategories } from "@/server/admin/category.service";
import {
  Card,
  Field,
  FeedbackBanner,
  PrimaryButton,
  inputCls,
} from "@/components/admin/ui";
import { createProductAction } from "../../actions";

export const dynamic = "force-dynamic";

const FEEDBACK: Record<string, string> = {
  slug_taken: "Já existe um produto com esse slug.",
  category_not_found: "Categoria inválida.",
  validation: "Verifique os campos.",
};

export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const categories = await listCategories();

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <Link
          href="/admin/products"
          className="text-sm text-noite/50 underline-offset-4 hover:text-noite hover:underline"
        >
          ← Produtos
        </Link>
        <h1 className="mt-2 text-3xl text-noite">Novo produto</h1>
      </div>

      <FeedbackBanner error={error} messages={FEEDBACK} />

      <Card>
        <form action={createProductAction} className="space-y-4">
          <Field label="Nome">
            <input name="name" className={inputCls} required maxLength={200} />
          </Field>
          <Field label="Slug" hint="minúsculas, números e hífens (ex.: oculos-classico)">
            <input name="slug" className={inputCls} required maxLength={120} />
          </Field>
          <Field label="Categoria">
            <select name="categoryId" className={inputCls} required defaultValue="">
              <option value="" disabled>
                Selecione…
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.active ? "" : " (inativa)"}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Descrição (opcional)">
            <textarea name="description" className={inputCls} rows={3} maxLength={5000} />
          </Field>
          <Field label="Imagens (uma URL por linha, opcional)">
            <textarea name="images" className={inputCls} rows={2} />
          </Field>
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-sm text-noite/80">
              <input type="checkbox" name="active" defaultChecked /> Ativo
            </label>
            <label className="flex items-center gap-2 text-sm text-noite/80">
              <input type="checkbox" name="featured" /> Destaque
            </label>
          </div>
          <PrimaryButton type="submit">Criar produto</PrimaryButton>
        </form>
      </Card>
    </div>
  );
}
