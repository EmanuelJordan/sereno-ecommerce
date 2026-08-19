import type { EmailMessage, EmailProvider } from "./types";

/**
 * Provider de e-mail em memória — usado nos testes (assíncrono, hermético, sem
 * SMTP no CI). A caixa `sentEmails` é inspecionável pelos testes; `clearSentEmails`
 * zera entre casos.
 */
export const sentEmails: EmailMessage[] = [];

export const MemoryEmailProvider: EmailProvider = {
  name: "memory",
  async send(message: EmailMessage): Promise<void> {
    sentEmails.push(message);
  },
};

export function clearSentEmails(): void {
  sentEmails.length = 0;
}
