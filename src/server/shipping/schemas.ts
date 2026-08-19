import { z } from "zod";
import { cepSchema } from "@/lib/validation/br";

/**
 * Entrada da cotação de frete. `.strict()` barra campos extras. O subtotal NÃO vem
 * do cliente — a rota o calcula a partir do carrinho no banco (nunca confiar no
 * cliente para dinheiro). O cliente só informa o destino.
 */
export const shippingQuoteSchema = z
  .object({
    cep: cepSchema,
  })
  .strict();

export type ShippingQuoteBody = z.infer<typeof shippingQuoteSchema>;
