import { describe, expect, it } from "vitest";
import { MockShippingProvider } from "@/server/shipping/mock/provider";
import { ServiceError } from "@/server/services/errors";
import {
  quoteShipping,
  resolveShippingOption,
} from "@/server/shipping/service";

/**
 * Cotação de frete (Fase 7): o mock é DETERMINÍSTICO por CEP. Sudeste (0–3) é o
 * tier mais barato/rápido; Nordeste/Norte (4–6) o mais caro. PAC fica grátis acima
 * de R$ 300; SEDEX sempre cobra. CEP inválido → erro/sem opções.
 */

async function optByMethod(cep: string, subtotalCents: number) {
  const opts = await MockShippingProvider.quote({ cep, subtotalCents });
  return Object.fromEntries(opts.map((o) => [o.method, o]));
}

describe("MockShippingProvider.quote", () => {
  it("sudeste (CEP 0…): PAC 1990 / SEDEX 3490", async () => {
    const o = await optByMethod("01311000", 10000);
    expect(o.pac!.priceCents).toBe(1990);
    expect(o.sedex!.priceCents).toBe(3490);
    expect(o.pac!.carrier).toBe("Correios");
    expect(o.pac!.estimatedDaysMax).toBeGreaterThanOrEqual(o.pac!.estimatedDaysMin);
  });

  it("nordeste (CEP 4…) é mais caro que sudeste", async () => {
    const sudeste = await optByMethod("01311000", 10000);
    const nordeste = await optByMethod("40000000", 10000);
    expect(nordeste.pac!.priceCents).toBeGreaterThan(sudeste.pac!.priceCents);
    expect(nordeste.sedex!.priceCents).toBeGreaterThan(sudeste.sedex!.priceCents);
  });

  it("sul/centro-oeste (CEP 8…) é um tier intermediário", async () => {
    const o = await optByMethod("80000000", 10000);
    expect(o.pac!.priceCents).toBe(2990);
    expect(o.sedex!.priceCents).toBe(4990);
  });

  it("PAC grátis acima de R$ 300; SEDEX continua cobrando", async () => {
    const o = await optByMethod("01311000", 30000);
    expect(o.pac!.priceCents).toBe(0);
    expect(o.sedex!.priceCents).toBe(3490);
  });

  it("CEP inválido → sem opções", async () => {
    expect(await MockShippingProvider.quote({ cep: "123", subtotalCents: 10000 })).toEqual([]);
  });
});

function errCode(fn: () => Promise<unknown>): Promise<string | null> {
  return fn().then(
    () => null,
    (err) => {
      if (err instanceof ServiceError) return err.code;
      throw err;
    },
  );
}

describe("shipping.service", () => {
  it("quoteShipping devolve as opções para um CEP válido", async () => {
    const opts = await quoteShipping({ cep: "01311000", subtotalCents: 10000 });
    expect(opts.map((o) => o.method)).toEqual(["pac", "sedex"]);
  });

  it("CEP inválido → invalid_cep", async () => {
    expect(await errCode(() => quoteShipping({ cep: "12", subtotalCents: 0 }))).toBe(
      "invalid_cep",
    );
  });

  it("resolveShippingOption devolve o método pedido", async () => {
    const opt = await resolveShippingOption({
      cep: "01311000",
      subtotalCents: 10000,
      method: "sedex",
    });
    expect(opt.method).toBe("sedex");
    expect(opt.priceCents).toBe(3490);
  });

  it("método inexistente → shipping_method_unavailable", async () => {
    expect(
      await errCode(() =>
        resolveShippingOption({ cep: "01311000", subtotalCents: 10000, method: "drone" }),
      ),
    ).toBe("shipping_method_unavailable");
  });
});
