import { cn } from "@/lib/utils";
import type { ProductListItem } from "@/server/services/catalog.service";
import { CarouselDots } from "./carousel-dots";
import { ProductCard } from "./product-card";

const CARROSSEL_ID = "carrossel-produtos";

/**
 * Vitrine de produtos em duas colunas (pedido do usuário, 05/08/2026):
 * título + óculos à esquerda, texto da pré-venda à direita. Superfície NÉVOA;
 * as fotos têm fundo branco chapado, então os cards usam bg-nevoa +
 * mix-blend-multiply (ver product-card.tsx) e o produto flutua na página.
 * O céu do hero acima termina nesta mesma névoa (hero-sky.tsx). No mobile
 * tudo empilha: título, carrossel com snap + dots, pré-venda.
 */

/** Grade da coluna esquerda por quantidade (literais completos, scanner). */
const GRADE_POR_QUANTIDADE: Record<number, string> = {
  1: "md:max-w-xs md:grid-cols-1",
};

const SIZES_POR_QUANTIDADE: Record<number, string> = {
  1: "(min-width: 768px) 320px, 78vw",
};

export function ProductCarousel({ products }: { products: ProductListItem[] }) {
  return (
    <section
      id="produtos"
      className="flex min-h-svh flex-col justify-center bg-nevoa py-20 sm:py-28"
    >
      <div className="mx-auto w-full max-w-6xl px-6">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div>
            <h2 className="text-balance font-sans text-3xl font-semibold tracking-tight text-noite sm:text-4xl">
              Óculos bloqueadores de luz azul
            </h2>

            {products.length > 0 ? (
              <>
                <div
                  id={CARROSSEL_ID}
                  className={cn(
                    "no-scrollbar -mx-6 mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-6 px-6 pb-2 md:mx-0 md:grid md:overflow-visible md:px-0 md:pb-0",
                    GRADE_POR_QUANTIDADE[products.length] ??
                      "md:grid-cols-2 md:gap-6",
                  )}
                >
                  {products.map((product) => (
                    <div
                      key={product.id}
                      className="w-[78%] shrink-0 snap-start sm:w-[55%] md:w-auto"
                    >
                      <ProductCard
                        product={product}
                        imageSizes={
                          SIZES_POR_QUANTIDADE[products.length] ??
                          "(min-width: 1024px) 300px, (min-width: 768px) 45vw, 78vw"
                        }
                      />
                    </div>
                  ))}
                </div>
                <CarouselDots targetId={CARROSSEL_ID} count={products.length} />
              </>
            ) : (
              <p className="mt-8 text-noite/70">
                Os óculos chegam em breve. Enquanto isso, conheça a ciência
                abaixo.
              </p>
            )}
          </div>

          {/* Pré-venda: copy curta e factual — sem prometer prazo de entrega,
              sem porcentagem de lente, sem número de estoque e sem tom de
              estreante ("estamos começando" passa desconfiança; pedidos do
              usuário, 05/08/2026). O cupom é real (ver prisma/seed.ts). */}
          <div className="max-w-lg">
            <h3 className="font-sans text-2xl font-semibold tracking-tight text-noite sm:text-3xl">
              Pré-venda aberta
            </h3>
            <p className="mt-4 leading-relaxed text-noite/70">
              O Poente e o Ruby estão em pré-venda, em lote limitado. Quem
              pede agora garante o seu antes de esgotar.
            </p>
            <p className="mt-3 leading-relaxed text-noite/70">
              Na primeira compra, o cupom{" "}
              <span className="whitespace-nowrap rounded-md border border-noite/20 bg-white/70 px-2 py-0.5 font-medium tracking-wide text-noite">
                BEMVINDO10
              </span>{" "}
              dá 10% de desconto.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
