import { describe, expect, it } from "vitest";
import { formatBRL, splitInstallments } from "@/lib/money";

/**
 * Teste unitário (projeto "unit") — não toca no banco. Serve também para provar
 * que o projeto unit do Vitest está de pé, separado do de integração.
 */
describe("money", () => {
  it("formata centavos como BRL", () => {
    // O Intl separa 'R$' do número com espaço não-quebrável (U+00A0/U+202F
    // conforme o ICU); normalizamos qualquer whitespace p/ o teste não quebrar.
    const brl = (cents: number) => formatBRL(cents).replace(/\s/g, " ");
    expect(brl(24990)).toBe("R$ 249,90");
    expect(brl(0)).toBe("R$ 0,00");
  });

  it("parcela sem perder centavos (resto na 1a parcela)", () => {
    const parts = splitInstallments(10000, 3);
    expect(parts).toEqual([3334, 3333, 3333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);
  });

  it("uma parcela devolve o total inteiro", () => {
    expect(splitInstallments(24900, 1)).toEqual([24900]);
  });

  it("rejeita numero de parcelas invalido", () => {
    expect(() => splitInstallments(1000, 0)).toThrow();
  });
});
