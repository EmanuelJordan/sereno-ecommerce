import { env, isProd } from "@/env";
import { AppmaxPaymentProvider } from "./appmax/provider";
import { MockPaymentProvider } from "./mock/provider";
import type { PaymentProvider } from "./types";

/**
 * Registry de provedores de pagamento: `mock` (dev/testes) e `appmax` (gateway
 * real — a integração Appmax). O resto da aplicação (checkout, webhook) fala só com
 * `PaymentProvider`.
 *
 * O provedor ativo do checkout vem de `PAYMENT_PROVIDER` (env). A rota de webhook
 * resolve pelo `[provider]` da URL, para poder receber webhooks de mais de um
 * provedor durante uma migração.
 */
const PROVIDERS: Record<string, PaymentProvider> = {
  [MockPaymentProvider.name]: MockPaymentProvider,
  [AppmaxPaymentProvider.name]: AppmaxPaymentProvider,
};

export function getPaymentProvider(
  name: string = env.PAYMENT_PROVIDER,
): PaymentProvider {
  const provider = PROVIDERS[name];
  if (!provider) {
    throw new Error(`Provedor de pagamento desconhecido: "${name}".`);
  }
  return provider;
}

/** Existe adapter para este provedor? (a rota de webhook valida antes de processar). */
export function hasPaymentProvider(name: string): boolean {
  return name in PROVIDERS;
}

/**
 * O provedor existe como superfície PÚBLICA de webhook? Em produção o `mock`
 * não existe (fail-closed): a rota responde o mesmo 404 de provedor
 * desconhecido, sem revelar que o adapter está compilado no bundle. O HMAC do
 * mock já protegeria, mas superfície que não serve a produção não fica de pé.
 */
export function isWebhookProviderEnabled(
  name: string,
  prod: boolean = isProd,
): boolean {
  if (prod && name === MockPaymentProvider.name) return false;
  return hasPaymentProvider(name);
}
