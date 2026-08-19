"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Dots de paginação do carrossel mobile. O scroll-snap faz o trabalho pesado;
 * aqui sincronizamos o dot ativo pelo item MAIS visível (argmax de
 * intersectionRatio — na faixa sm dois itens ficam simultaneamente quase
 * inteiros na tela, então threshold simples marcaria o item errado) e rolamos
 * até o item clicado. Botões de 24px (WCAG 2.5.8) com o dot visual de 8px.
 */
export function CarouselDots({
  targetId,
  count,
}: {
  targetId: string;
  count: number;
}) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const container = document.getElementById(targetId);
    if (!container) return;

    const items = Array.from(container.children);
    const ratios = new Map<Element, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          ratios.set(entry.target, entry.intersectionRatio);
        let best = 0;
        let bestRatio = -1;
        items.forEach((item, index) => {
          const ratio = ratios.get(item) ?? 0;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = index;
          }
        });
        setActive(best);
      },
      { root: container, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    for (const item of items) observer.observe(item);
    return () => observer.disconnect();
  }, [targetId]);

  function scrollToItem(index: number) {
    const container = document.getElementById(targetId);
    const item = container?.children[index];
    if (!container || !(item instanceof HTMLElement)) return;
    const padding = parseFloat(getComputedStyle(container).paddingLeft) || 0;
    const delta =
      item.getBoundingClientRect().left -
      container.getBoundingClientRect().left -
      padding;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    container.scrollTo({
      left: container.scrollLeft + delta,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }

  if (count < 2) return null;

  return (
    <div className="mt-5 flex justify-center gap-2 md:hidden">
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={`Ir ao produto ${i + 1} de ${count}`}
          aria-current={i === active}
          onClick={() => scrollToItem(i)}
          className="grid size-6 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full transition-colors duration-200",
              i === active ? "bg-noite" : "bg-noite/40",
            )}
          />
        </button>
      ))}
    </div>
  );
}
