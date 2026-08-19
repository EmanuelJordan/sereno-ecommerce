import { describe, expect, it } from "vitest";
import { productionPreflightIssues, refinedEnvSchema } from "@/env";

/**
 * Preflight de produção (go-live): um `.env` de produção errado precisa
 * DERRUBAR o boot — apontar para sandbox, rodar sem https ou sem os segredos
 * operacionais não pode passar silenciosamente. As regras são puras
 * (`productionPreflightIssues`); a integração com o schema é coberta no fim.
 */

const PROD_OK = {
  APP_URL: "https://your-domain.example",
  CRON_SECRET: "c".repeat(32),
  SMTP_USER: "contato@your-domain.example",
  SMTP_PASSWORD: "senha-de-aplicativo",
  PAYMENT_PROVIDER: "appmax",
  APPMAX_AUTH_URL: "https://auth.appmax.com.br",
  APPMAX_API_URL: "https://api.appmax.com.br",
  APPMAX_ADMIN_URL: "https://admin.appmax.com.br",
  APPMAX_TOKENIZE_URL:
    "https://hdixjlm06b.execute-api.sa-east-1.amazonaws.com/production",
  APPMAX_APP_CLIENT_ID: "client-id",
  APPMAX_APP_CLIENT_SECRET: "client-secret",
  APPMAX_INSTALL_SECRET: "i".repeat(32),
  // Frete: com o mock ativo, o host do Melhor Envio é irrelevante (regra só
  // vale para o provider "melhorenvio" — coberto abaixo).
  SHIPPING_PROVIDER: "mock",
  MELHOR_ENVIO_API_URL: "https://sandbox.melhorenvio.com.br",
};

function paths(input: Parameters<typeof productionPreflightIssues>[0]) {
  return productionPreflightIssues(input).map((i) => i.path);
}

describe("productionPreflightIssues", () => {
  it("configuração de produção completa: nenhum problema", () => {
    expect(productionPreflightIssues(PROD_OK)).toEqual([]);
  });

  it("APP_URL http é recusada (cookies __Host- e origin-check exigem https)", () => {
    expect(paths({ ...PROD_OK, APP_URL: "http://your-domain.example" })).toContain(
      "APP_URL",
    );
  });

  it("CRON_SECRET ausente é recusado (sweep reconcilia webhook perdido)", () => {
    expect(paths({ ...PROD_OK, CRON_SECRET: undefined })).toContain(
      "CRON_SECRET",
    );
  });

  it("SMTP sem credenciais é recusado (envio sempre autenticado)", () => {
    expect(paths({ ...PROD_OK, SMTP_PASSWORD: undefined })).toContain(
      "SMTP_USER",
    );
    expect(paths({ ...PROD_OK, SMTP_USER: undefined })).toContain("SMTP_USER");
  });

  it("hosts Appmax de sandbox são recusados um a um", () => {
    const got = paths({
      ...PROD_OK,
      APPMAX_AUTH_URL: "https://auth.sandboxappmax.com.br",
      APPMAX_API_URL: "https://api.sandboxappmax.com.br",
      APPMAX_ADMIN_URL: "https://breakingcode.sandboxappmax.com.br",
    });
    expect(got).toContain("APPMAX_AUTH_URL");
    expect(got).toContain("APPMAX_API_URL");
    expect(got).toContain("APPMAX_ADMIN_URL");
  });

  it("gateway de tokenize de sandbox/development é recusado", () => {
    expect(
      paths({
        ...PROD_OK,
        APPMAX_TOKENIZE_URL:
          "https://2ufaxwvzb7.execute-api.us-east-1.amazonaws.com/development",
      }),
    ).toContain("APPMAX_TOKENIZE_URL");
    expect(
      paths({
        ...PROD_OK,
        APPMAX_TOKENIZE_URL: "https://gw.sandboxappmax.com.br/x",
      }),
    ).toContain("APPMAX_TOKENIZE_URL");
  });

  it("credenciais do app e segredo de instalação são obrigatórios com appmax", () => {
    const got = paths({
      ...PROD_OK,
      APPMAX_APP_CLIENT_ID: undefined,
      APPMAX_APP_CLIENT_SECRET: undefined,
      APPMAX_INSTALL_SECRET: undefined,
    });
    expect(got).toContain("APPMAX_APP_CLIENT_ID");
    expect(got).toContain("APPMAX_APP_CLIENT_SECRET");
    expect(got).toContain("APPMAX_INSTALL_SECRET");
  });

  it("host do Melhor Envio de sandbox é recusado em produção com melhorenvio", () => {
    expect(
      paths({
        ...PROD_OK,
        SHIPPING_PROVIDER: "melhorenvio",
        MELHOR_ENVIO_API_URL: "https://sandbox.melhorenvio.com.br",
      }),
    ).toContain("MELHOR_ENVIO_API_URL");
  });

  it("melhorenvio com host de produção não gera problema de frete", () => {
    expect(
      paths({
        ...PROD_OK,
        SHIPPING_PROVIDER: "melhorenvio",
        MELHOR_ENVIO_API_URL: "https://www.melhorenvio.com.br",
      }),
    ).not.toContain("MELHOR_ENVIO_API_URL");
  });

  it("com provider mock, as regras Appmax não se aplicam (as gerais sim)", () => {
    const got = paths({
      ...PROD_OK,
      PAYMENT_PROVIDER: "mock",
      APPMAX_AUTH_URL: "https://auth.sandboxappmax.com.br",
      CRON_SECRET: undefined,
    });
    expect(got).toEqual(["CRON_SECRET"]);
  });
});

describe("refinedEnvSchema (integração do preflight)", () => {
  // Objeto mínimo que passa o schema base (segredos artesanais de teste).
  const BASE = {
    NODE_ENV: "production",
    APP_URL: "https://your-domain.example",
    DATABASE_URL: "postgresql://sereno:x@postgres:5432/sereno",
    CPF_ENCRYPTION_KEY: "k".repeat(44),
    SESSION_SECRET: "s".repeat(32),
    MOCK_WEBHOOK_SECRET: "m".repeat(32),
    CRON_SECRET: "c".repeat(32),
    SMTP_USER: "contato@your-domain.example",
    SMTP_PASSWORD: "pw",
  };

  it("produção válida (provider mock default) parseia", () => {
    expect(refinedEnvSchema.safeParse(BASE).success).toBe(true);
  });

  it("produção sem CRON_SECRET é derrubada pelo preflight", () => {
    const result = refinedEnvSchema.safeParse({
      ...BASE,
      CRON_SECRET: undefined,
    });
    expect(result.success).toBe(false);
    expect(
      result.error?.issues.some((i) => i.path[0] === "CRON_SECRET"),
    ).toBe(true);
  });

  it("fora de produção o preflight não se aplica", () => {
    const result = refinedEnvSchema.safeParse({
      ...BASE,
      NODE_ENV: "test",
      CRON_SECRET: undefined,
      SMTP_USER: undefined,
      SMTP_PASSWORD: undefined,
    });
    expect(result.success).toBe(true);
  });

  it("SHIPPING_PROVIDER=melhorenvio sem token é derrubado (fail-closed, qualquer ambiente)", () => {
    const result = refinedEnvSchema.safeParse({
      ...BASE,
      NODE_ENV: "test",
      SHIPPING_PROVIDER: "melhorenvio",
    });
    expect(result.success).toBe(false);
    expect(
      result.error?.issues.some((i) => i.path[0] === "MELHOR_ENVIO_TOKEN"),
    ).toBe(true);
  });

  it("melhorenvio com token parseia", () => {
    const result = refinedEnvSchema.safeParse({
      ...BASE,
      NODE_ENV: "test",
      SHIPPING_PROVIDER: "melhorenvio",
      MELHOR_ENVIO_TOKEN: "tok-de-teste",
    });
    expect(result.success).toBe(true);
  });
});
