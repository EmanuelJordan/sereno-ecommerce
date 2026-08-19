import { env } from "@/env";
import { db } from "@/server/db";
import { logger } from "@/server/observability/logger";

/**
 * Config de pagamento que a UI do checkout precisa saber ANTES do submit.
 * Montada no servidor (RSC) e passada como prop — nada aqui é segredo:
 * o `externalId` é, por desenho da Appmax, um identificador publicável
 * (equivalente a uma publishable key; não autentica nada sozinho).
 *
 * Fail-closed: provider appmax sem instalação concluída ⇒ `unavailable` —
 * o cartão some da UI. Jamais degradar para o tokenizador mock com gateway
 * real: um token mock chegaria à Appmax e criaria pedido órfão.
 */

export type CardTokenizationConfig =
  | { mode: "mock" }
  | { mode: "appmax"; tokenizeUrl: string; externalId: string }
  | { mode: "unavailable" };

export interface PaymentUiConfig {
  /** CPF + telefone obrigatórios no form (exigência do gateway real). */
  requiresCustomerData: boolean;
  cardTokenization: CardTokenizationConfig;
}

export async function getPaymentUiConfig(): Promise<PaymentUiConfig> {
  if (env.PAYMENT_PROVIDER !== "appmax") {
    return { requiresCustomerData: false, cardTokenization: { mode: "mock" } };
  }

  // Sem cache: reinstalação do app troca o externalId (a integração Appmax —
  // "reler a cada render do checkout"). É um SELECT por render de checkout.
  const installation = await db.gatewayInstallation.findUnique({
    where: { provider: "appmax" },
    select: { externalId: true, installedAt: true },
  });

  if (!installation?.externalId || !installation.installedAt) {
    logger.error(
      { provider: "appmax" },
      "checkout: instalação Appmax ausente/incompleta — cartão desabilitado na UI",
    );
    return { requiresCustomerData: true, cardTokenization: { mode: "unavailable" } };
  }

  return {
    requiresCustomerData: true,
    cardTokenization: {
      mode: "appmax",
      tokenizeUrl: env.APPMAX_TOKENIZE_URL,
      externalId: installation.externalId,
    },
  };
}
