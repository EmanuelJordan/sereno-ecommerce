import { InstagramIcon } from "./icons";

/**
 * Painel estático "siga no Instagram": fecha a home no lugar do marquee de
 * reels (pedido do usuário, 03/08/2026 — a esteira ficou GUARDADA em
 * `instagram-reels.tsx` e volta no futuro; ver docs/PLANO.md).
 *
 * Convite tipográfico, sem mosaico de fotos: não existem fotos reais de quem
 * usa, e a regra da casa é foto real ou nada — grade de stock fingindo
 * comunidade está fora de questão. O peso vem do cartão off-white sobre a
 * areia (a home fecha com um bloco, não com um texto solto), sem ornamento:
 * o halo âmbar que existia aqui saiu a pedido do usuário (04/08/2026).
 */

const INSTAGRAM_URL = "https://www.instagram.com/sereno.brasil";

export function InstagramPanel() {
  return (
    <section
      id="instagram"
      aria-labelledby="instagram-titulo"
      className="w-full py-20 sm:py-28"
    >
      <div className="mx-auto w-full max-w-6xl px-6">
        <div className="overflow-hidden rounded-3xl border border-noite/10 bg-offwhite px-6 py-14 text-center sm:px-16 sm:py-20">
          <div className="mx-auto max-w-xl">
            <p className="text-xs uppercase tracking-[0.2em] text-noite/70">
              @sereno.brasil no Instagram
            </p>
            <h2
              id="instagram-titulo"
              className="mt-4 text-balance font-sans text-3xl font-semibold tracking-tight text-noite sm:text-4xl"
            >
              No rosto de quem usa.
            </h2>
            <p className="mt-4 text-pretty leading-relaxed text-noite/70">
              Bastidores, provas de armação e o entardecer de cada dia: o que a
              Sereno vive fora da loja acontece por lá.
            </p>

            {/* Pill secundário: seguir no Instagram não é ação de compra — o
                vermelho Lente fica reservado ao CTA comercial. */}
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-8 inline-flex items-center gap-2.5 rounded-full border border-noite/25 px-8 py-4 text-base font-medium text-noite transition-colors duration-200 hover:bg-noite hover:text-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60"
            >
              <InstagramIcon size={20} />
              Seguir no Instagram
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
