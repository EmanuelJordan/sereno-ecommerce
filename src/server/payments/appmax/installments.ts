import { logger } from "@/server/observability/logger";
import type { InstallmentOption } from "../types";
import { merchantRequest } from "./client";

/**
 * Parcelamento (a integração Appmax). A rota da Appmax é a FONTE DE VERDADE dos
 * totais com juros — nós nunca calculamos juro localmente. Política D6:
 *
 *  | 1x–2x | Sereno absorve (exige isenção até 2x no painel) | total base   |
 *  | 3x–6x | cliente paga                                     | total da rota|
 *  | 7x+   | não oferecido                                    |      —       |
 *
 * A chamada exige Bearer do merchant → sempre server-side. Determinística por
 * (valor, n) → cache agressivo (a quota mensal é 100k req/mês — §6).
 */

export const SERENO_MAX_INSTALLMENTS = 6; // D6

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

// Tipo compartilhado do contrato provider-agnóstico (re-export p/ compat).
export type { InstallmentOption } from "../types";

/**
 * ⚠ Dois shapes de resposta (doc × sandbox real, observado 2026-07-31):
 *  - DOCUMENTADO: `data.installments["n"].total` em CENTAVOS +
 *    `settings.{modality,max_installments,min_installment_value}`.
 *  - REAL (sandbox): `data.parcels["n"]` com o TOTAL em REAIS DECIMAIS +
 *    `settings.{type,settings:{n: juros%}}`.
 * `normalizeInstallmentsData` traduz qualquer um para centavos inteiros.
 */
interface InstallmentsApiData {
  installments?: Record<string, { total?: number }>;
  parcels?: Record<string, number>;
  settings?: {
    modality?: string;
    type?: string;
    max_installments?: number;
    min_installment_value?: number;
    settings?: Record<string, number>;
  };
}

interface NormalizedInstallments {
  /** Total a cobrar por nº de parcelas, SEMPRE em centavos inteiros. */
  totalsCents: Record<number, number>;
  modality: string | null;
  maxInstallments: number | null;
  minInstallmentValueCents: number;
}

function normalizeInstallmentsData(
  data: InstallmentsApiData,
): NormalizedInstallments {
  const totalsCents: Record<number, number> = {};
  if (data.installments) {
    for (const [key, value] of Object.entries(data.installments)) {
      const n = Number(key);
      if (Number.isInteger(n) && typeof value?.total === "number") {
        totalsCents[n] = value.total; // já em centavos (shape documentado)
      }
    }
  } else if (data.parcels) {
    for (const [key, value] of Object.entries(data.parcels)) {
      const n = Number(key);
      if (Number.isInteger(n) && typeof value === "number") {
        totalsCents[n] = Math.round(value * 100); // reais decimais → centavos
      }
    }
  }
  const settings = data.settings ?? {};
  return {
    totalsCents,
    modality: settings.modality ?? settings.type ?? null,
    maxInstallments:
      typeof settings.max_installments === "number"
        ? settings.max_installments
        : null,
    minInstallmentValueCents:
      typeof settings.min_installment_value === "number"
        ? settings.min_installment_value
        : 0,
  };
}

interface CacheEntry {
  expiresAt: number;
  data: InstallmentsApiData;
}
const cache = new Map<number, CacheEntry>();

/** Uso exclusivo de testes. */
export function resetInstallmentsCache(): void {
  cache.clear();
}

async function fetchInstallmentsData(
  totalCents: number,
): Promise<InstallmentsApiData> {
  const cached = cache.get(totalCents);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  const response = await merchantRequest<{ data?: InstallmentsApiData }>(
    "/v1/payments/installments",
    {
      body: {
        installments: SERENO_MAX_INSTALLMENTS,
        total_value: totalCents,
        settings: true,
      },
    },
  );
  const data = response.data ?? {};

  if (cache.size >= MAX_CACHE_ENTRIES) {
    // Eviction simples: limpa expirados; se nada expirou, derruba o mais antigo.
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (entry.expiresAt <= now) cache.delete(key);
    }
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  cache.set(totalCents, { expiresAt: Date.now() + CACHE_TTL_MS, data });
  return data;
}

/**
 * Total com juros para `n` parcelas (3x–6x). Usado pelo `createCharge` para
 * montar o pedido JÁ inflado — a Appmax não calcula juros (§7.2).
 */
export async function getInstallmentTotal(
  baseTotalCents: number,
  installments: number,
): Promise<number> {
  if (installments <= 2) return baseTotalCents; // absorvidos (D6)
  if (installments > SERENO_MAX_INSTALLMENTS) {
    throw new Error(
      `Parcelamento em ${installments}x não é oferecido (máximo ${SERENO_MAX_INSTALLMENTS}x).`,
    );
  }
  const data = await fetchInstallmentsData(baseTotalCents);
  const total = normalizeInstallmentsData(data).totalsCents[installments];
  if (typeof total !== "number" || total < baseTotalCents) {
    throw new Error(
      `Appmax não devolveu total válido para ${installments}x (base ${baseTotalCents}).`,
    );
  }
  return total;
}

/**
 * Opções de parcelamento para o seletor do checkout, com a GUARDA DE
 * COERÊNCIA (§8.4): se o painel não está com isenção até 2x (API devolve
 * 1x/2x ≠ base), a config diverge da política D6 → loga erro e exibe SÓ 1x —
 * fail-safe que nunca mostra valor que não será cobrado.
 */
export async function getInstallmentOptions(
  baseTotalCents: number,
): Promise<InstallmentOption[]> {
  const oneShot: InstallmentOption = {
    installments: 1,
    totalCents: baseTotalCents,
    installmentCents: baseTotalCents,
    interestCents: 0,
  };

  const data = await fetchInstallmentsData(baseTotalCents);
  const { totalsCents, maxInstallments, minInstallmentValueCents } =
    normalizeInstallmentsData(data);

  const apiOne = totalsCents[1];
  const apiTwo = totalsCents[2];
  if (apiOne !== baseTotalCents || apiTwo !== baseTotalCents) {
    logger.error(
      { baseTotalCents, apiOne, apiTwo },
      "appmax: painel sem isenção de juros até 2x — política D6 divergente; exibindo só 1x",
    );
    return [oneShot];
  }

  const maxByAccount =
    maxInstallments !== null
      ? Math.min(maxInstallments, SERENO_MAX_INSTALLMENTS)
      : SERENO_MAX_INSTALLMENTS;

  const options: InstallmentOption[] = [oneShot];
  for (let n = 2; n <= maxByAccount; n++) {
    // 2x absorvido: cobra-se a base; 3x+: total da rota (cliente paga o juro).
    const totalCents = n === 2 ? baseTotalCents : totalsCents[n];
    if (typeof totalCents !== "number" || totalCents < baseTotalCents) continue;
    const installmentCents = Math.floor(totalCents / n);
    // `min_installment_value` tem semântica não documentada (§8.2) — aplicado
    // como filtro de exibição por segurança.
    if (minInstallmentValueCents > 0 && installmentCents < minInstallmentValueCents)
      continue;
    options.push({
      installments: n,
      totalCents,
      installmentCents,
      interestCents: totalCents - baseTotalCents,
    });
  }
  return options;
}
