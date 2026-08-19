import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Adapter Melhor Envio (Fase 1). O client HTTP é mockado — sem rede: alimentamos
 * respostas gravadas do `calculate` e checamos a CURADORIA (mais barato →
 * econômico, mais rápido → expresso), o mapeamento (preço em string → centavos,
 * prazo), o descarte de serviços com `error` e a regra de frete grátis.
 */

vi.mock("@/server/shipping/melhorenvio/client", () => ({
  calculateShipment: vi.fn(),
  MelhorEnvioApiError: class MelhorEnvioApiError extends Error {},
}));

import { calculateShipment } from "@/server/shipping/melhorenvio/client";
import { MelhorEnvioShippingProvider } from "@/server/shipping/melhorenvio/provider";

const calc = vi.mocked(calculateShipment);

beforeEach(() => calc.mockReset());

// Correios PAC (barato/lento), Correios SEDEX (caro/rápido), Jadlog (o mais
// barato), e um serviço indisponível na rota (só `error`).
const FULL = [
  { id: 1, name: "PAC", price: "24.50", delivery_time: 6, delivery_range: { min: 5, max: 8 }, company: { id: 1, name: "Correios" } },
  { id: 2, name: "SEDEX", price: "38.90", delivery_time: 3, delivery_range: { min: 2, max: 4 }, company: { id: 1, name: "Correios" } },
  { id: 3, name: ".Package", price: "19.90", delivery_time: 7, delivery_range: { min: 6, max: 9 }, company: { id: 3, name: "Jadlog" } },
  { id: 4, name: "Loggi", error: "Serviço indisponível para o trecho." },
];

describe("MelhorEnvioShippingProvider.quote", () => {
  it("cura em econômico (mais barato) + expresso (mais rápido) e ignora `error`", async () => {
    calc.mockResolvedValue(FULL);
    const opts = await MelhorEnvioShippingProvider.quote({
      cep: "01311000",
      subtotalCents: 10000,
    });

    expect(opts.map((o) => o.method)).toEqual(["economico", "expresso"]);

    const eco = opts[0]!;
    expect(eco.priceCents).toBe(1990); // Jadlog, o mais barato
    expect(eco.label).toBe("Econômico (Jadlog)");
    expect(eco.carrier).toBe("Jadlog .Package");

    const exp = opts[1]!;
    expect(exp.priceCents).toBe(3890); // SEDEX, o mais rápido
    expect(exp.label).toBe("Expresso (Correios)");
    expect(exp.estimatedDaysMin).toBe(2);
    expect(exp.estimatedDaysMax).toBe(4);
  });

  it("monta o corpo com origem, destino, pacote e valor declarado", async () => {
    calc.mockResolvedValue(FULL);
    await MelhorEnvioShippingProvider.quote({ cep: "01311000", subtotalCents: 14990 });

    const body = calc.mock.calls[0]![0] as {
      from: { postal_code: string };
      to: { postal_code: string };
      package: Record<string, number>;
      options: { insurance_value: number };
    };
    expect(body.from.postal_code).toBe("01001000");
    expect(body.to.postal_code).toBe("01311000");
    expect(body.options.insurance_value).toBe(149.9); // subtotal em reais
    expect(body.package).toMatchObject({ height: 7, width: 20, length: 16, weight: 0.5 });
  });

  it("preço em string vira centavos e prazo usa a faixa", async () => {
    calc.mockResolvedValue([
      { id: 1, name: "PAC", price: "24.50", delivery_range: { min: 5, max: 8 }, company: { name: "Correios" } },
    ]);
    const opts = await MelhorEnvioShippingProvider.quote({ cep: "20040002", subtotalCents: 10000 });
    expect(opts).toHaveLength(1);
    expect(opts[0]!.method).toBe("economico");
    expect(opts[0]!.priceCents).toBe(2450);
    expect(opts[0]!.estimatedDaysMin).toBe(5);
    expect(opts[0]!.estimatedDaysMax).toBe(8);
  });

  it("quando o mais barato também é o mais rápido, devolve UMA opção só", async () => {
    calc.mockResolvedValue([
      { id: 1, name: "PAC", price: "10.00", delivery_range: { min: 2, max: 3 }, company: { name: "Correios" } },
      { id: 2, name: "SEDEX", price: "20.00", delivery_range: { min: 4, max: 5 }, company: { name: "Correios" } },
    ]);
    const opts = await MelhorEnvioShippingProvider.quote({ cep: "30110002", subtotalCents: 10000 });
    expect(opts.map((o) => o.method)).toEqual(["economico"]);
    expect(opts[0]!.priceCents).toBe(1000);
  });

  it("frete grátis acima de R$ 300: econômico zera, expresso continua pago", async () => {
    calc.mockResolvedValue(FULL);
    const opts = await MelhorEnvioShippingProvider.quote({ cep: "40010000", subtotalCents: 30000 });
    expect(opts[0]!.method).toBe("economico");
    expect(opts[0]!.priceCents).toBe(0);
    expect(opts[1]!.priceCents).toBe(3890);
  });

  it("resposta que não é lista → sem opções", async () => {
    calc.mockResolvedValue({ message: "erro" });
    expect(await MelhorEnvioShippingProvider.quote({ cep: "50030000", subtotalCents: 10000 })).toEqual([]);
  });

  it("todos os serviços indisponíveis (só `error`) → sem opções", async () => {
    calc.mockResolvedValue([
      { id: 1, name: "PAC", error: "x" },
      { id: 2, name: "SEDEX", error: "y" },
    ]);
    expect(await MelhorEnvioShippingProvider.quote({ cep: "60010000", subtotalCents: 10000 })).toEqual([]);
  });

  // Payload VERBATIM do sandbox (2026-08-10, origem BH → SP), com os campos
  // extras que a API manda (custom_price, packages, additional_services…) para
  // provar que o parsing tolerante ignora o ruído e cura certo.
  it("cura corretamente sobre o payload real do sandbox", async () => {
    calc.mockResolvedValue([
      { id: 1, name: "PAC", price: "25.77", custom_price: "25.77", discount: "0.00", currency: "R$", delivery_time: 7, delivery_range: { min: 6, max: 7 }, packages: [{ format: "box" }], additional_services: { receipt: false }, company: { id: 1, name: "Correios", picture: "x.png" } },
      { id: 2, name: "SEDEX", price: "37.32", delivery_time: 3, delivery_range: { min: 2, max: 3 }, company: { id: 1, name: "Correios" } },
      { id: 3, name: ".Package", price: "19.88", delivery_time: 5, delivery_range: { min: 4, max: 5 }, company: { id: 2, name: "Jadlog" } },
      { id: 4, name: ".Com", price: "18.38", delivery_time: 4, delivery_range: { min: 3, max: 4 }, company: { id: 2, name: "Jadlog" } },
      { id: 17, name: "Mini Envios", error: "Dimensões do objeto ultrapassam o limite da transportadora." },
    ]);
    const opts = await MelhorEnvioShippingProvider.quote({ cep: "01311000", subtotalCents: 15000 });

    expect(opts.map((o) => o.method)).toEqual(["economico", "expresso"]);
    expect(opts[0]).toMatchObject({
      label: "Econômico (Jadlog)",
      carrier: "Jadlog .Com",
      priceCents: 1838,
    });
    expect(opts[1]).toMatchObject({
      label: "Expresso (Correios)",
      carrier: "Correios SEDEX",
      priceCents: 3732,
      estimatedDaysMin: 2,
      estimatedDaysMax: 3,
    });
  });
});
