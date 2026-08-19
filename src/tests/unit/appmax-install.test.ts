import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Fluxo de instalação Appmax (a integração Appmax) com banco e HTTP mockados.
 *
 * A suíte guarda as duas lições que custaram a instalação de produção:
 *
 *  - **2026-08-06**: guardávamos só a ÚLTIMA `external_key`. Três health checks
 *    REAIS da Appmax chegaram referentes a uma autorização anterior, foram
 *    recusados por "external_key não confere" e as credenciais do merchant
 *    (entregues UMA única vez) foram para o lixo. Agora cada autorização vira
 *    uma linha em `GatewayInstallAttempt` e qualquer uma delas autentica.
 *  - **2026-08-07**: o erro do `/app/client/generate` é genérico. Se o health
 *    check já concluiu, a falha dele não pode virar erro nosso.
 *
 * E o de sempre: o hash e o `client_secret` só existem cifrados no banco.
 */

const APP_UUID = "11111111-2222-3333-4444-555555555555";
const HASH = "cc38532195531954f87b550231781aae5559b64b";
const EXTERNAL_KEY_ANTIGA = "aaaaaaaa-1111-2222-3333-444444444444";

const mocks = vi.hoisted(() => {
  const gatewayInstallation = {
    upsert: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  };
  const gatewayInstallAttempt = {
    create: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  };
  const adminAuditLog = { create: vi.fn() };
  const db = {
    gatewayInstallation,
    gatewayInstallAttempt,
    adminAuditLog,
    $transaction: vi.fn(
      async (cb: (tx: unknown) => Promise<unknown>) => await cb(db),
    ),
  };
  return {
    db,
    appmaxRequest: vi.fn(),
    getAppToken: vi.fn(async () => "app-token"),
  };
});

vi.mock("@/server/db", () => ({ db: mocks.db }));

vi.mock("@/server/payments/appmax/client", () => ({
  appmaxRequest: mocks.appmaxRequest,
  getAppToken: mocks.getAppToken,
}));

vi.mock("@/server/payments/appmax/config", () => ({
  getAppmaxHosts: () => ({
    authUrl: "https://auth.test",
    apiUrl: "https://api.test",
    adminUrl: "https://admin.test",
  }),
  getAppmaxAppCredentials: () => ({
    uuid: APP_UUID,
    numericalId: 123,
    clientId: "app-client-id",
    clientSecret: "app-client-secret",
  }),
  getAppmaxAppNumericalId: () => 123,
  getAppmaxInstallSecret: () => "s3gr3do-install-unitario-000000",
}));

const {
  InstallHashUnavailableError,
  InstallValidationError,
  beginAppmaxInstallation,
  completeAppmaxInstallation,
  completeAppmaxInstallationFromStore,
  handleAppmaxHealthCheck,
} = await import("@/server/payments/appmax/install.service");
const { decrypt, encrypt } = await import("@/server/security/crypto");

const ACTOR = { userId: "admin-1", ip: "203.0.113.7", userAgent: "vitest" };

/** Payload real do health check (§3-B): traz as credenciais do merchant. */
const healthCheck = (externalKey: string) => ({
  app_id: 123,
  client_id: "merchant-client-id",
  client_secret: "merchant-client-secret",
  external_key: externalKey,
});

const instalada = () => ({
  clientId: "merchant-client-id",
  clientSecretEncrypted: encrypt("merchant-client-secret"),
  externalId: "99999999-8888-7777-6666-555555555555",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.db.gatewayInstallation.upsert.mockResolvedValue({ id: "inst-1" });
  mocks.db.gatewayInstallation.update.mockResolvedValue({ id: "inst-1" });
  mocks.db.gatewayInstallation.findUnique.mockResolvedValue({ id: "inst-1" });
  mocks.db.gatewayInstallAttempt.create.mockResolvedValue({ id: "att-1" });
  mocks.db.gatewayInstallAttempt.update.mockResolvedValue({ id: "att-1" });
  mocks.getAppToken.mockResolvedValue("app-token");
});

describe("beginAppmaxInstallation", () => {
  it("registra a tentativa com o hash cifrado e TTL de 1 h", async () => {
    mocks.appmaxRequest.mockResolvedValue({ data: { token: HASH } });

    const before = Date.now();
    const { redirectUrl } = await beginAppmaxInstallation(ACTOR);
    const after = Date.now();

    expect(redirectUrl).toBe(`https://admin.test/appstore/integration/${HASH}`);

    const { data } = mocks.db.gatewayInstallAttempt.create.mock.calls[0]![0];
    // Em claro no banco, nunca: o hash vale as credenciais do merchant.
    expect(data.installHashEncrypted).not.toContain(HASH);
    expect(decrypt(data.installHashEncrypted)).toBe(HASH);
    const ttl = data.hashExpiresAt.getTime();
    expect(ttl).toBeGreaterThanOrEqual(before + 60 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(after + 60 * 60 * 1000);

    // A external_key enviada à Appmax é a mesma gravada na tentativa.
    const authorize = mocks.appmaxRequest.mock.calls[0]![2].body;
    expect(data.externalKey).toBe(authorize.external_key);
    expect(authorize.app_id).toBe(APP_UUID);
  });
});

describe("handleAppmaxHealthCheck", () => {
  it("aceita a external_key de uma tentativa ANTERIOR e persiste as credenciais", async () => {
    // A regressão de 2026-08-06: uma autorização mais nova já tinha acontecido.
    mocks.db.gatewayInstallAttempt.findUnique.mockResolvedValue({
      id: "att-antiga",
      provider: "appmax",
      createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
    });

    const res = await handleAppmaxHealthCheck(healthCheck(EXTERNAL_KEY_ANTIGA));

    expect(res.external_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(mocks.db.gatewayInstallAttempt.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { externalKey: EXTERNAL_KEY_ANTIGA } }),
    );

    const { update } = mocks.db.gatewayInstallation.upsert.mock.calls[0]![0];
    expect(update.clientId).toBe("merchant-client-id");
    expect(update.clientSecretEncrypted).not.toContain("merchant-client-secret");
    expect(decrypt(update.clientSecretEncrypted)).toBe("merchant-client-secret");
    expect(update.externalId).toBe(res.external_id);
    expect(update.installedAt).toBeInstanceOf(Date);

    // A tentativa fica marcada — é o rastro de qual autorização vingou.
    expect(mocks.db.gatewayInstallAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "att-antiga" } }),
    );
  });

  it("recusa external_key desconhecida sem gravar nada", async () => {
    mocks.db.gatewayInstallAttempt.findUnique.mockResolvedValue(null);

    await expect(
      handleAppmaxHealthCheck(healthCheck("nao-emitida-por-nos")),
    ).rejects.toThrow(InstallValidationError);
    expect(mocks.db.gatewayInstallation.upsert).not.toHaveBeenCalled();
  });

  it("recusa tentativa fora da janela de aceitação (7 dias)", async () => {
    mocks.db.gatewayInstallAttempt.findUnique.mockResolvedValue({
      id: "att-velha",
      provider: "appmax",
      createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
    });

    await expect(
      handleAppmaxHealthCheck(healthCheck(EXTERNAL_KEY_ANTIGA)),
    ).rejects.toThrow(InstallValidationError);
    expect(mocks.db.gatewayInstallation.upsert).not.toHaveBeenCalled();
  });

  it("recusa app_id divergente mesmo com external_key válida", async () => {
    mocks.db.gatewayInstallAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      provider: "appmax",
      createdAt: new Date(),
    });

    await expect(
      handleAppmaxHealthCheck({
        ...healthCheck(EXTERNAL_KEY_ANTIGA),
        app_id: 999,
      }),
    ).rejects.toThrow(InstallValidationError);
    expect(mocks.db.gatewayInstallation.upsert).not.toHaveBeenCalled();
  });

  it("recusa payload sem as credenciais", async () => {
    await expect(handleAppmaxHealthCheck({ ping: true })).rejects.toThrow(
      InstallValidationError,
    );
    expect(mocks.db.gatewayInstallAttempt.findUnique).not.toHaveBeenCalled();
  });
});

describe("completeAppmaxInstallationFromStore (resgate pelo hash)", () => {
  it("recusa quando não há tentativa válida, sem gastar chamada na Appmax", async () => {
    mocks.db.gatewayInstallAttempt.findFirst.mockResolvedValue(null);

    await expect(completeAppmaxInstallationFromStore(ACTOR)).rejects.toThrow(
      InstallHashUnavailableError,
    );
    expect(mocks.appmaxRequest).not.toHaveBeenCalled();
  });

  it("troca o hash guardado pelas credenciais e audita na mesma transação", async () => {
    mocks.db.gatewayInstallAttempt.findFirst.mockResolvedValue({
      installHashEncrypted: encrypt(HASH),
    });
    mocks.appmaxRequest.mockResolvedValue({
      data: {
        client: {
          client_id: "merchant-client-id",
          client_secret: "merchant-client-secret",
        },
      },
    });

    await completeAppmaxInstallationFromStore(ACTOR);

    // Hash decifrado só existe em memória, no corpo da chamada à Appmax.
    expect(mocks.appmaxRequest).toHaveBeenCalledWith(
      "app-token",
      "/app/client/generate",
      { body: { token: HASH } },
    );
    // Só tentativas ainda dentro do TTL entram no resgate.
    const where = mocks.db.gatewayInstallAttempt.findFirst.mock.calls[0]![0]
      .where as { hashExpiresAt: { gt: Date } };
    expect(where.hashExpiresAt.gt).toBeInstanceOf(Date);

    const { data } = mocks.db.gatewayInstallation.update.mock.calls[0]![0];
    expect(decrypt(data.clientSecretEncrypted)).toBe("merchant-client-secret");
    expect(data.installedAt).toBeInstanceOf(Date);

    expect(mocks.db.$transaction).toHaveBeenCalled();
    const audit = mocks.db.adminAuditLog.create.mock.calls[0]![0].data;
    expect(audit).toMatchObject({
      actorUserId: "admin-1",
      action: "gateway.install.complete",
      entityType: "GatewayInstallation",
      entityId: "inst-1",
    });
  });

  it("propaga a falha da Appmax quando a instalação NÃO está de pé", async () => {
    mocks.db.gatewayInstallAttempt.findFirst.mockResolvedValue({
      installHashEncrypted: encrypt(HASH),
    });
    mocks.appmaxRequest.mockRejectedValue(new Error("500 na Appmax"));
    mocks.db.gatewayInstallation.findUnique.mockResolvedValue({
      clientId: null,
      clientSecretEncrypted: null,
      externalId: null,
    });

    await expect(completeAppmaxInstallationFromStore(ACTOR)).rejects.toThrow(
      /500 na Appmax/,
    );
    expect(mocks.db.gatewayInstallation.update).not.toHaveBeenCalled();
  });
});

describe("completeAppmaxInstallation (callback)", () => {
  it("não transforma erro genérico do generate em falha quando o health check já concluiu", async () => {
    mocks.appmaxRequest.mockRejectedValue(
      new Error("re-check your validation URL"),
    );
    mocks.db.gatewayInstallation.findUnique.mockResolvedValue(instalada());

    await expect(completeAppmaxInstallation(HASH)).resolves.toBeUndefined();
    // Nada é sobrescrito: quem gravou foi o health check.
    expect(mocks.db.gatewayInstallation.update).not.toHaveBeenCalled();
  });

  it("propaga o erro quando não há credenciais gravadas", async () => {
    mocks.appmaxRequest.mockRejectedValue(new Error("boom"));
    mocks.db.gatewayInstallation.findUnique.mockResolvedValue({
      clientId: null,
      clientSecretEncrypted: null,
      externalId: null,
    });

    await expect(completeAppmaxInstallation(HASH)).rejects.toThrow(/boom/);
  });
});
