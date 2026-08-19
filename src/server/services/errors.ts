/**
 * Erro de domínio das camadas de serviço (catálogo, estoque, etc.). Carrega um
 * `code` estável para o envelope da API e o `status` HTTP. Paralelo ao AuthError
 * da Fase 2 — mantido separado para não acoplar serviços à auth.
 */
export class ServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.status = status;
  }
}

export const PRODUCT_NOT_FOUND = new ServiceError(
  "not_found",
  "Produto não encontrado.",
  404,
);

export const VARIANT_NOT_FOUND = new ServiceError(
  "variant_not_found",
  "Variação não encontrada.",
  404,
);

export const INSUFFICIENT_STOCK = new ServiceError(
  "insufficient_stock",
  "Estoque insuficiente.",
  409,
);

export const INVALID_DELTA = new ServiceError(
  "invalid_delta",
  "Ajuste de estoque inválido (delta deve ser inteiro diferente de zero).",
  400,
);
