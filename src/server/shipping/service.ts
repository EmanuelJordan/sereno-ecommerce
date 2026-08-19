import { logger } from "@/server/observability/logger";
import { MockShippingProvider } from "./mock/provider";
import { getShippingProvider } from "./registry";
import {
  INVALID_CEP,
  SHIPPING_METHOD_UNAVAILABLE,
  SHIPPING_UNAVAILABLE,
} from "./errors";
import type { ShippingOption } from "./types";

/**
 * Serviço de frete (Fase 7). Fina camada sobre o provider ativo: valida o CEP,
 * cota os métodos e resolve o método escolhido no checkout. Usado tanto pela rota
 * pública `POST /api/shipping/quote` quanto pelo checkout (re-cotação server-side).
 */

export interface ShippingQuoteArgs {
  cep: string;
  subtotalCents: number;
}

/**
 * Cota os métodos de frete para um destino. Lança se o CEP é inválido ou não
 * atendido. Com um carrier real ativo (ex.: Melhor Envio), uma falha de rede /
 * timeout / resposta vazia NÃO derruba o funil: cai na TABELA (mock) — o cliente
 * sempre vê um frete. Só o próprio mock ativo pode resultar em "sem frete".
 */
export async function quoteShipping(
  args: ShippingQuoteArgs,
): Promise<ShippingOption[]> {
  if (!/^\d{8}$/.test(args.cep)) throw INVALID_CEP;
  const input = { cep: args.cep, subtotalCents: Math.max(0, args.subtotalCents) };
  const active = getShippingProvider();

  // Mock ativo: sem fallback (ele é a própria tabela). Vazio ⇒ destino não atendido.
  if (active.name === MockShippingProvider.name) {
    const options = await active.quote(input);
    if (options.length === 0) throw SHIPPING_UNAVAILABLE;
    return options;
  }

  // Carrier real: tenta cotar; qualquer tropeço cai na tabela.
  try {
    const options = await active.quote(input);
    if (options.length > 0) return options;
    logger.warn(
      { provider: active.name },
      "shipping: carrier sem opções para o CEP — usando a tabela",
    );
  } catch (err) {
    logger.error(
      { err, provider: active.name },
      "shipping: cotação do carrier falhou — usando a tabela",
    );
  }
  const fallback = await MockShippingProvider.quote(input);
  if (fallback.length === 0) throw SHIPPING_UNAVAILABLE;
  return fallback;
}

/**
 * Resolve, no servidor, o método de frete escolhido no checkout: recota pelo CEP +
 * subtotal (nunca confia no preço vindo do cliente) e devolve a opção pedida. Se o
 * método não existir mais na cotação, força o cliente a recotar (409).
 */
export async function resolveShippingOption(args: {
  cep: string;
  subtotalCents: number;
  method: string;
}): Promise<ShippingOption> {
  const options = await quoteShipping(args);
  const chosen = options.find((o) => o.method === args.method);
  if (!chosen) throw SHIPPING_METHOD_UNAVAILABLE;
  return chosen;
}
