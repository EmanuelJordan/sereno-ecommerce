"use client";

import Link from "next/link";

import { SerenoLens } from "@/components/sereno-lens";
import { CloseIcon } from "./icons";

export interface MobileMenuItem {
  label: string;
  href: string;
}

/**
 * Menu mobile sobre a Popover API nativa (top layer, light-dismiss e Esc do
 * browser). Client component apenas para fechar o popover ao ativar um link —
 * navegação por âncora/SPA não remonta o layout, então sem isso o overlay
 * ficaria aberto cobrindo a página de destino.
 */
export function MobileMenu({ items }: { items: MobileMenuItem[] }) {
  function closeMenu() {
    document.getElementById("menu-mobile")?.hidePopover();
  }

  return (
    <div
      popover="auto"
      id="menu-mobile"
      className="m-0 max-h-svh w-full max-w-none overflow-y-auto border-0 bg-transparent p-3 backdrop:bg-noite/40 md:hidden"
    >
      <div className="rounded-3xl border border-noite/10 bg-offwhite p-5 text-noite shadow-[0_24px_60px_rgba(22,39,59,0.25)]">
        <div className="flex items-center justify-between">
          <span className="flex items-baseline gap-[0.04em] text-xl leading-none">
            <span className="font-display font-light lowercase tracking-tight">
              seren
            </span>
            <SerenoLens size={14} className="translate-y-[0.08em]" />
          </span>
          <button
            type="button"
            popoverTarget="menu-mobile"
            popoverTargetAction="hide"
            aria-label="Fechar menu"
            className="grid size-9 place-items-center rounded-full transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <nav aria-label="Menu móvel" className="mt-4">
          <ul className="divide-y divide-noite/10">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={closeMenu}
                  className="block rounded-xl px-2 py-3.5 font-display text-xl font-light transition-colors duration-200 hover:bg-areia/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
