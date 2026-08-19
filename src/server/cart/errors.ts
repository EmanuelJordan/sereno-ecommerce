import { MAX_ITEM_QUANTITY } from "./constants";
import { ServiceError } from "@/server/services/errors";

/**
 * Erros do carrinho. Reaproveita o `ServiceError` (e os erros de estoque/variante
 * da Fase 3) e acrescenta os específicos do carrinho. O route handler mapeia
 * qualquer `ServiceError` para o envelope `{ ok:false, error }` com o status.
 */
export { INSUFFICIENT_STOCK, VARIANT_NOT_FOUND } from "@/server/services/errors";

export const CART_NOT_FOUND = new ServiceError(
  "cart_not_found",
  "Carrinho não encontrado.",
  404,
);

export const CART_ITEM_NOT_FOUND = new ServiceError(
  "item_not_found",
  "Item não está no carrinho.",
  404,
);

export const QUANTITY_LIMIT = new ServiceError(
  "quantity_limit",
  `Quantidade máxima por item é ${MAX_ITEM_QUANTITY}.`,
  422,
);
