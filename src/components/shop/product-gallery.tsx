"use client";

import Image from "next/image";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Galeria da página de produto (layout de e-commerce: foto de estúdio no card
 * névoa + faixa de miniaturas). As fotos têm fundo branco chapado no arquivo —
 * o mix-blend-multiply derrete esse branco no card (branco × fundo = fundo),
 * sem reprocessar imagem. A imagem principal é o LCP: eager +
 * fetchPriority high (o `priority` do next/image foi deprecado no 16).
 * Com uma única foto a faixa de miniaturas não é renderizada.
 */
export function ProductGallery({
  images,
  alt,
  badge,
}: {
  images: string[];
  alt: string;
  badge?: string | null;
}) {
  const [ativa, setAtiva] = useState(0);
  const principal = images[ativa] ?? images[0];

  return (
    <div>
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-nevoa sm:aspect-square">
        {principal && (
          <Image
            src={principal}
            alt={alt}
            fill
            sizes="(min-width: 1024px) 52vw, 92vw"
            loading="eager"
            fetchPriority="high"
            className="object-contain p-6 mix-blend-multiply"
          />
        )}

        {badge && (
          <span className="absolute left-4 top-4 rounded-lg bg-noite px-4 py-2 text-sm font-semibold tracking-tight text-offwhite">
            {badge}
          </span>
        )}
      </div>

      {images.length > 1 && (
        <div className="mt-6 flex gap-3">
          {images.map((src, i) => (
            <button
              key={src}
              type="button"
              aria-label={`Ver imagem ${i + 1}`}
              aria-current={i === ativa}
              onClick={() => setAtiva(i)}
              className={cn(
                "relative aspect-square w-20 shrink-0 overflow-hidden rounded-lg border bg-nevoa transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60",
                i === ativa
                  ? "border-noite"
                  : "border-noite/15 hover:border-noite/40",
              )}
            >
              <Image
                src={src}
                alt=""
                fill
                sizes="80px"
                loading="lazy"
                className="object-contain p-1 mix-blend-multiply"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
