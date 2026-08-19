/**
 * Erros do parse de webhook. Separados do `ServiceError` de domínio porque a
 * superfície de webhook mapeia status HTTP próprios (a assinatura É a autenticação):
 *  - assinatura inválida/ausente → 401 (nunca revela o porquê a um atacante);
 *  - corpo assinado mas malformado → 400.
 */
export class WebhookSignatureError extends Error {
  readonly code = "invalid_signature";
  readonly status = 401;
  constructor(message = "Assinatura de webhook inválida.") {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

export class WebhookPayloadError extends Error {
  readonly code = "invalid_payload";
  readonly status = 400;
  constructor(message = "Payload de webhook malformado.") {
    super(message);
    this.name = "WebhookPayloadError";
  }
}

/**
 * Entrada de cobrança inválida para o provedor ATIVO (ex.: Appmax exige CPF e
 * telefone). Diferente de erro do provedor (502): aqui o cliente consegue
 * corrigir — o checkout mapeia para 422 com a mensagem.
 */
export class ChargeValidationError extends Error {
  readonly code = "charge_invalid";
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = "ChargeValidationError";
  }
}
