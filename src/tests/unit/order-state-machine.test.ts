import { describe, expect, it } from "vitest";
import { OrderStatus } from "@/generated/prisma/enums";
import { ORDER_TRANSITIONS, canTransition } from "@/server/services/order.state";

/**
 * Máquina de estados do pedido (Fase 5) — pura, sem banco.
 */
describe("máquina de estados do pedido", () => {
  it("permite o fluxo feliz completo", () => {
    expect(canTransition(OrderStatus.PENDING_PAYMENT, OrderStatus.PAID)).toBe(true);
    expect(canTransition(OrderStatus.PAID, OrderStatus.PROCESSING)).toBe(true);
    expect(canTransition(OrderStatus.PROCESSING, OrderStatus.SHIPPED)).toBe(true);
    expect(canTransition(OrderStatus.SHIPPED, OrderStatus.DELIVERED)).toBe(true);
  });

  it("permite falha de pagamento e cancelamento a partir de pendente", () => {
    expect(
      canTransition(OrderStatus.PENDING_PAYMENT, OrderStatus.PAYMENT_FAILED),
    ).toBe(true);
    expect(canTransition(OrderStatus.PENDING_PAYMENT, OrderStatus.CANCELED)).toBe(
      true,
    );
  });

  it("permite reembolso/cancelamento de um pedido pago", () => {
    expect(canTransition(OrderStatus.PAID, OrderStatus.REFUNDED)).toBe(true);
    expect(canTransition(OrderStatus.PAID, OrderStatus.CANCELED)).toBe(true);
  });

  it("rejeita pular o pagamento", () => {
    expect(canTransition(OrderStatus.PENDING_PAYMENT, OrderStatus.SHIPPED)).toBe(
      false,
    );
    expect(canTransition(OrderStatus.PENDING_PAYMENT, OrderStatus.DELIVERED)).toBe(
      false,
    );
  });

  it("rejeita reverter estados", () => {
    expect(canTransition(OrderStatus.PAID, OrderStatus.PENDING_PAYMENT)).toBe(
      false,
    );
    expect(canTransition(OrderStatus.DELIVERED, OrderStatus.SHIPPED)).toBe(false);
  });

  it("estados terminais não têm saída", () => {
    expect(ORDER_TRANSITIONS[OrderStatus.CANCELED]).toEqual([]);
    expect(ORDER_TRANSITIONS[OrderStatus.REFUNDED]).toEqual([]);
    expect(canTransition(OrderStatus.CANCELED, OrderStatus.PAID)).toBe(false);
    expect(canTransition(OrderStatus.REFUNDED, OrderStatus.PAID)).toBe(false);
  });
});

describe("status extraviado (logística)", () => {
  it("permite marcar extraviado a partir de postado", () => {
    expect(canTransition(OrderStatus.SHIPPED, OrderStatus.EXTRAVIADO)).toBe(true);
  });

  it("permite estornar ou entregar um pedido extraviado", () => {
    expect(canTransition(OrderStatus.EXTRAVIADO, OrderStatus.REFUNDED)).toBe(true);
    expect(canTransition(OrderStatus.EXTRAVIADO, OrderStatus.DELIVERED)).toBe(true);
  });

  it("não permite extraviar antes de postar", () => {
    expect(canTransition(OrderStatus.PAID, OrderStatus.EXTRAVIADO)).toBe(false);
    expect(canTransition(OrderStatus.PROCESSING, OrderStatus.EXTRAVIADO)).toBe(
      false,
    );
  });
});
