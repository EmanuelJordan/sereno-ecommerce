import { describe, expect, it } from "vitest";
import { addBusinessDays, formatDateBR } from "@/lib/dates";
import { SHIP_SLA_BUSINESS_DAYS, computeShipDeadline } from "@/lib/logistics";

/**
 * Prazo de postagem (2 dias úteis) — cálculo puro, no fuso de São Paulo.
 * Âncoras conhecidas: 2026-01-05 = segunda, 2026-01-09 = sexta, 2026-01-10 = sábado.
 */
describe("addBusinessDays / computeShipDeadline", () => {
  it("segunda + 2 dias úteis = quarta", () => {
    const paid = new Date("2026-01-05T10:00:00-03:00");
    expect(formatDateBR(addBusinessDays(paid, 2))).toBe("07/01/2026");
  });

  it("pula o fim de semana: sexta + 2 dias úteis = terça", () => {
    const paid = new Date("2026-01-09T10:00:00-03:00");
    expect(formatDateBR(addBusinessDays(paid, 2))).toBe("13/01/2026");
  });

  it("pagamento no sábado conta a partir da segunda", () => {
    const paid = new Date("2026-01-10T10:00:00-03:00");
    expect(formatDateBR(addBusinessDays(paid, 2))).toBe("13/01/2026");
  });

  it("usa a data de São Paulo, não a UTC (pagamento tarde da noite)", () => {
    // 2026-01-06T01:00Z = 2026-01-05 22:00 em São Paulo → conta a partir de 05/01.
    const paid = new Date("2026-01-06T01:00:00Z");
    expect(formatDateBR(addBusinessDays(paid, 2))).toBe("07/01/2026");
  });

  it("computeShipDeadline usa o SLA de 2 dias úteis e cai depois do pagamento", () => {
    expect(SHIP_SLA_BUSINESS_DAYS).toBe(2);
    const paid = new Date("2026-01-05T10:00:00-03:00");
    const deadline = computeShipDeadline(paid);
    expect(deadline.getTime()).toBeGreaterThan(paid.getTime());
    expect(formatDateBR(deadline)).toBe("07/01/2026");
  });
});
