"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { ChevronDownIcon } from "./icons";

export interface NavDropdownItem {
  label: string;
  description: string;
  href: string;
}

/**
 * Item de navegação com painel suspenso. Client component para atender
 * WCAG 1.4.13/4.1.2: o painel abre em hover/foco, fecha com Esc (devolvendo o
 * foco ao gatilho) e o gatilho expõe aria-expanded sincronizado.
 */
export function NavDropdown({
  label,
  href,
  items,
}: {
  label: string;
  href: string;
  items: NavDropdownItem[];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLLIElement>(null);
  const triggerRef = useRef<HTMLAnchorElement>(null);

  return (
    <li
      ref={rootRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null))
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <Link
        ref={triggerRef}
        href={href}
        aria-haspopup="true"
        aria-expanded={open}
        className="flex items-center gap-1 rounded-full px-4 py-2 transition-colors duration-200 hover:bg-noite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
      >
        {label}
        <ChevronDownIcon
          size={16}
          className={cn(
            "opacity-60 transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </Link>
      {/* pt-2 é a ponte de hover entre o gatilho e o painel */}
      <div
        className={cn(
          "absolute left-0 top-full pt-2 transition duration-200",
          open
            ? "visible translate-y-0 opacity-100"
            : "invisible translate-y-1 opacity-0",
        )}
      >
        <div className="w-72 rounded-2xl border border-noite/10 bg-offwhite p-2 text-noite shadow-[0_16px_40px_rgba(22,39,59,0.12)]">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block rounded-xl px-3 py-2.5 transition-colors duration-200 hover:bg-areia/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
            >
              <span className="block text-sm font-medium">{item.label}</span>
              <span className="block text-xs text-noite/70">
                {item.description}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </li>
  );
}
