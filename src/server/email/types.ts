/**
 * Abstração de e-mail (Fase 5, mínima). Uma interface trocável isola o transporte
 * (SMTP/Mailpit hoje) da montagem das mensagens. A Fase 7 acrescenta os templates
 * react-email e o e-mail de envio/rastreio sobre o MESMO contrato.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}
