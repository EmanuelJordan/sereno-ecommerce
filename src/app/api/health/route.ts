import { checkDatabase } from "@/server/health";
import { ok, fail } from "@/lib/api-response";

// Health check nunca deve ser cacheado.
export const dynamic = "force-dynamic";

export async function GET() {
  const dbUp = await checkDatabase();
  if (!dbUp) {
    return fail("db_down", "Banco de dados indisponível", 503);
  }
  return ok({ db: "up", time: new Date().toISOString() });
}
