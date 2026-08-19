import { PaymentStatus } from "@/generated/prisma/enums";

/**
 * Mapa de status/eventos Appmax → `PaymentStatus` (a integração Appmax/§11.3).
 * Três vocabulários na Appmax: status da API em pt-BR, eventos de webhook em
 * inglês, e nomes do painel (que não nos interessam).
 */

/**
 * Status do pedido na API (`GET /v1/orders/{id}` — a fonte de verdade).
 *  - `PaymentStatus` → transição candidata.
 *  - `null` → status conhecido SEM transição automática (chargeback etc.).
 *  - ausente do mapa (undefined) → status desconhecido: logar e não transicionar.
 *
 * ⚠ `autorizado` ≠ pago (antifraude em andamento) — NUNCA `PAID` (§7.4).
 * ⚠ `cancelado` cobre QR expirado, cartão recusado e pedido sem transação; o
 *   refino FAILED×EXPIRED vem do evento gatilho (ver provider).
 */
const ORDER_STATUS_MAP: Record<string, PaymentStatus | null> = {
  pendente: PaymentStatus.PENDING,
  // Fora da doc de status, mas real: exemplo de boleto em webhooks.md usa
  // `status: "aguardando_pagamento"`.
  aguardando_pagamento: PaymentStatus.PENDING,
  autorizado: PaymentStatus.PENDING,
  aprovado: PaymentStatus.PAID,
  integrado: PaymentStatus.PAID,
  pendente_integracao: PaymentStatus.PAID,
  cancelado: PaymentStatus.FAILED,
  recusado_por_risco: PaymentStatus.FAILED,
  estornado: PaymentStatus.REFUNDED,
  pendente_integracao_em_analise: null,
  // Chargebacks: pedido pago nunca regride automaticamente (regra do projeto);
  // o evento fica registrado e a modelagem de `needsAttention` é etapa própria.
  chargeback_em_tratativa: null,
  chargeback_em_disputa: null,
  chargeback_perdido: null,
  chargeback_vencido: null,
};

/** undefined = status que não conhecemos (logar; nunca transicionar). */
export function mapAppmaxOrderStatus(
  status: unknown,
): PaymentStatus | null | undefined {
  if (typeof status !== "string") return undefined;
  return ORDER_STATUS_MAP[status];
}

/**
 * Evento de webhook → status CANDIDATO (gatilho, nunca verdade — §11.4).
 * Não há evento único canônico de "pago": os três primeiros são idempotentes.
 *  - `null` → evento assinado só para rastro (autorizado/chargeback): nunca
 *    transiciona e nem gasta quota em reconsulta.
 */
export const APPMAX_EVENT_CANDIDATE: Record<string, PaymentStatus | null> = {
  order_approved: PaymentStatus.PAID,
  order_paid: PaymentStatus.PAID,
  order_paid_by_pix: PaymentStatus.PAID,
  order_pix_expired: PaymentStatus.EXPIRED,
  order_billet_overdue: PaymentStatus.EXPIRED,
  payment_not_authorized: PaymentStatus.FAILED,
  // Recusa tardia do antifraude (não consta da doc técnica; existe no painel).
  payment_not_authorized_with_delay: PaymentStatus.FAILED,
  order_refused_by_risk: PaymentStatus.FAILED,
  order_refund: PaymentStatus.REFUNDED,
  order_partial_refund: PaymentStatus.REFUNDED,
  order_chargeback_in_treatment: null,
  order_charge_back_gain: null,
  order_authorized: null,
  order_authorized_with_delay: null,
  payment_authorized_with_delay: null,
};

/** O evento exige reconsulta na API? (falso p/ rastro e desconhecidos — quota.) */
export function eventRequiresConfirmation(event: string): boolean {
  const candidate = APPMAX_EVENT_CANDIDATE[event];
  return candidate !== undefined && candidate !== null;
}
