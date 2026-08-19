import { FREE_ECONOMY_OVER_CENTS } from "../rules";
import type {
  ShippingOption,
  ShippingProvider,
  ShippingQuoteInput,
} from "../types";

/**
 * Provedor de frete MOCK — cotação DETERMINÍSTICA por CEP enquanto o carrier real
 * não é escolhido (mesma filosofia do mock de pagamento). Nada de rede: dado o
 * mesmo CEP + subtotal, sempre devolve a mesma cotação (testável, reproduzível).
 *
 * O primeiro dígito do CEP define a macro-região postal brasileira; agrupamos em
 * três faixas de distância a partir do hub (Sudeste). Um carrier real (Correios,
 * Melhor Envio, etc.) entra como outro adapter, sem mudar o checkout.
 */

// Frete grátis (só no econômico/PAC) acima do subtotal da regra compartilhada
// (`shipping/rules.ts`) — mesma política que o carrier real aplica.

interface Tier {
  pacCents: number;
  pacDays: [number, number];
  sedexCents: number;
  sedexDays: [number, number];
}

// Faixa de distância pela 1ª casa do CEP (macro-região postal → tier).
//  Sudeste (0,1,2,3) → perto · Sul/Centro-Oeste (7,8,9) → médio · Nordeste/Norte (4,5,6) → longe
const TIER_BY_FIRST_DIGIT: Record<string, Tier> = {
  sudeste: { pacCents: 1990, pacDays: [5, 8], sedexCents: 3490, sedexDays: [2, 4] },
  medio: { pacCents: 2990, pacDays: [7, 12], sedexCents: 4990, sedexDays: [3, 6] },
  longe: { pacCents: 3990, pacDays: [10, 18], sedexCents: 6490, sedexDays: [5, 9] },
};

function tierFor(cep: string): Tier {
  const d = cep[0];
  if (d === "0" || d === "1" || d === "2" || d === "3") return TIER_BY_FIRST_DIGIT.sudeste!;
  if (d === "7" || d === "8" || d === "9") return TIER_BY_FIRST_DIGIT.medio!;
  return TIER_BY_FIRST_DIGIT.longe!; // 4,5,6
}

export const MockShippingProvider: ShippingProvider = {
  name: "mock",

  async quote(input: ShippingQuoteInput): Promise<ShippingOption[]> {
    // CEP inválido (defesa em profundidade; a rota/serviço já valida com zod).
    if (!/^\d{8}$/.test(input.cep)) return [];

    const tier = tierFor(input.cep);
    const pacFree = input.subtotalCents >= FREE_ECONOMY_OVER_CENTS;

    return [
      {
        method: "pac",
        label: "PAC",
        carrier: "Correios",
        priceCents: pacFree ? 0 : tier.pacCents,
        estimatedDaysMin: tier.pacDays[0],
        estimatedDaysMax: tier.pacDays[1],
      },
      {
        method: "sedex",
        label: "SEDEX",
        carrier: "Correios",
        priceCents: tier.sedexCents,
        estimatedDaysMin: tier.sedexDays[0],
        estimatedDaysMax: tier.sedexDays[1],
      },
    ];
  },
};
