import { after } from "next/server";
import { isTest } from "@/env";
import { logger } from "@/server/observability/logger";

/**
 * Agenda trabalho para DEPOIS da resposta ser enviada (`after()` do Next 16).
 *
 * - Em teste: no-op — as suítes disparam a fase B explicitamente
 *   (`processPendingPaymentEvents`), mantendo o processamento determinístico.
 * - Fora do request scope do Next (`after()` lança): degrada para promise
 *   solta — melhor executar do que perder o trabalho.
 *
 * Quem chama DEVE garantir que a tarefa é re-executável por um backstop (ex.:
 * sweep) — `after()` não sobrevive a queda do processo.
 */
export function runAfterResponse(task: () => Promise<unknown>): void {
  if (isTest) return;
  const run = () =>
    task().catch((err) => {
      logger.error({ err }, "after-response: tarefa pós-resposta falhou");
    });
  try {
    after(run);
  } catch {
    void run();
  }
}
