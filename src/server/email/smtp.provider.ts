import { createTransport, type Transporter } from "nodemailer";
import { env, isProd } from "@/env";
import type { EmailMessage, EmailProvider } from "./types";

/**
 * Provider SMTP (dev → Mailpit em localhost:1025; prod → SMTP real, ex.: Zoho
 * em smtp.zoho.com:465 com senha de aplicativo). O transporter é preguiçoso:
 * só é criado no primeiro envio, então importar este módulo (ex.: em testes que
 * usam o provider em memória) não abre conexão nenhuma.
 */

export interface SmtpTransportConfig {
  host: string;
  port: number;
  user?: string;
  password?: string;
  /** Produção: o transporte nunca pode degradar para texto claro. */
  enforceTls: boolean;
}

/**
 * Deriva as opções do nodemailer da configuração (pura, testável):
 * - porta 465 → TLS implícito (`secure`);
 * - qualquer outra porta com `enforceTls` → STARTTLS obrigatório (`requireTLS`:
 *   se o servidor não oferecer o upgrade, o envio FALHA em vez de seguir em
 *   texto claro — e-mails carregam nome, endereço e número de pedido).
 * O Mailpit de dev (1025, sem TLS) continua funcionando porque `enforceTls` só
 * é ligado em produção. Auth entra quando há usuário; em produção o preflight
 * de env (src/env.ts) exige SMTP_USER/SMTP_PASSWORD, então lá é sempre autenticado.
 */
export function buildSmtpTransportOptions(config: SmtpTransportConfig): {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  auth?: { user: string; pass: string | undefined };
} {
  return {
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.enforceTls && config.port !== 465,
    auth: config.user
      ? { user: config.user, pass: config.password }
      : undefined,
  };
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!transporter) {
    transporter = createTransport(
      buildSmtpTransportOptions({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        user: env.SMTP_USER,
        password: env.SMTP_PASSWORD,
        enforceTls: isProd,
      }),
    );
  }
  return transporter;
}

export const SmtpEmailProvider: EmailProvider = {
  name: "smtp",
  async send(message: EmailMessage): Promise<void> {
    await getTransporter().sendMail({
      from: env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  },
};
