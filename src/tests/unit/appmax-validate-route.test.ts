import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Rota de validação da instalação Appmax como função pura (config e serviço
 * mockados). Prova o contrato aprendido em 2026-08-06: a Appmax **sonda** essa
 * URL sem handshake, e recusar a sonda reprova o aplicativo inteiro — mas
 * gravar credencial continua exigindo a `external_key` que nós emitimos.
 */

const SECRET = "s3gr3do-install-unitario-000000";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const mocks = vi.hoisted(() => ({ handleAppmaxHealthCheck: vi.fn() }));

vi.mock("@/server/payments/appmax/config", () => ({
  getAppmaxInstallSecret: () => SECRET,
}));

vi.mock("@/server/payments/appmax/install.service", () => {
  class InstallValidationError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "InstallValidationError";
    }
  }
  return {
    InstallValidationError,
    handleAppmaxHealthCheck: mocks.handleAppmaxHealthCheck,
  };
});

const { GET, POST } = await import(
  "@/app/api/appmax/validate/[secret]/route"
);
const { InstallValidationError } = await import(
  "@/server/payments/appmax/install.service"
);

type Ctx = { params: Promise<{ secret: string }> };
const ctx = (secret: string): Ctx => ({ params: Promise.resolve({ secret }) });

function post(body: string, secret = SECRET) {
  return new Request(`http://localhost/api/appmax/validate/${secret}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("URL de validação Appmax", () => {
  it("responde a sonda GET com UUID novo a cada chamada", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = () => GET(new Request("http://localhost/x") as any, ctx(SECRET));

    const first = await call();
    const second = await call();
    expect(first.status).toBe(200);
    const a = (await first.json()).external_id;
    const b = (await second.json()).external_id;
    expect(a).toMatch(UUID_RE);
    expect(b).toMatch(UUID_RE);
    expect(a).not.toBe(b); // "valor dinâmico a cada instalação" (painel Appmax)
  });

  it("responde 200 + UUID a sonda POST sem handshake, sem gravar nada", async () => {
    mocks.handleAppmaxHealthCheck.mockRejectedValue(
      new InstallValidationError("external_key não confere."),
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(post('{"ping":true}') as any, ctx(SECRET));

    expect(res.status).toBe(200);
    expect((await res.json()).external_id).toMatch(UUID_RE);
  });

  it("responde 200 + UUID quando o corpo nem é JSON", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(post("não sou json") as any, ctx(SECRET));

    expect(res.status).toBe(200);
    expect((await res.json()).external_id).toMatch(UUID_RE);
    expect(mocks.handleAppmaxHealthCheck).not.toHaveBeenCalled();
  });

  it("devolve o external_id PERSISTIDO no health check de verdade", async () => {
    mocks.handleAppmaxHealthCheck.mockResolvedValue({
      external_id: "11111111-2222-3333-4444-555555555555",
    });

    const res = await POST(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      post('{"external_key":"k","client_id":"c","client_secret":"s"}') as any,
      ctx(SECRET),
    );

    expect(res.status).toBe(200);
    expect((await res.json()).external_id).toBe(
      "11111111-2222-3333-4444-555555555555",
    );
  });

  it("recusa segredo de path errado — em GET e em POST", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = await GET(new Request("http://localhost/x") as any, ctx("errado"));
    const p = await POST(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      post("{}", "errado") as any,
      ctx("errado"),
    );

    expect(g.status).toBe(401);
    expect(p.status).toBe(401);
    expect(mocks.handleAppmaxHealthCheck).not.toHaveBeenCalled();
  });
});
