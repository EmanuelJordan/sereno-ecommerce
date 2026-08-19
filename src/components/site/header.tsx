import Link from "next/link";

import { SerenoLens } from "@/components/sereno-lens";
import { resolveCartOwnerFromCookies } from "@/server/cart/rsc";
import { getCart } from "@/server/cart/service";
import { CartLink } from "./cart-link";
import { HeaderShell } from "./header-shell";
import { MenuIcon } from "./icons";
import { MobileMenu } from "./mobile-menu";
import { NavDropdown } from "./nav-dropdown";

/**
 * Navbar pública: pill translúcida sobre o hero (texto claro), branca no hover
 * e no foco por teclado; ao rolar vira barra reta de largura total que segue o
 * scroll (ver `header-shell.tsx`). A contagem do carrinho nasce do servidor
 * (leitura pura por cookies — nunca cria carrinho nem grava cookie) e o
 * `CartLink` client a mantém em dia. Dropdown e menu mobile são client
 * components mínimos (a11y: Esc/aria-expanded; fechar popover ao navegar) —
 * nenhum script inline (CSP estrita).
 */

const CATEGORIAS = [
  {
    label: "Para telas",
    description: "Lente laranja para o dia de telas",
    href: "/produtos?categoria=para-telas",
  },
  {
    label: "Para dormir",
    description: "Lente vermelha para a noite de sono",
    href: "/produtos?categoria=para-dormir",
  },
  {
    label: "Todos os óculos",
    description: "O catálogo completo da Sereno",
    href: "/produtos",
  },
];

// "Sono" saiu junto com a seção que ele ancorava (/#sono) — link para âncora
// inexistente não rola para lugar nenhum. Volta quando houver destino.
const LINKS = [
  { label: "História", href: "/#historia" },
  { label: "Ciência", href: "/#comparador" },
  { label: "Instagram", href: "/#instagram" },
];

export async function SiteHeader() {
  const cart = await getCart(await resolveCartOwnerFromCookies());

  return (
    <>
      <HeaderShell>
        {/* Wordmark: "seren" + lente no lugar do "o" final (brand book) */}
        <Link
          href="/"
          aria-label="Sereno — página inicial"
          className="flex items-baseline gap-[0.04em] rounded-full text-3xl leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
        >
          <span className="font-display font-light lowercase tracking-tight">
            seren
          </span>
          <SerenoLens size={21} className="translate-y-[0.08em]" />
        </Link>

        {/* Navegação desktop */}
        <nav aria-label="Principal" className="hidden md:block">
          <ul className="flex items-center gap-1 text-base">
            <NavDropdown label="Óculos" href="/produtos" items={CATEGORIAS} />
            {LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="block rounded-full px-4 py-2 transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* Ações à direita */}
        <div className="flex items-center gap-1">
          <CartLink initialCount={cart.itemCount} />
          <button
            type="button"
            popoverTarget="menu-mobile"
            aria-label="Abrir menu"
            className="grid size-11 place-items-center rounded-full transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 md:hidden"
          >
            <MenuIcon size={23} />
          </button>
        </div>
      </HeaderShell>

      {/* Fora do <header>: o popover vive no top layer, a posição no DOM não
          importa — e assim a casca fixa fica só com a barra. */}
      <MobileMenu
        items={[...CATEGORIAS, ...LINKS, { label: "Carrinho", href: "/carrinho" }]}
      />
    </>
  );
}
