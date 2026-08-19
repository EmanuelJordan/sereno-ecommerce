import { z } from "zod";
import { cepSchema, cpfSchema, ufSchema } from "@/lib/validation/br";

/**
 * Entrada do checkout. `.strict()` barra campos extras (anti mass-assignment).
 * NADA de dinheiro vem do cliente: preços, subtotal, frete e total são calculados
 * no servidor a partir do banco. O cliente só diz QUEM é, PARA ONDE vai e COMO paga.
 */

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "E-mail inválido.")
  .max(254, "E-mail inválido.")
  .email("E-mail inválido.");

const shippingAddressSchema = z
  .object({
    recipientName: z.string().trim().min(1).max(120),
    // Telefone com DDD: obrigatório (a exigência de PRESENÇA + dígitos vem do
    // guard de dados do cliente no serviço). `.optional()` aqui só porque a
    // mensagem acionável nasce lá (422 charge_invalid), não como validation_error.
    phone: z.string().trim().max(20).optional(),
    cep: cepSchema,
    street: z.string().trim().min(1).max(160),
    number: z.string().trim().min(1).max(20),
    complement: z.string().trim().max(80).optional(),
    district: z.string().trim().min(1).max(120),
    city: z.string().trim().min(1).max(120),
    state: ufSchema,
  })
  .strict();

export const checkoutSchema = z
  .object({
    // E-mail de contato do pedido. Para usuário logado o serviço usa o e-mail da
    // conta (autoritativo); para convidado, este.
    email: emailField,
    customerName: z.string().trim().min(1).max(120),
    // CPF: obrigatório em todo pedido (a exigência de PRESENÇA vem do guard de
    // dados do cliente no serviço). Quando vier, é validado (dígitos) e cifrado
    // em repouso. `.optional()` aqui pela mesma razão do telefone acima.
    cpf: cpfSchema.optional(),
    shippingAddress: shippingAddressSchema,
    // Método de frete escolhido (id da cotação, ex.: "pac"/"sedex"). O preço é
    // SEMPRE re-cotado no servidor pelo CEP + subtotal — o cliente só diz qual método.
    shippingMethod: z.string().trim().min(1).max(40),
    paymentMethod: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]),
    // Teto = política D6 (máx 6x). Rejeitar na borda evita criar pedido órfão
    // que só falharia lá no provider.
    installments: z.number().int().min(1).max(6).default(1),
    // Token opaco do cartão (PAN nunca toca o servidor). Obrigatório p/ cartão.
    cardToken: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((d) => d.paymentMethod !== "CREDIT_CARD" || Boolean(d.cardToken), {
    error: "cardToken é obrigatório para pagamento com cartão.",
    path: ["cardToken"],
  })
  .refine((d) => d.paymentMethod === "CREDIT_CARD" || d.installments === 1, {
    error: "Parcelamento só se aplica a cartão de crédito.",
    path: ["installments"],
  });

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type ShippingAddressInput = z.infer<typeof shippingAddressSchema>;

/**
 * Entrada da rota de opções de parcelamento. O cliente só diz o destino e o
 * método de frete — todos os valores saem do carrinho + cotação no servidor.
 */
export const installmentOptionsSchema = z
  .object({
    cep: cepSchema,
    shippingMethod: z.string().trim().min(1).max(40),
  })
  .strict();

export type InstallmentOptionsInput = z.infer<typeof installmentOptionsSchema>;
