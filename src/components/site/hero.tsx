import Link from "next/link";

import { tFromHour } from "@/lib/circadian";
import { saoPauloHour } from "@/lib/dates";
import { HeroSky } from "./hero-sky";

/**
 * Hero "sol → lua": wrapper server-side fino. A página é force-dynamic, então
 * a hora de São Paulo define aqui o estado inicial da cena por request — quem
 * abre à noite já vê a lua, sem flash nem hydration mismatch (o client refina
 * pela hora local só se o período divergir). A copy vive aqui como RSC para
 * ficar fora do bundle client; as variantes `group-data-[ceu=claro]:` reagem
 * ao céu claro do período dia (o grupo é a section da cena em hero-sky.tsx).
 */
export function Hero() {
  const t0 = tFromHour(saoPauloHour());

  return (
    <HeroSky t0={t0}>
      <h1 className="text-balance font-display text-5xl font-light leading-[1.08] text-offwhite transition-colors duration-300 group-data-[ceu=claro]:text-noite sm:text-6xl xl:text-7xl">
        O que os olhos veem, a rotina sente.
      </h1>
      <p className="mt-6 max-w-lg text-lg leading-relaxed text-offwhite/70 transition-colors duration-300 group-data-[ceu=claro]:text-noite/70 sm:text-xl">
        Lentes que filtram a luz azul na medida certa para cada hora do dia,
        com base na ciência do ritmo circadiano.
      </p>
      {/* CTA "luz viva" (v3 — sem faixa nem neon, recusados): no hover o
          âmbar clareia, o botão sobe 2px e um halo no gradiente da marca
          (âmbar→lente) acende e RESPIRA atrás da pílula (`respira-luz`).
          Duas camadas de propósito: o span externo faz o fade de entrada
          (transition-opacity) e o interno respira — a animação infinita não
          briga com a transição. O halo vaza da pílula, por isso mora no
          wrapper `group/cta` e não dentro do link. Reduced-motion: o halo
          acende parado. Focus-within: teclado também vê a luz. */}
      <div className="mt-9">
        <span className="group/cta relative inline-block">
          <span
            aria-hidden
            className="pointer-events-none absolute -inset-2 opacity-0 transition-opacity duration-500 group-hover/cta:opacity-100 group-focus-within/cta:opacity-100"
          >
            <span className="absolute inset-0 rounded-full bg-gradient-to-b from-ambar-de to-lente blur-lg motion-safe:animate-respira-luz" />
          </span>
          <Link
            href="#produtos"
            className="relative inline-flex items-center rounded-full bg-ambar-de px-8 py-4 text-base font-medium text-noite shadow-[0_8px_24px_-12px_rgba(232,147,58,0.9)] transition-[background-color,box-shadow,transform] duration-300 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offwhite/80 focus-visible:ring-offset-transparent group-hover/cta:bg-ambar-claro group-hover/cta:shadow-[0_12px_32px_-10px_rgba(232,147,58,0.95)] motion-safe:group-hover/cta:-translate-y-0.5 motion-safe:active:translate-y-0 group-data-[ceu=claro]:focus-visible:ring-noite/60"
          >
            Comprar agora
          </Link>
        </span>
      </div>
    </HeroSky>
  );
}
