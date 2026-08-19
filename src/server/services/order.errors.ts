import { ServiceError } from "./errors";

/**
 * Erros de domínio do checkout / pedidos (Fase 5). Reaproveitam o `ServiceError`
 * (code + status HTTP) — o route handler mapeia qualquer um para o envelope
 * `{ ok:false, error }`.
 */

export const ORDER_NOT_FOUND = new ServiceError(
  "order_not_found",
  "Pedido não encontrado.",
  404,
);

export const CART_EMPTY = new ServiceError(
  "cart_empty",
  "O carrinho está vazio.",
  422,
);

export const ITEM_UNAVAILABLE = new ServiceError(
  "item_unavailable",
  "Um item do carrinho não está mais disponível na quantidade pedida.",
  409,
);

export const PAYMENT_DECLINED = new ServiceError(
  "payment_declined",
  "Pagamento não aprovado. Verifique os dados ou tente outro método.",
  402,
);

export const PAYMENT_PROVIDER_ERROR = new ServiceError(
  "payment_provider_error",
  "Não foi possível processar o pagamento agora. Tente novamente em instantes.",
  502,
);

export const INVALID_TRANSITION = new ServiceError(
  "invalid_transition",
  "Transição de status de pedido inválida.",
  409,
);
