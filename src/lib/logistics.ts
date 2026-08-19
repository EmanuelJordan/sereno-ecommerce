import { addBusinessDays } from "@/lib/dates";

/**
 * Regra de SLA de postagem (Fase de logística). Fonte única do "prazo para
 * postar": usado tanto para GRAVAR o `shipDeadlineAt` do pedido na confirmação
 * de pagamento quanto no texto de "próximos passos" do e-mail do cliente — assim
 * o número nunca diverge entre o painel e a comunicação.
 */
export const SHIP_SLA_BUSINESS_DAYS = 2;

/**
 * Prazo máximo para postar um pedido, a partir do instante do pagamento
 * confirmado. Fim do 2º dia útil (horário de Brasília) — dá o dia inteiro ao
 * responsável pela logística.
 */
export function computeShipDeadline(paidAt: Date): Date {
  return addBusinessDays(paidAt, SHIP_SLA_BUSINESS_DAYS);
}
