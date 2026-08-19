import { formatBRL } from "@/lib/money";
import { listCoupons } from "@/server/admin/coupon.service";
import {
  Card,
  Field,
  FeedbackBanner,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  inputCls,
} from "@/components/admin/ui";
import type { AdminCouponView } from "@/server/admin/dto";
import { createCouponAction, updateCouponAction } from "../actions";

export const dynamic = "force-dynamic";

const FEEDBACK: Record<string, string> = {
  coupon: "Cupom criado.",
  coupon_updated: "Cupom atualizado.",
  coupon_code_taken: "Já existe um cupom com esse código.",
  validation:
    "Verifique os campos. Percentual vai de 1 a 100; valor fixo é em centavos (ex.: R$ 10,00 = 1000).",
};

function describe(c: AdminCouponView): string {
  if (c.discountType === "PERCENTAGE") return `${c.discountValue}%`;
  return formatBRL(c.discountValue);
}

export default async function AdminCouponsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; type?: string }>;
}) {
  const { ok, error, type } = await searchParams;
  const coupons = await listCoupons();

  return (
    <div className="space-y-6">
      <h1 className="text-3xl text-noite">Cupons</h1>

      <FeedbackBanner ok={ok} error={error} messages={FEEDBACK} />

      <Card className="p-0">
        {coupons.length === 0 ? (
          <p className="p-6 text-sm text-noite/50">Nenhum cupom cadastrado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-noite/10 text-left text-xs uppercase tracking-wide text-noite/40">
                  <th className="px-5 py-3 font-medium">Código</th>
                  <th className="px-5 py-3 font-medium">Desconto</th>
                  <th className="px-5 py-3 font-medium">Usos</th>
                  <th className="px-5 py-3 font-medium">Estado</th>
                  <th className="px-5 py-3 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-noite/5">
                {coupons.map((c) => (
                  <tr key={c.id} className="transition hover:bg-areia/40">
                    <td className="px-5 py-3 font-medium text-noite">{c.code}</td>
                    <td className="px-5 py-3 tabular-nums text-noite/70">
                      {describe(c)}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-noite/60">
                      {c.timesRedeemed}
                      {c.maxRedemptions != null ? ` / ${c.maxRedemptions}` : ""}
                    </td>
                    <td className="px-5 py-3">
                      {c.active ? (
                        <span className="text-noite/70">Ativo</span>
                      ) : (
                        <span className="text-noite/40">Inativo</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <form action={updateCouponAction}>
                        <input type="hidden" name="id" value={c.id} />
                        <input
                          type="hidden"
                          name="active"
                          value={c.active ? "false" : "true"}
                        />
                        <GhostButton type="submit" className="px-3 py-1.5 text-xs">
                          {c.active ? "Desativar" : "Ativar"}
                        </GhostButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Novo cupom</SectionTitle>
        <form action={createCouponAction} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Código" hint="letras e números (ex.: BEMVINDO10)">
            <input name="code" className={inputCls} required maxLength={40} />
          </Field>
          <Field label="Tipo">
            <select
              name="discountType"
              className={inputCls}
              defaultValue={type === "FIXED" ? "FIXED" : "PERCENTAGE"}
            >
              <option value="PERCENTAGE">Percentual (%)</option>
              <option value="FIXED">Valor fixo (centavos)</option>
            </select>
          </Field>
          <Field label="Valor" hint="percentual 1–100, ou centavos p/ valor fixo">
            <input name="discountValue" type="number" min={1} className={inputCls} required />
          </Field>
          <Field label="Pedido mínimo (centavos, opcional)">
            <input name="minOrderCents" type="number" min={0} className={inputCls} />
          </Field>
          <Field label="Máx. de usos (opcional)">
            <input name="maxRedemptions" type="number" min={1} className={inputCls} />
          </Field>
          <Field label="Descrição (opcional)">
            <input name="description" className={inputCls} maxLength={500} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-noite/80 sm:col-span-2">
            <input type="checkbox" name="active" defaultChecked /> Ativo
          </label>
          <div className="sm:col-span-2">
            <PrimaryButton type="submit">Criar cupom</PrimaryButton>
          </div>
        </form>
      </Card>
    </div>
  );
}
