import { ServiceError } from "@/server/services/errors";

/**
 * Erros de domínio das operações de admin (Fase 6). Reaproveitam o `ServiceError`
 * (code + status HTTP) — o route handler mapeia para o envelope `{ ok:false, error }`.
 * Erros compartilhados (PRODUCT_NOT_FOUND, VARIANT_NOT_FOUND, ORDER_NOT_FOUND,
 * INVALID_TRANSITION) vivem em services/errors.ts e services/order.errors.ts.
 */

export const CATEGORY_NOT_FOUND = new ServiceError(
  "category_not_found",
  "Categoria não encontrada.",
  404,
);

export const SLUG_TAKEN = new ServiceError(
  "slug_taken",
  "Já existe um produto com este slug.",
  409,
);

export const SKU_TAKEN = new ServiceError(
  "sku_taken",
  "Já existe uma variação com este SKU.",
  409,
);

export const COUPON_NOT_FOUND = new ServiceError(
  "coupon_not_found",
  "Cupom não encontrado.",
  404,
);

export const COUPON_CODE_TAKEN = new ServiceError(
  "coupon_code_taken",
  "Já existe um cupom com este código.",
  409,
);

export const INVALID_COUPON = new ServiceError(
  "invalid_coupon",
  "Configuração de cupom inválida.",
  422,
);

export const INVALID_PRICE = new ServiceError(
  "invalid_price",
  "O preço 'de' (compareAt) deve ser maior que o preço atual.",
  422,
);

export const ORDER_NOT_SHIPPABLE = new ServiceError(
  "order_not_shippable",
  "O pedido não está em um estado que permita despacho.",
  409,
);

export const MANUAL_STATUS_FORBIDDEN = new ServiceError(
  "manual_status_forbidden",
  "Este status não pode ser definido manualmente (use o fluxo de pagamento ou de despacho).",
  409,
);
