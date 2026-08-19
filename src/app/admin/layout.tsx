import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SerenoLens } from "@/components/sereno-lens";
import { requireAdmin } from "@/server/auth/current-user";
import { logoutAction } from "./actions";

export const metadata: Metadata = {
  title: "Painel — Sereno",
  robots: { index: false, follow: false },
};

const NAV = [
  { href: "/admin", label: "Visão geral" },
  { href: "/admin/orders", label: "Pedidos" },
  { href: "/admin/logistics", label: "Logística" },
  { href: "/admin/products", label: "Produtos" },
  { href: "/admin/coupons", label: "Cupons" },
];

/**
 * Layout do painel admin. A checagem REAL de autorização (sessão válida + papel
 * ADMIN) está aqui — o proxy.ts é só um portão otimista de UX. CUSTOMER logado é
 * mandado para a home; anônimo, para o login.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const admin = await requireAdmin();

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <aside className="shrink-0 border-b border-noite/10 bg-noite text-offwhite md:min-h-screen md:w-60 md:border-b-0 md:border-r md:border-noite/20">
        <div className="flex items-center gap-2.5 px-6 py-5">
          <SerenoLens className="h-7 w-7" />
          <span className="font-display text-lg lowercase tracking-tight">
            sereno
          </span>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:gap-0.5 md:pb-0">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap rounded-md px-3 py-2 text-sm text-offwhite/70 transition hover:bg-offwhite/10 hover:text-offwhite"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="hidden px-6 py-4 text-xs text-offwhite/40 md:mt-auto md:block">
          <p className="truncate">{admin.email}</p>
          <form action={logoutAction} className="mt-2">
            <button
              type="submit"
              className="text-offwhite/70 underline-offset-4 transition hover:text-offwhite hover:underline"
            >
              Sair
            </button>
          </form>
        </div>
      </aside>

      <main className="flex-1 px-6 py-8 md:px-10 md:py-10">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
