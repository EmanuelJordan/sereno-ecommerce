import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Callback da instalação Appmax. Regressão de 2026-08-06: o redirect era
 * montado com `req.nextUrl` e, atrás do proxy, mandava o titular para
 * `https://0.0.0.0:3000/admin` — o fluxo funcionava e terminava numa página de
 * erro do navegador. O destino agora vem sempre de `APP_URL`.
 */

const SECRET = "s3gr3do-install-unitario-000000";

const mocks = vi.hoisted(() => ({ completeAppmaxInstallation: vi.fn() }));

vi.mock("@/server/payments/appmax/config", () => ({
  getAppmaxInstallSecret: () => SECRET,
}));

vi.mock("@/server/payments/appmax/install.service", () => ({
  completeAppmaxInstallation: mocks.completeAppmaxInstallation,
}));

const { GET } = await import("@/app/api/appmax/callback/[secret]/route");

type Ctx = { params: Promise<{ secret: string }> };
const ctx = (secret: string): Ctx => ({ params: Promise.resolve({ secret }) });

function req(token: string | null, secret = SECRET) {
  const url = new URL(`http://interno:3000/api/appmax/callback/${secret}`);
  if (token) url.searchParams.set("token", token);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new Request(url) as any;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("callback da instalação Appmax", () => {
  it("manda o titular para o APP_URL após concluir, não para o host interno", async () => {
    mocks.completeAppmaxInstallation.mockResolvedValue(undefined);

    const res = await GET(req("hash-de-uso-unico"), ctx(SECRET));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/admin?appmax=instalado",
    );
  });

  it("usa o APP_URL também quando a troca falha", async () => {
    mocks.completeAppmaxInstallation.mockRejectedValue(new Error("500 Appmax"));

    const res = await GET(req("hash-de-uso-unico"), ctx(SECRET));

    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/admin?appmax=erro",
    );
  });

  it("recusa segredo de path errado e callback sem token", async () => {
    const errado = await GET(req("t", "outro-segredo"), ctx("outro-segredo"));
    const semToken = await GET(req(null), ctx(SECRET));

    expect(errado.status).toBe(401);
    expect(semToken.status).toBe(400);
    expect(mocks.completeAppmaxInstallation).not.toHaveBeenCalled();
  });
});
