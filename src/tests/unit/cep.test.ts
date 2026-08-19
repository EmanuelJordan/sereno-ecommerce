import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupCep } from "@/server/address/cep.service";

/**
 * Consulta de CEP (ViaCEP) — sem rede: o `fetch` global é mockado. Cobre caminho
 * feliz (com normalização de UF), CEP inexistente, formato inválido (sem tocar a
 * rede), CEP de cidade (logradouro vazio) e falhas de rede/HTTP.
 */

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function mockFetchJson(json: unknown, ok = true) {
  global.fetch = vi
    .fn()
    .mockResolvedValue({ ok, json: async () => json }) as unknown as typeof fetch;
}

describe("lookupCep", () => {
  it("CEP válido → endereço normalizado (UF em maiúsculas, só dígitos)", async () => {
    mockFetchJson({
      logradouro: "Avenida Paulista",
      bairro: "Bela Vista",
      localidade: "São Paulo",
      uf: "sp",
    });
    expect(await lookupCep("01311-000")).toEqual({
      cep: "01311000",
      street: "Avenida Paulista",
      district: "Bela Vista",
      city: "São Paulo",
      uf: "SP",
    });
  });

  it("CEP inexistente (erro:true) → null", async () => {
    mockFetchJson({ erro: true });
    expect(await lookupCep("00000000")).toBeNull();
  });

  it("formato inválido → null sem tocar a rede", async () => {
    const spy = vi.fn();
    global.fetch = spy as unknown as typeof fetch;
    expect(await lookupCep("123")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("CEP de cidade (logradouro/bairro vazios) → cidade/UF preenchidos", async () => {
    mockFetchJson({ localidade: "Brasília", uf: "DF", logradouro: "", bairro: "" });
    expect(await lookupCep("70000000")).toMatchObject({
      city: "Brasília",
      uf: "DF",
      street: "",
      district: "",
    });
  });

  it("resposta HTTP não-ok → null", async () => {
    mockFetchJson({}, false);
    expect(await lookupCep("01311000")).toBeNull();
  });

  it("falha de rede → null", async () => {
    global.fetch = vi
      .fn()
      .mockRejectedValue(new Error("network")) as unknown as typeof fetch;
    expect(await lookupCep("01311000")).toBeNull();
  });
});
