import { ServiceError } from "./errors";

/**
 * Erros de domínio de cupom (Fase 7 — aplicação das regras no carrinho/checkout).
 * Distintos do CRUD de cupom do admin (Fase 6). O route handler mapeia qualquer
 * um para o envelope `{ ok:false, error }`.
 */

export const COUPON_NOT_FOUND = new ServiceError(
  "coupon_not_found",
  "Cupom não encontrado.",
  404,
);

// Inativo OU fora da janela (antes de startsAt / depois de expiresAt). Mensagem
// única de propósito — não distingue "expirou" de "desativado" para o cliente.
export const COUPON_NOT_ACTIVE = new ServiceError(
  "coupon_not_active",
  "Cupom indisponível ou expirado.",
  422,
);

export const COUPON_MIN_ORDER = new ServiceError(
  "coupon_min_order",
  "O subtotal do carrinho não atinge o mínimo para este cupom.",
  422,
);

export const COUPON_LIMIT_REACHED = new ServiceError(
  "coupon_limit_reached",
  "Este cupom atingiu o limite de usos.",
  409,
);

export const COUPON_FIRST_ORDER_ONLY = new ServiceError(
  "coupon_first_order_only",
  "Cupom válido apenas na primeira compra.",
  422,
);
