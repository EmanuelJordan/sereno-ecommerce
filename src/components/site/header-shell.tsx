"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Moldura da navbar. No topo da página ela é a pill translúcida de sempre;
 * assim que a página rola, vira uma barra reta que ocupa a largura inteira do
 * cabeçalho e acompanha o scroll (`fixed`) — e volta a ser pill ao chegar de
 * novo no topo. Só a casca é client: o conteúdo continua vindo do servidor
 * (children), sem script inline (CSP estrita).
 */

/** Folga antes de "colar": evita piscar em micro-scroll e no bounce do iOS. */
const LIMIAR_PX = 24;

export function HeaderShell({ children }: { children: React.ReactNode }) {
  const [colada, setColada] = useState(false);

  useEffect(() => {
    let frame = 0;
    const ler = () => setColada(window.scrollY > LIMIAR_PX);
    // rAF em vez de chamar `ler` direto: nada de setState síncrono no effect e
    // a primeira leitura já pega a restauração de scroll do browser.
    const agendar = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(ler);
    };

    agendar();
    window.addEventListener("scroll", agendar, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", agendar);
    };
  }, []);

  return (
    <header
      id="site-header"
      data-colada={colada || undefined}
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[padding] duration-300 ease-out",
        colada ? "p-0" : "px-3 pt-3 sm:px-4 sm:pt-4",
      )}
    >
      <div
        className={cn(
          // O padding é o mesmo nos dois estados de propósito: a barra muda de
          // forma, não de altura — nada de solavanco no conteúdo ao rolar.
          "mx-auto flex border px-5 py-3 backdrop-blur-md transition-[background-color,border-color,color,border-radius,max-width,box-shadow] duration-300 ease-out sm:px-7 sm:py-3.5",
          colada
            ? "max-w-full rounded-none border-transparent border-b-noite/10 bg-offwhite/90 text-noite shadow-[0_6px_24px_rgba(22,39,59,0.07)]"
            : // 2.25rem = metade da altura da barra: com `rounded-full` (9999px)
              // a transição do raio só apareceria no fim da animação.
              "max-w-6xl rounded-[2.25rem] border-offwhite/25 bg-offwhite/10 text-offwhite hover:border-transparent hover:bg-offwhite hover:text-noite hover:shadow-[0_8px_30px_rgba(22,39,59,0.08)]",
          "focus-within:border-transparent focus-within:bg-offwhite focus-within:text-noite",
        )}
      >
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
          {children}
        </div>
      </div>
    </header>
  );
}
