import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Parcelamento Appmax (a integração Appmax): a rota é a fonte de verdade dos
 * totais; a GUARDA DE COERÊNCIA (§8.4) garante que a política D6 ("2x sem
 * juros") bate com a config do painel — divergiu, exibe só 1x (fail-safe).
 */

vi.mock("@/server/payments/appmax/client", () => ({
  AppmaxApiError: class extends Error {},
  merchantRequest: vi.fn(),
}));

import { merchantRequest } from "@/server/payments/appmax/client";
import {
  getInstallmentOptions,
  getInstallmentTotal,
  resetInstallmentsCache,
  SERENO_MAX_INSTALLMENTS,
} from "@/server/payments/appmax/installments";

const mockedRequest = vi.mocked(merchantRequest);

const BASE = 24900;

function apiResponse(overrides?: {
  totals?: Record<string, { total: number }>;
  settings?: Record<string, unknown>;
}) {
  return {
    data: {
      installments: overrides?.totals ?? {
        "1": { total: BASE },
        "2": { total: BASE },
        "3": { total: 26100 },
        "4": { total: 26700 },
        "5": { total: 27300 },
        "6": { total: 27900 },
      },
      settings: overrides?.settings ?? {
        modality: "PP",
        max_installments: 12,
        min_installment_value: 500,
      },
    },
  };
}

beforeEach(() => {
  mockedRequest.mockReset();
  resetInstallmentsCache();
});

describe("getInstallmentOptions", () => {
  it("monta 1x–6x: 1x/2x na base (absorvidos), 3x+ com o total da rota", async () => {
    mockedRequest.mockResolvedValue(apiResponse());
    const options = await getInstallmentOptions(BASE);

    expect(options).toHaveLength(SERENO_MAX_INSTALLMENTS);
    expect(options[0]).toMatchObject({ installments: 1, totalCents: BASE, interestCents: 0 });
    expect(options[1]).toMatchObject({ installments: 2, totalCents: BASE, interestCents: 0 });
    expect(options[2]).toMatchObject({
      installments: 3,
      totalCents: 26100,
      interestCents: 1200,
    });
    // Parcela exibida = floor(total/n); o TOTAL é o autoritativo (§8.2).
    expect(options[2]!.installmentCents).toBe(Math.floor(26100 / 3));
  });

  it("GUARDA: painel sem isenção até 2x (API 2x ≠ base) → só 1x", async () => {
    mockedRequest.mockResolvedValue(
      apiResponse({
        totals: { "1": { total: BASE }, "2": { total: 25400 }, "3": { total: 26100 } },
      }),
    );
    const options = await getInstallmentOptions(BASE);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ installments: 1, totalCents: BASE });
  });

  it("respeita max_installments da conta quando menor que 6", async () => {
    mockedRequest.mockResolvedValue(
      apiResponse({ settings: { modality: "PP", max_installments: 3 } }),
    );
    const options = await getInstallmentOptions(BASE);
    expect(options.at(-1)?.installments).toBe(3);
  });

  it("filtra opções com parcela abaixo de min_installment_value", async () => {
    mockedRequest.mockResolvedValue(
      apiResponse({
        settings: { modality: "PP", max_installments: 12, min_installment_value: 7000 },
      }),
    );
    const options = await getInstallmentOptions(BASE);
    // 24900/4 = 6225 < 7000 → 4x+ caem; 3x = 8700 fica.
    expect(options.map((o) => o.installments)).toEqual([1, 2, 3]);
  });

  it("cacheia por valor (uma chamada para dois usos)", async () => {
    mockedRequest.mockResolvedValue(apiResponse());
    await getInstallmentOptions(BASE);
    await getInstallmentOptions(BASE);
    expect(mockedRequest).toHaveBeenCalledTimes(1);
  });
});

describe("shape REAL do sandbox (§8.2): data.parcels em REAIS decimais", () => {
  // Resposta verbatim observada em 2026-07-31 (base R$ 200,00; conta sem
  // isenção — 2x = 3,98%): `parcels` traz TOTAIS em reais, juros em `settings`.
  const REAL_BASE = 20000;
  const realResponse = {
    data: {
      parcels: {
        "1": 200,
        "2": 207.96,
        "3": 211.94,
        "4": 215.92,
        "5": 219.9,
        "6": 223.88,
        "12": 247.76,
      },
      settings: { type: "PP", settings: { "1": 0, "2": 3.98, "3": 5.97 } },
    },
  };

  it("conta real atual (2x com juros) → guarda D6 dispara e exibe só 1x", async () => {
    mockedRequest.mockResolvedValue(realResponse);
    const options = await getInstallmentOptions(REAL_BASE);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ installments: 1, totalCents: REAL_BASE });
  });

  it("com isenção configurada, converte reais→centavos e monta 1x–6x", async () => {
    mockedRequest.mockResolvedValue({
      data: {
        parcels: { "1": 200, "2": 200, "3": 211.94, "4": 215.92, "5": 219.9, "6": 223.88 },
        settings: { type: "PP", settings: { "1": 0, "2": 0, "3": 5.97 } },
      },
    });
    const options = await getInstallmentOptions(REAL_BASE);
    expect(options).toHaveLength(SERENO_MAX_INSTALLMENTS);
    // 211.94 * 100 tem imprecisão de float (21193.999…) — Math.round corrige.
    expect(options[2]).toMatchObject({
      installments: 3,
      totalCents: 21194,
      interestCents: 1194,
    });
    expect(options.at(-1)).toMatchObject({ installments: 6, totalCents: 22388 });
  });

  it("getInstallmentTotal lê o shape real (3x = 211.94 → 21194 centavos)", async () => {
    mockedRequest.mockResolvedValue(realResponse);
    await expect(getInstallmentTotal(REAL_BASE, 3)).resolves.toBe(21194);
  });
});

describe("getInstallmentTotal (usado pelo createCharge em 3x–6x)", () => {
  it("1x–2x: devolve a base sem consultar (absorvidos — D6)", async () => {
    await expect(getInstallmentTotal(BASE, 1)).resolves.toBe(BASE);
    await expect(getInstallmentTotal(BASE, 2)).resolves.toBe(BASE);
    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it("3x: devolve o total com juros da rota", async () => {
    mockedRequest.mockResolvedValue(apiResponse());
    await expect(getInstallmentTotal(BASE, 3)).resolves.toBe(26100);
  });

  it("acima de 6x: recusado (política D6)", async () => {
    await expect(getInstallmentTotal(BASE, 7)).rejects.toThrow(/não é oferecido/);
  });

  it("rota sem o total pedido ou total menor que a base → erro (nunca cobrar errado)", async () => {
    mockedRequest.mockResolvedValue(
      apiResponse({ totals: { "1": { total: BASE }, "3": { total: 100 } } }),
    );
    await expect(getInstallmentTotal(BASE, 4)).rejects.toThrow();
    resetInstallmentsCache();
    await expect(getInstallmentTotal(BASE, 3)).rejects.toThrow();
  });
});
