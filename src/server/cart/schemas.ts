import { z } from "zod";
import { MAX_ITEM_QUANTITY } from "./constants";

/**
 * Schemas de entrada do carrinho. `.strict()` rejeita campos extras (anti
 * mass-assignment). A quantidade é inteira, >= 1 e <= teto por item; o estoque
 * real é revalidado no serviço (o cliente nunca é fonte de verdade de preço/estoque).
 */
const variantIdField = z
  .string()
  .trim()
  .min(1, "variantId é obrigatório.")
  .max(64, "variantId inválido.");

const quantityField = z
  .number()
  .int("A quantidade deve ser um número inteiro.")
  .min(1, "A quantidade mínima é 1.")
  .max(MAX_ITEM_QUANTITY, `A quantidade máxima por item é ${MAX_ITEM_QUANTITY}.`);

export const addItemSchema = z
  .object({
    variantId: variantIdField,
    quantity: quantityField.default(1),
  })
  .strict();

export const updateItemSchema = z
  .object({
    quantity: quantityField,
  })
  .strict();

// Código de cupom: normaliza p/ maiúsculas; o serviço valida existência/regras.
const couponCodeField = z
  .string()
  .trim()
  .toUpperCase()
  .min(3, "Código de cupom inválido.")
  .max(40, "Código de cupom inválido.")
  .regex(/^[A-Z0-9]+$/, "Código de cupom inválido.");

export const applyCouponSchema = z
  .object({
    code: couponCodeField,
  })
  .strict();

export type AddItemInput = z.infer<typeof addItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ApplyCouponInput = z.infer<typeof applyCouponSchema>;
