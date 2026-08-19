import { ServiceError } from "@/server/services/errors";

/**
 * Erros de domínio do frete (Fase 7). Reusam o `ServiceError` (code + status) —
 * a rota mapeia qualquer um para o envelope `{ ok:false, error }`.
 */

export const INVALID_CEP = new ServiceError(
  "invalid_cep",
  "CEP inválido.",
  422,
);

export const SHIPPING_UNAVAILABLE = new ServiceError(
  "shipping_unavailable",
  "Não há frete disponível para este CEP.",
  422,
);

export const SHIPPING_METHOD_UNAVAILABLE = new ServiceError(
  "shipping_method_unavailable",
  "Método de frete indisponível para este destino. Recote o frete.",
  409,
);
