import Link from "next/link";

import { SerenoLens } from "@/components/sereno-lens";

/**
 * Rodapé público. Colunas Legal apontam para páginas que já existem
 * ((legal)/termos e /privacidade); as demais usam as URLs canônicas futuras
 * do catálogo/ajuda — lacuna consciente registrada em docs/PLANO.md.
 */

const COLUNAS = [
  {
    title: "Produtos",
    links: [
      { label: "Para telas", href: "/produtos?categoria=para-telas" },
      { label: "Para dormir", href: "/produtos?categoria=para-dormir" },
      { label: "Todos os óculos", href: "/produtos" },
    ],
  },
  {
    title: "Ajuda",
    links: [
      { label: "Acompanhar pedido", href: "/pedido" },
      { label: "Trocas e devoluções", href: "/trocas" },
      { label: "Fale conosco", href: "/contato" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Termos de uso", href: "/termos" },
      { label: "Privacidade", href: "/privacidade" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="bg-noite text-offwhite/70">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <span className="flex items-baseline gap-[0.04em] text-3xl leading-none text-offwhite">
              <span className="font-display font-light lowercase tracking-tight">
                seren
              </span>
              <SerenoLens size={22} className="translate-y-[0.08em]" />
            </span>
            <p className="mt-4 max-w-xs font-display text-lg font-light italic text-offwhite/60">
              o mundo na luz certa
            </p>
          </div>

          {COLUNAS.map((coluna) => (
            <nav key={coluna.title} aria-label={coluna.title}>
              <h2 className="font-sans text-xs font-medium uppercase tracking-[0.2em] text-offwhite/60">
                {coluna.title}
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm">
                {coluna.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="rounded transition-colors duration-200 hover:text-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offwhite/60"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-offwhite/10 pt-6 text-xs text-offwhite/60">
          <p>© {new Date().getFullYear()} Sereno. Todos os direitos reservados.</p>
          <p className="tracking-widest">FEITO PARA DESACELERAR</p>
        </div>
      </div>
    </footer>
  );
}
