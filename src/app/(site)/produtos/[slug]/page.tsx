import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { BuyBox, type OfferCompanion } from "@/components/shop/buy-box";
import { ProductGallery } from "@/components/shop/product-gallery";
import { formatBRL, splitInstallments } from "@/lib/money";
import {
  getProductBySlug,
  listProducts,
  type ProductDetail,
} from "@/server/services/catalog.service";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

// Dedupe entre generateMetadata e o corpo da página na mesma request.
const getProduct = cache(getProductBySlug);

/**
 * Página de produto (PDP) no molde de e-commerce: foto grande à esquerda,
 * painel de compra denso à direita (preço → prova → oferta → CTA de largura
 * total). O par "dia + noite" é a oferta destacada — a soma real dos dois
 * preços, sem desconto inventado, e ainda cruza o piso do frete grátis.
 */

const MAX_PARCELAS = 12;

interface Aba {
  titulo: string;
  texto?: string;
  itens?: string[];
}

/**
 * Abas abaixo do CTA. "Descrição" vem do banco; "Acompanha" e "Material" são
 * PLACEHOLDER — o schema não tem esses campos e o conteúdo real depende do
 * fornecedor. Confirmar com o cliente antes de vender e, quando o catálogo
 * crescer, mover para o banco (campo por produto no admin).
 */
function abasDoProduto(product: ProductDetail): Aba[] {
  const cor = product.variants[0]?.color;

  return [
    ...(product.description
      ? [{ titulo: "Descrição", texto: product.description }]
      : []),
    {
      titulo: "Acompanha",
      itens: [
        `1 óculos ${product.name}`,
        "Estojo rígido de proteção",
        "Flanela de microfibra para limpeza",
      ],
    },
    {
      titulo: "Material",
      itens: [
        `Armação em acetato${cor ? ` — ${cor.toLowerCase()}` : ""}`,
        "Lente com filtro de luz azul",
        "Hastes com dobradiça reforçada",
      ],
    },
  ];
}

/** A lente do outro turno: vira a oferta "par completo" no painel de compra. */
async function buscarCompanheiro(atual: ProductDetail): Promise<OfferCompanion | null> {
  const outros = await listProducts();
  const escolhido =
    outros.find(
      (p) => p.slug !== atual.slug && p.category.slug !== atual.category.slug,
    ) ?? outros.find((p) => p.slug !== atual.slug);
  if (!escolhido) return null;

  const detalhe = await getProduct(escolhido.slug);
  if (!detalhe) return null;

  const variante = detalhe.variants.find((v) => v.inStock) ?? detalhe.variants[0];
  if (!variante) return null;

  return {
    slug: detalhe.slug,
    name: detalhe.name,
    image: detalhe.images[0] ?? null,
    variantId: variante.id,
    priceCents: variante.priceCents,
    compareAtPriceCents: variante.compareAtPriceCents,
    inStock: variante.inStock,
  };
}

export async function generateMetadata(
  props: PageProps<"/produtos/[slug]">,
): Promise<Metadata> {
  const { slug } = await props.params;
  const product = await getProduct(slug);
  if (!product) return {};
  return {
    title: `${product.name} — Sereno`,
    description: product.description ?? undefined,
  };
}

export default async function ProdutoPage(props: PageProps<"/produtos/[slug]">) {
  const { slug } = await props.params;
  const product = await getProduct(slug);
  if (!product) notFound();

  const companion = await buscarCompanheiro(product);

  const principal = product.variants.find((v) => v.inStock) ?? product.variants[0];
  const precoCents = principal?.priceCents ?? product.priceFromCents ?? 0;
  const deCents = principal?.compareAtPriceCents ?? null;
  const economia =
    deCents !== null ? Math.round((1 - precoCents / deCents) * 100) : null;
  const parcela = splitInstallments(precoCents, MAX_PARCELAS)[1] ?? precoCents;

  return (
    <>
      {/* Faixa escura: a navbar pill translúcida precisa de fundo escuro. */}
      <section className="bg-noite px-6 pb-5 pt-28 sm:pt-32">
        <nav
          aria-label="Você está em"
          className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 text-sm text-offwhite/50"
        >
          <Link
            href="/"
            className="rounded transition-colors duration-200 hover:text-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offwhite/60"
          >
            Início
          </Link>
          <span aria-hidden>›</span>
          <Link
            href="/produtos"
            className="rounded transition-colors duration-200 hover:text-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offwhite/60"
          >
            Óculos
          </Link>
          <span aria-hidden>›</span>
          <Link
            href={`/produtos?categoria=${product.category.slug}`}
            className="rounded transition-colors duration-200 hover:text-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offwhite/60"
          >
            {product.category.name}
          </Link>
          <span aria-hidden>›</span>
          <span className="text-offwhite/80">{product.name}</span>
        </nav>
      </section>

      <section className="bg-white px-6 py-10 sm:py-14">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
          <ProductGallery
            images={product.images}
            alt={product.name}
            badge={product.featured ? "Destaque" : null}
          />

          <div className="lg:pt-2">
            <p className="text-sm text-noite/60">
              <span className="font-medium text-noite/80">
                {product.inStock ? "Em estoque" : "Fora de estoque"}
              </span>
              {" · "}
              enviamos para todo o Brasil
            </p>

            <h1 className="mt-2 text-balance font-sans text-3xl font-semibold leading-tight tracking-tight text-noite sm:text-4xl">
              {product.name}
            </h1>

            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-3xl font-semibold tabular-nums tracking-tight text-noite">
                {formatBRL(precoCents)}
              </span>
              {deCents !== null && (
                <s className="text-lg tabular-nums text-noite/45">
                  {formatBRL(deCents)}
                </s>
              )}
              {economia !== null && economia > 0 && (
                <span className="rounded-md bg-ambar-de/25 px-2 py-1 text-sm font-medium text-noite">
                  Economize {economia}%
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm text-noite/60">
              ou até {MAX_PARCELAS}x de{" "}
              <span className="tabular-nums">{formatBRL(parcela)}</span> sem juros
            </p>

            <p className="mt-5 max-w-prose text-sm leading-relaxed text-noite/70">
              Enviamos para todo o Brasil com{" "}
              <strong className="font-medium text-noite">
                frete PAC grátis acima de R$ 300
              </strong>
              . O prazo exato é calculado pelo seu CEP no checkout, e o pagamento
              pode ser em PIX, boleto ou cartão.
            </p>

            {companion && (
              <div className="my-7 flex items-center gap-4">
                <span className="h-px flex-1 bg-noite/15" />
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-noite/70">
                  Aproveite o frete grátis
                </span>
                <span className="h-px flex-1 bg-noite/15" />
              </div>
            )}

            <BuyBox
              product={{ name: product.name, image: product.images[0] ?? null }}
              variants={product.variants}
              companion={companion}
            />

            {/* Abas: <details> nativo — sem JS, sem script inline (CSP). */}
            <div className="mt-8 divide-y divide-noite/15 border-y border-noite/15">
              {abasDoProduto(product).map((aba) => (
                <details key={aba.titulo} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-sm font-medium text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 [&::-webkit-details-marker]:hidden">
                    {aba.titulo}
                    {/* "+" que vira "−" ao abrir: a barra vertical gira 90°. */}
                    <span aria-hidden className="relative grid size-4 shrink-0 place-items-center">
                      <span className="absolute h-px w-4 bg-noite" />
                      <span className="absolute h-4 w-px bg-noite transition-transform duration-200 group-open:rotate-90" />
                    </span>
                  </summary>
                  <div className="pb-5 text-sm leading-relaxed text-noite/70">
                    {aba.texto && <p className="max-w-prose">{aba.texto}</p>}
                    {aba.itens && (
                      <ul className="space-y-1.5">
                        {aba.itens.map((item) => (
                          <li key={item} className="flex gap-2">
                            <span aria-hidden className="text-noite/40">
                              ·
                            </span>
                            {item}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
