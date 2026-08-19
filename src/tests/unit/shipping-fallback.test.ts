import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "@/server/services/errors";

/**
 * Resiliência do frete: com um carrier real ativo, uma falha (exceção) ou uma
 * resposta vazia NÃO derruba o funil — a cotação cai na TABELA (mock). O registry
 * é mockado para injetar um provider "carrier" controlável.
 */

vi.mock("@/server/shipping/registry", () => ({
  getShippingProvider: vi.fn(),
}));

import { MockShippingProvider } from "@/server/shipping/mock/provider";
import { getShippingProvider } from "@/server/shipping/registry";
import { quoteShipping } from "@/server/shipping/service";
import type { ShippingOption, ShippingProvider } from "@/server/shipping/types";

const getProvider = vi.mocked(getShippingProvider);

beforeEach(() => getProvider.mockReset());

function carrier(quote: ShippingProvider["quote"]): ShippingProvider {
  return { name: "melhorenvio", quote };
}

async function errCode(fn: () => Promise<unknown>): Promise<string | null> {
  return fn().then(
    () => null,
    (err) => {
      if (err instanceof ServiceError) return err.code;
      throw err;
    },
  );
}

describe("quoteShipping — fallback do carrier para a tabela", () => {
  it("carrier lança → usa a tabela (mock)", async () => {
    getProvider.mockReturnValue(
      carrier(async () => {
        throw new Error("timeout");
      }),
    );
    const opts = await quoteShipping({ cep: "01311000", subtotalCents: 10000 });
    expect(opts.map((o) => o.method)).toEqual(["pac", "sedex"]);
  });

  it("carrier devolve lista vazia → usa a tabela (mock)", async () => {
    getProvider.mockReturnValue(carrier(async () => []));
    const opts = await quoteShipping({ cep: "01311000", subtotalCents: 10000 });
    expect(opts.map((o) => o.method)).toEqual(["pac", "sedex"]);
  });

  it("carrier devolve opções → usa as do carrier (sem fallback)", async () => {
    const carrierOpts: ShippingOption[] = [
      {
        method: "economico",
        label: "Econômico (Correios)",
        carrier: "Correios PAC",
        priceCents: 1990,
        estimatedDaysMin: 5,
        estimatedDaysMax: 8,
      },
    ];
    getProvider.mockReturnValue(carrier(async () => carrierOpts));
    const opts = await quoteShipping({ cep: "01311000", subtotalCents: 10000 });
    expect(opts).toEqual(carrierOpts);
  });

  it("mock ativo não tem fallback: devolve a própria tabela", async () => {
    getProvider.mockReturnValue(MockShippingProvider);
    const opts = await quoteShipping({ cep: "01311000", subtotalCents: 10000 });
    expect(opts.map((o) => o.method)).toEqual(["pac", "sedex"]);
  });

  it("CEP inválido → invalid_cep antes de qualquer provider", async () => {
    getProvider.mockReturnValue(MockShippingProvider);
    expect(await errCode(() => quoteShipping({ cep: "12", subtotalCents: 0 }))).toBe(
      "invalid_cep",
    );
  });
});
