import type { Metadata } from "next";
import Link from "next/link";

import { ProductCard } from "@/components/site/product-card";
import { cn } from "@/lib/utils";
import { listProducts } from "@/server/services/catalog.service";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

/**
 * Listagem do catálogo. Filtros 100% server-rendered: as pills de categoria são
 * links e a busca é um <form method="GET"> — zero JS de cliente nesta página.
 * A faixa escura do topo existe para a navbar pill translúcida (intocável,
 * texto claro) permanecer legível — as páginas se adaptam à navbar.
 */

const FILTROS = [
  { label: "Todos", categoria: null },
  { label: "Para telas", categoria: "para-telas" },
  { label: "Para dormir", categoria: "para-dormir" },
];

const TITULOS: Record<string, string> = {
  "para-telas": "Óculos para telas",
  "para-dormir": "Óculos para dormir",
};

function hrefFiltro(categoria: string | null, q: string | undefined): string {
  const params = new URLSearchParams();
  if (categoria) params.set("categoria", categoria);
  if (q) params.set("q", q);
  const qs = params.toString();
  return qs ? `/produtos?${qs}` : "/produtos";
}

export async function generateMetadata(
  props: PageProps<"/produtos">,
): Promise<Metadata> {
  const sp = await props.searchParams;
  const categoria = typeof sp.categoria === "string" ? sp.categoria : null;
  const titulo = (categoria && TITULOS[categoria]) ?? "Todos os óculos";
  return {
    title: `${titulo} — Sereno`,
    description:
      "Óculos bloqueadores de luz azul: lente laranja para o dia de telas, lente vermelha para a noite de sono.",
  };
}

export default async function ProdutosPage(props: PageProps<"/produtos">) {
  const sp = await props.searchParams;
  const categoria = typeof sp.categoria === "string" ? sp.categoria : undefined;
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.trim().slice(0, 80) : undefined;

  const products = await listProducts({ category: categoria, q });
  const titulo = (categoria && TITULOS[categoria]) ?? "Todos os óculos";

  return (
    <>
      {/* Faixa escura: dá contraste à navbar translúcida e abre a página. */}
      <section className="bg-noite px-6 pb-14 pt-32 sm:pb-16 sm:pt-36">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-balance font-sans text-3xl font-semibold tracking-tight text-offwhite sm:text-4xl">
            {titulo}
          </h1>
          <p className="mt-3 max-w-lg text-offwhite/70">
            Uma lente para o dia de telas, outra para a noite de sono — a medida
            certa de bloqueio para cada hora.
          </p>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <nav aria-label="Categorias" className="flex flex-wrap gap-2">
              {FILTROS.map((f) => {
                const ativo = (categoria ?? null) === f.categoria;
                return (
                  <Link
                    key={f.label}
                    href={hrefFiltro(f.categoria, q)}
                    aria-current={ativo ? "page" : undefined}
                    className={cn(
                      "rounded-full border px-4 py-2 text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60",
                      ativo
                        ? "border-noite bg-noite text-offwhite"
                        : "border-noite/20 text-noite hover:border-noite/50",
                    )}
                  >
                    {f.label}
                  </Link>
                );
              })}
            </nav>

            <form method="GET" action="/produtos" className="flex gap-2">
              {categoria && <input type="hidden" name="categoria" value={categoria} />}
              <input
                type="search"
                name="q"
                defaultValue={q}
                placeholder="Buscar óculos…"
                maxLength={80}
                className="w-44 rounded-full border border-noite/20 bg-offwhite px-4 py-2 text-sm text-noite placeholder:text-noite/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 sm:w-56"
              />
              <button
                type="submit"
                className="rounded-full border border-noite/20 px-4 py-2 text-sm text-noite transition-colors duration-200 hover:border-noite/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
              >
                Buscar
              </button>
            </form>
          </div>

          {products.length > 0 ? (
            <div className="mt-10 grid grid-cols-1 gap-x-4 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <div className="mt-16 text-center">
              <p className="text-noite/70">
                Nenhum óculos encontrado{q ? ` para “${q}”` : ""}.
              </p>
              <Link
                href="/produtos"
                className="mt-3 inline-block rounded text-sm font-medium text-noite underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
              >
                Limpar filtros
              </Link>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
