import { env, isTest } from "@/env";
import { logger } from "@/server/observability/logger";
import { PACKAGE_SPEC } from "../package";
import { economyIsFree } from "../rules";
import type {
  ShippingOption,
  ShippingProvider,
  ShippingQuoteInput,
} from "../types";
import { calculateShipment } from "./client";
import type { MelhorEnvioService } from "./types";

/**
 * Adapter Melhor Envio (Fase 1 — cotação real). Implementa `ShippingProvider`
 * sobre o cálculo de frete do gateway e CURA a resposta em dois métodos
 * estáveis: `economico` (mais barato) e `expresso` (mais rápido). Ver
 * `docs/FRETE.md`. O checkout re-cota server-side e nunca confia no preço do
 * cliente; se o gateway falhar, o `service.ts` cai na tabela (mock).
 */

interface Priced {
  service: MelhorEnvioService;
  priceCents: number;
  daysMin: number;
  daysMax: number;
}

/** "24.50" | 24.5 → 2450 centavos; qualquer coisa fora disso → null (descartado). */
function parsePriceToCents(price: unknown): number | null {
  const n =
    typeof price === "number"
      ? price
      : typeof price === "string"
        ? Number(price.replace(",", "."))
        : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** Nome da transportadora para exibição (ex.: "Correios", "Jadlog"). */
function companyName(s: MelhorEnvioService): string {
  return s.company?.name?.trim() || s.name?.trim() || "Transportadora";
}

/** Rótulo do carrier persistido/informativo (ex.: "Correios PAC"). */
function carrierLabel(s: MelhorEnvioService): string {
  const company = s.company?.name?.trim();
  const name = s.name?.trim();
  return company && name ? `${company} ${name}` : company || name || "Transportadora";
}

/** Descarta serviços com `error`, sem preço válido ou sem prazo. */
function toPriced(s: MelhorEnvioService): Priced | null {
  if (s.error) return null;
  const priceCents = parsePriceToCents(s.price);
  if (priceCents === null) return null;
  const dt = typeof s.delivery_time === "number" ? s.delivery_time : null;
  const rawMin = s.delivery_range?.min ?? dt;
  const rawMax = s.delivery_range?.max ?? dt;
  if (rawMin == null || rawMax == null) return null;
  const daysMin = Math.max(1, Math.round(rawMin));
  const daysMax = Math.max(daysMin, Math.round(rawMax));
  return { service: s, priceCents, daysMin, daysMax };
}

function toOption(
  method: string,
  tier: string,
  p: Priced,
  priceCents: number,
): ShippingOption {
  return {
    method,
    label: `${tier} (${companyName(p.service)})`,
    carrier: carrierLabel(p.service),
    priceCents,
    estimatedDaysMin: p.daysMin,
    estimatedDaysMax: p.daysMax,
  };
}

/** Curadoria: mais barato → econômico; mais rápido → expresso (se for outro serviço). */
function curate(priced: Priced[], subtotalCents: number): ShippingOption[] {
  const cheapest = priced.reduce((a, b) =>
    b.priceCents < a.priceCents ||
    (b.priceCents === a.priceCents && b.daysMax < a.daysMax)
      ? b
      : a,
  );
  const fastest = priced.reduce((a, b) =>
    b.daysMax < a.daysMax ||
    (b.daysMax === a.daysMax && b.priceCents < a.priceCents)
      ? b
      : a,
  );

  const options: ShippingOption[] = [
    toOption(
      "economico",
      "Econômico",
      cheapest,
      economyIsFree(subtotalCents) ? 0 : cheapest.priceCents,
    ),
  ];
  // Só oferece "Expresso" se for um serviço DIFERENTE do econômico (senão a
  // segunda linha seria idêntica — o cliente veria a mesma opção duas vezes).
  if (fastest.service.id !== cheapest.service.id) {
    options.push(toOption("expresso", "Expresso", fastest, fastest.priceCents));
  }
  return options;
}

// Cache em memória curto: dentro de uma sessão a mesma (CEP, subtotal) é cotada
// várias vezes (quote → parcelas → checkout). Guarda só cotações reais bem
// sucedidas (falha cai na tabela sem cachear). Desligado em teste (determinismo).
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; options: ShippingOption[] }>();

function cacheGet(key: string): ShippingOption[] | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.options;
}

function cacheSet(key: string, options: ShippingOption[]): void {
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, { at: Date.now(), options });
}

export const MelhorEnvioShippingProvider: ShippingProvider = {
  name: "melhorenvio",

  async quote(input: ShippingQuoteInput): Promise<ShippingOption[]> {
    // Defesa em profundidade (o service já valida o CEP com zod).
    if (!/^\d{8}$/.test(input.cep)) return [];

    const subtotalCents = Math.max(0, input.subtotalCents);
    const cacheKey = `${input.cep}:${subtotalCents}`;
    if (!isTest) {
      const cached = cacheGet(cacheKey);
      if (cached) return cached;
    }

    const raw = await calculateShipment({
      from: { postal_code: env.SHIPPING_ORIGIN_CEP },
      to: { postal_code: input.cep },
      package: {
        height: PACKAGE_SPEC.heightCm,
        width: PACKAGE_SPEC.widthCm,
        length: PACKAGE_SPEC.lengthCm,
        weight: PACKAGE_SPEC.weightKg,
      },
      options: {
        // Valor declarado = subtotal (em reais) → seguro contra extravio.
        insurance_value: subtotalCents / 100,
        receipt: false,
        own_hand: false,
      },
    });

    if (!Array.isArray(raw)) {
      logger.warn("melhorenvio: resposta de cotação não é uma lista — ignorando");
      return [];
    }

    const priced = (raw as MelhorEnvioService[])
      .map(toPriced)
      .filter((p): p is Priced => p !== null);
    if (priced.length === 0) return [];

    const options = curate(priced, subtotalCents);
    if (!isTest) cacheSet(cacheKey, options);
    return options;
  },
};
