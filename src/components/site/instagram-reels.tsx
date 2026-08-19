import { InstagramIcon, ReelsIcon } from "./icons";

/**
 * ┌─ GUARDADO (não apagar) ────────────────────────────────────────────────┐
 * │ Feature aprovada pelo usuário e retirada do ar em 03/08/2026 "por      │
 * │ enquanto": a home fecha hoje com o painel estático                     │
 * │ `instagram-panel.tsx`. Este arquivo fica intacto para o retorno.       │
 * │                                                                        │
 * │ Para religar: em src/app/(site)/page.tsx trocar `<InstagramPanel />`   │
 * │ por `<InstagramReels />`. Nada mais é preciso — o token                │
 * │ `--animate-marquee` continua no globals.css e os clipes em             │
 * │ public/reels/ seguem versionados.                                      │
 * └────────────────────────────────────────────────────────────────────────┘
 *
 * Seção "reels" da homepage: cabeçalho centrado + marquee contínuo de vídeos
 * verticais no molde de reel do Instagram (referência enviada pelo usuário).
 * Server component puro — o marquee é CSS (`--animate-marquee` em globals.css:
 * trilha com duas cópias da fileira, translateX até -50%) e os vídeos tocam
 * sozinhos (autoplay muted). Same-origin de propósito: a CSP não tem
 * `media-src`, então só `public/` passa — embed real do Instagram não entra.
 *
 * PLACEHOLDERS: os clipes em public/reels/ são stock (Mixkit, licença livre)
 * até existirem reels gravados da marca — trocar os arquivos e este array.
 */
const REELS = [
  "/reels/reel-1.mp4",
  "/reels/reel-2.mp4",
  "/reels/reel-3.mp4",
  "/reels/reel-4.mp4",
  "/reels/reel-5.mp4",
  "/reels/reel-6.mp4",
];

const INSTAGRAM_URL = "https://www.instagram.com/sereno.brasil";

function ReelCard({ src }: { src: string }) {
  return (
    <figure className="relative aspect-[9/16] w-56 shrink-0 overflow-hidden rounded-2xl border border-noite/10 bg-noite/10 sm:w-72">
      <video
        src={src}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        className="absolute inset-0 size-full object-cover"
      />
      <ReelsIcon
        size={22}
        className="absolute right-3.5 top-3.5 text-offwhite drop-shadow-[0_1px_4px_rgba(22,39,59,0.5)]"
      />
    </figure>
  );
}

/** Uma fileira completa; `pr` = gap para a trilha duplicada fechar a conta. */
function ReelsRow() {
  return (
    <div className="flex gap-4 pr-4 sm:gap-6 sm:pr-6">
      {REELS.map((src) => (
        <ReelCard key={src} src={src} />
      ))}
    </div>
  );
}

export function InstagramReels() {
  return (
    <section aria-label="Sereno no Instagram" className="w-full py-20 sm:py-28">
      <div className="mx-auto w-full max-w-6xl px-6 text-center">
        <p className="text-xs uppercase tracking-[0.2em] text-noite/70">
          @sereno.brasil no Instagram
        </p>
        <h2 className="mt-4 text-balance font-sans text-3xl font-semibold tracking-tight text-noite sm:text-4xl">
          No rosto de quem usa.
        </h2>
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

      {/* Marquee full-bleed, decorativo por inteiro (sem texto nem foco) — o
          cabeçalho acima carrega o significado para leitores de tela. Com
          reduced-motion a fileira fica parada; hover segura a esteira. */}
      <div aria-hidden className="group mt-12 w-full overflow-hidden sm:mt-16">
        <div className="flex w-max motion-safe:animate-marquee motion-safe:group-hover:[animation-play-state:paused]">
          <ReelsRow />
          <ReelsRow />
        </div>
      </div>
    </section>
  );
}
