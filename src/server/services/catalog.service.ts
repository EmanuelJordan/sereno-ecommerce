import { db } from "@/server/db";

/** Filtros de listagem (chaves opcionais). Compatível com o parse do schema. */
export interface ProductQuery {
  category?: string;
  q?: string;
}

/**
 * Escapa os curingas de LIKE/ILIKE (`%`, `_`) e o próprio escape (`\`) no termo
 * de busca. O Prisma `contains` NÃO escapa — sem isto, `?q=%` casaria com tudo e
 * um termo cheio de curingas oneraria o seq scan. (Não é SQLi: o valor já é
 * parâmetro; isto só fixa a semântica do padrão. `\` é o escape padrão do Postgres.)
 */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Serviço de catálogo (leitura pública). Regras invariantes:
 *  - Só expõe produtos ATIVOS, em categorias ATIVAS, com ao menos 1 variação ATIVA.
 *  - Os DTOs nunca vazam campos internos (ex.: stockQuantity exato, categoryId):
 *    estoque sai só como `inStock` booleano.
 */

export interface ProductListItem {
  id: string;
  slug: string;
  name: string;
  featured: boolean;
  image: string | null; // primeira imagem, se houver
  category: { slug: string; name: string };
  priceCents: number; // menor preço entre as variações ativas
  compareAtPriceCents: number | null; // "de" da variação mais barata
  inStock: boolean;
}

export interface CatalogVariant {
  id: string;
  sku: string;
  name: string | null;
  color: string | null;
  size: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  inStock: boolean;
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  images: string[];
  featured: boolean;
  category: { slug: string; name: string };
  priceFromCents: number | null; // menor preço entre variações ativas
  inStock: boolean;
  variants: CatalogVariant[];
}

export async function listProducts(
  query: ProductQuery = {},
): Promise<ProductListItem[]> {
  const products = await db.product.findMany({
    where: {
      active: true,
      category: {
        active: true,
        ...(query.category ? { slug: query.category } : {}),
      },
      variants: { some: { active: true } },
      ...(query.q
        ? {
            OR: [
              { name: { contains: escapeLike(query.q), mode: "insensitive" } },
              { description: { contains: escapeLike(query.q), mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ featured: "desc" }, { name: "asc" }],
    include: {
      category: { select: { slug: true, name: true } },
      variants: {
        where: { active: true },
        select: {
          priceCents: true,
          compareAtPriceCents: true,
          stockQuantity: true,
        },
      },
    },
  });

  return products.map((p) => {
    // `some: { active: true }` garante ao menos uma variação ativa aqui.
    const cheapest = p.variants.reduce((min, v) =>
      v.priceCents < min.priceCents ? v : min,
    );
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      featured: p.featured,
      image: p.images[0] ?? null,
      category: p.category,
      priceCents: cheapest.priceCents,
      compareAtPriceCents: cheapest.compareAtPriceCents,
      inStock: p.variants.some((v) => v.stockQuantity > 0),
    };
  });
}

export async function getProductBySlug(
  slug: string,
): Promise<ProductDetail | null> {
  const product = await db.product.findFirst({
    // Mesma invariante da listagem: exige ao menos 1 variação ativa (senão o
    // produto está efetivamente fora do catálogo → 404, não uma casca vazia).
    where: {
      slug,
      active: true,
      category: { active: true },
      variants: { some: { active: true } },
    },
    include: {
      category: { select: { slug: true, name: true } },
      variants: {
        where: { active: true },
        orderBy: { position: "asc" },
        select: {
          id: true,
          sku: true,
          name: true,
          color: true,
          size: true,
          priceCents: true,
          compareAtPriceCents: true,
          stockQuantity: true,
        },
      },
    },
  });

  if (!product) return null;

  const variants: CatalogVariant[] = product.variants.map((v) => ({
    id: v.id,
    sku: v.sku,
    name: v.name,
    color: v.color,
    size: v.size,
    priceCents: v.priceCents,
    compareAtPriceCents: v.compareAtPriceCents,
    inStock: v.stockQuantity > 0,
  }));

  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    description: product.description,
    images: product.images,
    featured: product.featured,
    category: product.category,
    priceFromCents: variants.length
      ? Math.min(...product.variants.map((v) => v.priceCents))
      : null,
    inStock: product.variants.some((v) => v.stockQuantity > 0),
    variants,
  };
}
