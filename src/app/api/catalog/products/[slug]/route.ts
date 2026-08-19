import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { getProductBySlug } from "@/server/services/catalog.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/catalog/products/[slug]
 * Detalhe público de um produto ativo com suas variações ativas. 404 se o
 * produto não existe, está inativo, ou sua categoria está inativa.
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ slug: string }> },
) {
  const { slug } = await ctx.params;
  const product = await getProductBySlug(slug);
  if (!product) {
    return fail("not_found", "Produto não encontrado.", 404);
  }
  return ok(product);
}
