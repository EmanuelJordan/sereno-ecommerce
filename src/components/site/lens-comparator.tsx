"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { ArrowRightIcon, MoonIcon, SunIcon } from "./icons";

/**
 * Comparador before/after das lentes: as fotos reais dos dois óculos
 * sobrepostas; a camada de cima (Blueblocker Poente, lente laranja) é
 * recortada com clip-path até --pos. As fotos do fornecedor têm ângulos
 * parecidos mas NÃO idênticos — o divisor compara as duas lentes, sem
 * promessa de armação coincidindo pixel a pixel. Os rótulos vivem DENTRO da
 * sua camada, acima de cada lente — o divisor corta texto e lente juntos,
 * como na referência do usuário. Arrastar para a direita revela a laranja;
 * para a esquerda, a vermelha (Ruby).
 *
 * A posição vive na CSS var --pos e é aplicada direto no DOM via refs +
 * requestAnimationFrame — sem setState por frame. Pointer Events unificam
 * mouse e touch; o root usa touch-pan-y para o arrasto horizontal chegar ao
 * JS sem matar o scroll vertical da página. No touch, o divisor só se move
 * em arrasto real ou tap (pointerup sem movimento) — um scroll que começa
 * sobre o quadro não teleporta a posição. Teclado via role="slider".
 */

const TECLADO_PASSO = 5;

// Arrastar o divisor até uma ponta e SOLTAR abre a página do óculos daquele lado
// (pedido do usuário). Só arrasto conta — clique/tap simples nunca navega, para
// não sequestrar quem só compara. A faixa é generosa: o pointer capture leva o
// arrasto "até o fim" a 100%/0% naturalmente, então soltar na beirada basta.
const PONTA_PCT = 8;
const HREF_POENTE = "/produtos/blue-blocker-poente";
const HREF_RUBY = "/produtos/blue-blocker-ruby";

function clamp(value: number) {
  return Math.min(100, Math.max(0, value));
}

/** Qual óculos a posição revela por completo numa ponta — null fora delas. */
function pontaEm(pos: number): "poente" | "ruby" | null {
  if (pos >= 100 - PONTA_PCT) return "poente";
  if (pos <= PONTA_PCT) return "ruby";
  return null;
}

export function LensComparator() {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const posRef = useRef(50);
  const frameRef = useRef<number | null>(null);
  const dragRef = useRef<{ id: number; moved: boolean } | null>(null);

  // Dica "solte para abrir" nas pontas. Estado só muda ao cruzar a beirada (o
  // dicaRef evita setState por frame, no espírito do resto do componente). Ao
  // sair da ponta só apaga (mantém `lado`), para o texto não piscar no fade.
  const [dica, setDica] = useState<{ lado: "poente" | "ruby"; visivel: boolean }>(
    { lado: "poente", visivel: false },
  );
  const dicaRef = useRef<"poente" | "ruby" | null>(null);

  function syncDica(next: "poente" | "ruby" | null) {
    if (dicaRef.current === next) return;
    dicaRef.current = next;
    setDica((prev) =>
      next ? { lado: next, visivel: true } : { ...prev, visivel: false },
    );
  }

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  function applyPos(next: number) {
    posRef.current = clamp(next);
    // Dica só durante arrasto de ponteiro: no teclado dragRef é null, então
    // End/Home revelam a lente sem virar navegação — o slider segue comparador.
    syncDica(dragRef.current ? pontaEm(posRef.current) : null);
    if (frameRef.current !== null) return; // já há um flush agendado
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const root = rootRef.current;
      const handle = handleRef.current;
      if (!root || !handle) return;
      const pos = Math.round(posRef.current);
      root.style.setProperty("--pos", `${posRef.current}%`);
      handle.setAttribute("aria-valuenow", String(pos));
      handle.setAttribute("aria-valuetext", `${pos}% lente laranja`);
    });
  }

  function posFromClientX(clientX: number) {
    const root = rootRef.current;
    if (!root) return posRef.current;
    const rect = root.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * 100;
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    rootRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { id: event.pointerId, moved: false };
    // Mouse: clique em qualquer ponto pula na hora. Touch espera arrasto/tap
    // real — senão todo scroll que encosta no quadro moveria o divisor.
    if (event.pointerType === "mouse") applyPos(posFromClientX(event.clientX));
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!rootRef.current?.hasPointerCapture(event.pointerId)) return;
    if (dragRef.current?.id === event.pointerId) dragRef.current.moved = true;
    applyPos(posFromClientX(event.clientX));
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    // Tap (toque sem movimento): pula para o ponto tocado.
    if (
      drag &&
      drag.id === event.pointerId &&
      !drag.moved &&
      event.pointerType !== "mouse"
    ) {
      applyPos(posFromClientX(event.clientX));
    }
    // Soltou depois de arrastar até uma ponta: abre o óculos daquele lado.
    const destino = drag?.moved ? pontaEm(posRef.current) : null;
    syncDica(null);
    if (destino) router.push(destino === "poente" ? HREF_POENTE : HREF_RUBY);
  }

  function onPointerCancel() {
    // Browser assumiu o gesto (ex.: scroll vertical) — não move o divisor.
    dragRef.current = null;
    syncDica(null);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    let next: number | null = null;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowUp":
        next = posRef.current + TECLADO_PASSO;
        break;
      case "ArrowLeft":
      case "ArrowDown":
        next = posRef.current - TECLADO_PASSO;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 100;
        break;
    }
    if (next === null) return;
    event.preventDefault();
    applyPos(next);
  }

  return (
    <div
      ref={rootRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className="relative aspect-[4/3] cursor-grab touch-pan-y select-none overflow-hidden rounded-3xl active:cursor-grabbing"
      style={{ "--pos": "50%" } as React.CSSProperties}
    >
      {/* Camada base: Blueblocker Ruby (vermelha), visível à direita do divisor */}
      <div aria-hidden className="absolute inset-0 bg-white">
        <Image
          src="/produtos/blue-blocker-ruby.jpg"
          alt=""
          fill
          sizes="(min-width: 1024px) 640px, 100vw"
          // No mobile o quadro é baixo e o rótulo encostava na armação: o
          // padding-top desce e encolhe a foto só ali (igual nas 2 camadas).
          className="object-contain max-sm:pt-12"
        />
        <Rotulo lado="direita" icone={<MoonIcon size={18} className="text-lente" />}>
          Lente vermelha
          <br />
          para a noite
        </Rotulo>
      </div>

      {/* Camada de cima: Blueblocker Poente (laranja), recortada da esquerda
          até --pos. bg-white também aqui: com object-contain a foto não cobre
          as bordas do quadro, e sem fundo a camada de baixo vazaria nas
          margens. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-white"
        style={{ clipPath: "inset(0 calc(100% - var(--pos)) 0 0)" }}
      >
        <Image
          src="/produtos/blue-blocker-poente.jpg"
          alt=""
          fill
          sizes="(min-width: 1024px) 640px, 100vw"
          // No mobile o quadro é baixo e o rótulo encostava na armação: o
          // padding-top desce e encolhe a foto só ali (igual nas 2 camadas).
          className="object-contain max-sm:pt-12"
        />
        <Rotulo lado="esquerda" icone={<SunIcon size={18} className="text-ambar-de" />}>
          Lente laranja
          <br />
          para o dia
        </Rotulo>
      </div>

      {/* Linha divisória na cor do fundo (pedido do usuário, 05/08/2026):
          invisível fora dos óculos, aparece como um corte claro ao cruzar
          as lentes. O quadro perdeu a borda-retângulo no mesmo pedido. */}
      <div
        aria-hidden
        className="absolute inset-y-0 w-px -translate-x-1/2 bg-white"
        style={{ left: "var(--pos)" }}
      />

      {/* Handle arrastável e focável */}
      <div
        ref={handleRef}
        role="slider"
        tabIndex={0}
        aria-label="Comparar lentes: para a direita revela a laranja do dia, para a esquerda a vermelha da noite"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={50}
        aria-valuetext="50% lente laranja"
        onKeyDown={onKeyDown}
        className="absolute top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full bg-offwhite text-noite/60 shadow-[0_8px_24px_rgba(22,39,59,0.25)] ring-1 ring-noite/10 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente"
        style={{ left: "var(--pos)" }}
      >
        <span aria-hidden className="flex items-center gap-[3px]">
          <span className="h-3.5 w-px bg-current" />
          <span className="h-3.5 w-px bg-current" />
          <span className="h-3.5 w-px bg-current" />
        </span>
      </div>

      {/* Dica de arrasto: ao chegar numa ponta avisa que soltar abre o óculos
          daquele lado; some ao voltar para o centro. Enhancement só de ponteiro
          (aria-hidden) — os dois modelos já têm caminho próprio no carrossel/nav.
          O texto guarda o último lado para não trocar durante o fade de saída. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-4 flex justify-center transition-opacity duration-200 motion-reduce:transition-none",
          dica.visivel ? "opacity-100" : "opacity-0",
        )}
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-noite/90 px-4 py-2 text-xs font-medium text-offwhite shadow-[0_8px_24px_rgba(22,39,59,0.25)] backdrop-blur-sm">
          {dica.lado === "ruby" ? (
            <>
              <ArrowRightIcon size={15} className="rotate-180" />
              Ver a Ruby
            </>
          ) : (
            <>
              Ver a Poente
              <ArrowRightIcon size={15} />
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * Rótulo de uma camada, centrado sobre a lente do seu lado (25% / 75% da
 * largura). Fica dentro da camada de propósito: o clip-path corta o texto
 * junto com a foto quando o divisor passa por cima.
 */
function Rotulo({
  lado,
  icone,
  children,
}: {
  lado: "esquerda" | "direita";
  icone: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "absolute top-4 flex -translate-x-1/2 flex-col items-center gap-1.5 text-center text-xs leading-snug text-noite/80 sm:top-6 sm:text-sm",
        lado === "esquerda" ? "left-1/4" : "left-3/4",
      )}
    >
      {icone}
      <span className="whitespace-nowrap">{children}</span>
    </span>
  );
}
