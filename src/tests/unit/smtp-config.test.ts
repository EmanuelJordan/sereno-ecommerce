import { describe, expect, it } from "vitest";
import { buildSmtpTransportOptions } from "@/server/email/smtp.provider";

/**
 * Hardening de transporte do e-mail (go-live): produção nunca fala texto claro
 * (os e-mails carregam nome, endereço e número de pedido). Dev/Mailpit segue
 * sem TLS porque `enforceTls` só liga em produção.
 */
describe("buildSmtpTransportOptions", () => {
  it("dev/Mailpit (1025, enforceTls off): sem TLS e sem auth", () => {
    const opts = buildSmtpTransportOptions({
      host: "localhost",
      port: 1025,
      enforceTls: false,
    });
    expect(opts.secure).toBe(false);
    expect(opts.requireTLS).toBe(false);
    expect(opts.auth).toBeUndefined();
  });

  it("porta 465: TLS implícito (secure), sem STARTTLS", () => {
    const opts = buildSmtpTransportOptions({
      host: "smtp.zoho.com",
      port: 465,
      user: "contato@your-domain.example",
      password: "senha-de-aplicativo",
      enforceTls: true,
    });
    expect(opts.secure).toBe(true);
    expect(opts.requireTLS).toBe(false);
    expect(opts.auth).toEqual({
      user: "contato@your-domain.example",
      pass: "senha-de-aplicativo",
    });
  });

  it("produção fora da 465 (ex.: 587): STARTTLS obrigatório — sem upgrade, o envio falha", () => {
    const opts = buildSmtpTransportOptions({
      host: "smtp.zoho.com",
      port: 587,
      user: "contato@your-domain.example",
      password: "senha-de-aplicativo",
      enforceTls: true,
    });
    expect(opts.secure).toBe(false);
    expect(opts.requireTLS).toBe(true);
  });

  it("auth entra exatamente quando há usuário", () => {
    expect(
      buildSmtpTransportOptions({ host: "h", port: 587, enforceTls: true })
        .auth,
    ).toBeUndefined();
    expect(
      buildSmtpTransportOptions({
        host: "h",
        port: 587,
        user: "u",
        password: "p",
        enforceTls: false,
      }).auth,
    ).toEqual({ user: "u", pass: "p" });
  });
});
