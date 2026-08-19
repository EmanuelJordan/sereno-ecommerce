import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as me } from "@/app/api/auth/me/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as register } from "@/app/api/auth/register/route";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { requireAdminRequest, requireUserRequest } from "@/server/auth/guards";
import { db } from "@/server/db";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Integração da Fase 2 (auth) contra o `sereno_test`. Exercita os route
 * handlers como funções: construímos um NextRequest e inspecionamos a resposta
 * (status, envelope e cookies). O banco é truncado antes de cada teste
 * (setup.db.ts); aqui também zeramos os rate limiters (estado em memória).
 */

const ORIGIN = "http://localhost:3000";
const url = (path: string) => `${ORIGIN}${path}`;

function postJson(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new NextRequest(url(path), {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
}

function authedGet(path: string, token: string) {
  return new NextRequest(url(path), {
    method: "GET",
    headers: { cookie: `${SESSION_COOKIE}=${token}` },
  });
}

function authedPost(path: string, token: string) {
  return new NextRequest(url(path), {
    method: "POST",
    headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE}=${token}` },
  });
}

function cookieReq(token: string) {
  return new NextRequest(url("/x"), {
    headers: { cookie: `${SESSION_COOKIE}=${token}` },
  });
}

const VALID = {
  email: "cliente@example.com",
  password: "senha-super-123",
  acceptTerms: true as const,
};

async function registerCustomer(email = VALID.email): Promise<string> {
  const res = await register(postJson("/api/auth/register", { ...VALID, email }));
  expect(res.status).toBe(201);
  const token = res.cookies.get(SESSION_COOKIE)?.value;
  expect(token).toBeTruthy();
  return token as string;
}

beforeEach(() => {
  resetAllRateLimiters();
});

describe("auth — cadastro, login, sessão (Fase 2)", () => {
  it("register → me → logout → me (401): ciclo completo de sessão", async () => {
    const regRes = await register(postJson("/api/auth/register", VALID));
    expect(regRes.status).toBe(201);
    const regBody = await regRes.json();
    expect(regBody.ok).toBe(true);
    expect(regBody.data.email).toBe(VALID.email);
    expect(regBody.data.role).toBe("CUSTOMER");
    // DTO seguro: nunca vaza hash/CPF.
    expect(regBody.data.passwordHash).toBeUndefined();
    expect(regBody.data.cpfEncrypted).toBeUndefined();

    const token = regRes.cookies.get(SESSION_COOKIE)?.value as string;
    expect(token).toBeTruthy();

    // /me com o cookie devolve o usuário.
    const meRes = await me(authedGet("/api/auth/me", token));
    expect(meRes.status).toBe(200);
    expect((await meRes.json()).data.email).toBe(VALID.email);

    // logout apaga a sessão do banco e limpa o cookie.
    const outRes = await logout(authedPost("/api/auth/logout", token));
    expect(outRes.status).toBe(200);
    expect(outRes.cookies.get(SESSION_COOKIE)?.value).toBe("");
    expect(await db.session.count()).toBe(0);

    // Sessão invalidada: /me agora 401.
    const me2 = await me(authedGet("/api/auth/me", token));
    expect(me2.status).toBe(401);
  });

  it("login: senha errada e e-mail inexistente falham com a MESMA mensagem genérica", async () => {
    await registerCustomer();

    const badPass = await login(
      postJson("/api/auth/login", { email: VALID.email, password: "errada-999" }),
    );
    expect(badPass.status).toBe(401);
    expect((await badPass.json()).error.code).toBe("invalid_credentials");

    const unknown = await login(
      postJson("/api/auth/login", {
        email: "naoexiste@example.com",
        password: "qualquer-999",
      }),
    );
    expect(unknown.status).toBe(401);
    expect((await unknown.json()).error.code).toBe("invalid_credentials");

    // Credenciais corretas abrem sessão.
    const good = await login(
      postJson("/api/auth/login", {
        email: VALID.email,
        password: VALID.password,
      }),
    );
    expect(good.status).toBe(200);
    expect(good.cookies.get(SESSION_COOKIE)?.value).toBeTruthy();
  });

  it("rate limit: bloqueia após 5 tentativas de login e envia Retry-After", async () => {
    await registerCustomer();

    for (let i = 0; i < 5; i++) {
      const r = await login(
        postJson("/api/auth/login", { email: VALID.email, password: "errada-000" }),
      );
      expect(r.status).toBe(401);
    }

    const blocked = await login(
      postJson("/api/auth/login", { email: VALID.email, password: "errada-000" }),
    );
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("rate_limited");
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
  });

  it("rate limit por IP: barra password spraying (muitas contas, mesmo IP)", async () => {
    // 30 e-mails distintos passam pelo balde fino (por IP+e-mail), mas o balde
    // grosso por IP (limite 30) estoura na 31ª — o balde fino sozinho não pegaria.
    for (let i = 0; i < 30; i++) {
      const r = await login(
        postJson("/api/auth/login", {
          email: `spray${i}@example.com`,
          password: "qualquer-000",
        }),
      );
      expect(r.status).toBe(401);
    }

    const blocked = await login(
      postJson("/api/auth/login", {
        email: "spray-final@example.com",
        password: "qualquer-000",
      }),
    );
    expect(blocked.status).toBe(429);
  });

  it("guard: bloqueia CUSTOMER no admin (403) e libera ADMIN", async () => {
    const token = await registerCustomer();

    // CUSTOMER autentica como usuário...
    const asUser = await requireUserRequest(cookieReq(token));
    expect(asUser.ok).toBe(true);

    // ...mas é barrado no guard de admin.
    const asAdmin = await requireAdminRequest(cookieReq(token));
    expect(asAdmin.ok).toBe(false);
    if (!asAdmin.ok) expect(asAdmin.response.status).toBe(403);

    // Promovido a ADMIN, passa.
    await db.user.update({
      where: { email: VALID.email },
      data: { role: "ADMIN" },
    });
    const promoted = await requireAdminRequest(cookieReq(token));
    expect(promoted.ok).toBe(true);

    // Sem cookie → 401.
    const anon = await requireAdminRequest(new NextRequest(url("/x")));
    expect(anon.ok).toBe(false);
    if (!anon.ok) expect(anon.response.status).toBe(401);
  });

  it("cadastro duplicado responde 409 email_taken", async () => {
    await registerCustomer();
    const dup = await register(
      postJson("/api/auth/register", { ...VALID, password: "outra-senha-1" }),
    );
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.code).toBe("email_taken");
  });

  it("validação: termos não aceitos e senha curta → 422", async () => {
    const noTerms = await register(
      postJson("/api/auth/register", {
        email: "a@example.com",
        password: VALID.password,
        acceptTerms: false,
      }),
    );
    expect(noTerms.status).toBe(422);

    const shortPass = await register(
      postJson("/api/auth/register", {
        email: "b@example.com",
        password: "curta",
        acceptTerms: true,
      }),
    );
    expect(shortPass.status).toBe(422);
  });

  it("origin-check: POST de origem diferente é bloqueado (403)", async () => {
    const res = await register(
      postJson("/api/auth/register", VALID, { origin: "https://evil.example" }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("bad_origin");
  });

  it("renovação deslizante: /me estende a validade e reescreve o cookie", async () => {
    const token = await registerCustomer();

    // Empurra a sessão para dentro do limiar de renovação (falta ~1 dia).
    await db.session.updateMany({
      data: { expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });

    const res = await me(authedGet("/api/auth/me", token));
    expect(res.status).toBe(200);

    // Mesmo token, validade estendida no cookie...
    const refreshed = res.cookies.get(SESSION_COOKIE);
    expect(refreshed?.value).toBe(token);

    // ...e no banco (bem além de 20 dias).
    const session = await db.session.findFirst();
    expect(session!.expiresAt.getTime()).toBeGreaterThan(
      Date.now() + 20 * 24 * 60 * 60 * 1000,
    );
  });
});
