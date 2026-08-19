import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api-response";
import { productQuerySchema } from "@/server/services/catalog.schemas";
import { listProducts } from "@/server/services/catalog.service";

// Lê query params do request → sempre dinâmico (nunca prerenderizar).
export const dynamic = "force-dynamic";

/**
 * GET /api/catalog/products[?category=<slug>&q=<termo>]
 * Lista pública de produtos ativos (categoria ativa, ao menos 1 variação ativa).
 */
export async function GET(req: NextRequest) {
  const parsed = productQuerySchema.safeParse(
    Object.fromEntries(req.nextUrl.searchParams),
  );
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return fail("validation_error", first?.message ?? "Parâmetros inválidos.", 422);
  }

  const products = await listProducts(parsed.data);
  return ok({ products });
}
