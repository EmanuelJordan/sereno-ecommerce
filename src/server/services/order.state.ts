import { OrderStatus } from "@/generated/prisma/enums";

/**
 * Máquina de estados do pedido (pura — sem I/O, testável em unidade).
 *
 * Estados terminais (CANCELED, REFUNDED) não têm saída. PAYMENT_FAILED é quase
 * terminal (só limpeza → CANCELED). O caminho de pagamento (PENDING_PAYMENT → PAID)
 * tem lógica própria em order.service (baixa de estoque); esta tabela é a guarda
 * usada pelo `transitionOrder` genérico (admin, Fase 6) e pelos testes.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING_PAYMENT]: [
    OrderStatus.PAID,
    OrderStatus.PAYMENT_FAILED,
    OrderStatus.CANCELED,
  ],
  [OrderStatus.PAYMENT_FAILED]: [OrderStatus.CANCELED],
  [OrderStatus.PAID]: [
    OrderStatus.PROCESSING,
    OrderStatus.SHIPPED,
    OrderStatus.CANCELED,
    OrderStatus.REFUNDED,
  ],
  [OrderStatus.PROCESSING]: [
    OrderStatus.SHIPPED,
    OrderStatus.CANCELED,
    OrderStatus.REFUNDED,
  ],
  [OrderStatus.SHIPPED]: [
    OrderStatus.DELIVERED,
    OrderStatus.REFUNDED,
    OrderStatus.EXTRAVIADO,
  ],
  [OrderStatus.DELIVERED]: [OrderStatus.REFUNDED],
  // Extraviado no transporte (após postado): reembolsa o cliente ou, se o pacote
  // aparecer, segue para entregue. NÃO repõe estoque (a mercadoria sumiu) — a
  // distinção é tratada em order-admin.service (restock vs. estorno de dinheiro).
  [OrderStatus.EXTRAVIADO]: [OrderStatus.REFUNDED, OrderStatus.DELIVERED],
  [OrderStatus.CANCELED]: [],
  [OrderStatus.REFUNDED]: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}
