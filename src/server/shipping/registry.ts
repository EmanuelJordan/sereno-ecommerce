import { env } from "@/env";
import { MelhorEnvioShippingProvider } from "./melhorenvio/provider";
import { MockShippingProvider } from "./mock/provider";
import type { ShippingProvider } from "./types";

/**
 * Registry de provedores de frete (espelha o de pagamento). `mock` = tabela
 * determinística por região (dev/testes e fallback); `melhorenvio` = carrier
 * real (cotação por API — ver `docs/FRETE.md`). Selecionado por
 * `SHIPPING_PROVIDER` (env) — o checkout e a cotação falam só com a interface.
 */
const PROVIDERS: Record<string, ShippingProvider> = {
  [MockShippingProvider.name]: MockShippingProvider,
  [MelhorEnvioShippingProvider.name]: MelhorEnvioShippingProvider,
};

export function getShippingProvider(
  name: string = env.SHIPPING_PROVIDER,
): ShippingProvider {
  const provider = PROVIDERS[name];
  if (!provider) {
    throw new Error(`Provedor de frete desconhecido: "${name}".`);
  }
  return provider;
}
