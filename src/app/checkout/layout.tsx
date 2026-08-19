import Link from "next/link";

import { SerenoLens } from "@/components/sereno-lens";
import { CartIcon } from "@/components/site/icons";

/**
 * Layout mínimo do checkout (fora do route group (site) de propósito): só o
 * wordmark e a sacola — sem navbar nem footer do site, para focar a página no
 * pagamento (padrão de mercado). Links legais ficam no rodapé da própria página.
 */
export default function CheckoutLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-svh flex-col bg-offwhite">
      <header className="border-b border-noite/10 bg-offwhite">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link
            href="/"
            aria-label="Sereno — página inicial"
            className="flex items-baseline gap-[0.04em] rounded text-2xl leading-none text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
          >
            <span className="font-display font-light lowercase tracking-tight">
              seren
            </span>
            <SerenoLens size={17} className="translate-y-[0.08em]" />
          </Link>

          <Link
            href="/carrinho"
            aria-label="Voltar ao carrinho"
            className="grid size-10 place-items-center rounded-full text-noite transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
          >
            <CartIcon size={21} />
          </Link>
        </div>
      </header>

      <main className="flex-1">{children}</main>
    </div>
  );
}
