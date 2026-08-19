import Image from "next/image";
import Link from "next/link";

import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ProductListItem } from "@/server/services/catalog.service";

/**
 * Card de produto da vitrine. Decisões de dados (ver docs/PLANO.md):
 *  - badge "Destaque" vem de `featured` (não existe flag de pré-venda);
 *  - badge de desconto é derivado de compareAtPriceCents;
 *  - a bolinha de cor representa a LENTE, inferida pela categoria
 *    (não existe campo de cor de lente no schema).
 */

const LENTE_POR_CATEGORIA: Record<string, { dot: string; label: string }> = {
  "para-telas": {
    dot: "bg-ambar-de",
    label: "Lente laranja de bloqueio de luz azul",
  },
  "para-dormir": {
    dot: "bg-lente",
    label: "Lente vermelha de bloqueio de luz azul",
  },
};

export function ProductCard({
  product,
  imageSizes = "(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 78vw",
}: {
  product: ProductListItem;
  /** Sobrescrito pela vitrine quando a grade adaptativa amplia os cards. */
  imageSizes?: string;
}) {
  const desconto = product.compareAtPriceCents
    ? Math.round((1 - product.priceCents / product.compareAtPriceCents) * 100)
    : null;
  const lente = LENTE_POR_CATEGORIA[product.category.slug];

  return (
    <Link
      href={`/produtos/${product.slug}`}
      className="group/card block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 focus-visible:ring-offset-4 focus-visible:ring-offset-areia"
    >
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-nevoa">
        {/* Sem foto cadastrada o card fica vazio na névoa — nada de arte
            genérica fingindo ser o produto (pedido do usuário: só fotos
            reais). O multiply derrete o fundo branco chapado da foto no
            card (mesma receita da galeria da PDP). */}
        {product.image && (
          <Image
            src={product.image}
            alt={product.name}
            fill
            sizes={imageSizes}
            className="object-cover mix-blend-multiply transition-transform duration-300 group-hover/card:scale-[1.03]"
          />
        )}

        {product.featured && (
          <span className="absolute left-3 top-3 rounded-full bg-noite px-2.5 py-1 text-xs font-medium text-offwhite">
            Destaque
          </span>
        )}
        {desconto !== null && desconto > 0 && (
          <span className="absolute right-3 top-3 rounded-full bg-lente px-2.5 py-1 text-xs font-medium text-offwhite">
            -{desconto}%
          </span>
        )}
        {!product.inStock && (
          <span className="absolute inset-x-3 bottom-3 rounded-full bg-noite/80 px-2.5 py-1 text-center text-xs text-offwhite">
            Esgotado
          </span>
        )}
      </div>

      <div className="mt-3 space-y-1 px-1">
        <h3 className="font-sans text-sm font-medium text-noite">
          {product.name}
        </h3>
        <p className="text-xs text-noite/70">{product.category.name}</p>
        <p className="flex items-baseline gap-2 pt-0.5 text-sm">
          <span className="font-medium tabular-nums text-noite">
            {formatBRL(product.priceCents)}
          </span>
          {product.compareAtPriceCents !== null && (
            <s className="text-xs tabular-nums text-noite/70">
              {formatBRL(product.compareAtPriceCents)}
            </s>
          )}
        </p>
        {lente && (
          <span className="flex items-center gap-1.5 pt-1">
            <span
              aria-hidden
              className={cn("size-3 rounded-full ring-1 ring-noite/10", lente.dot)}
            />
            <span className="sr-only">{lente.label}</span>
          </span>
        )}
      </div>
    </Link>
  );
}
