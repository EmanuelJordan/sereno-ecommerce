import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { SESSION_COOKIE } from "@/server/auth/constants";

const url = (path: string) => `http://localhost:3000${path}`;

describe("proxy — CSP com nonce", () => {
  it("injeta Content-Security-Policy com nonce na resposta", () => {
    const res = proxy(new NextRequest(url("/")));
    const csp = res.headers.get("content-security-policy");
    expect(csp).toBeTruthy();
    expect(csp).toMatch(/script-src[^;]*'nonce-[^']+'/);
    expect(csp).toContain("'strict-dynamic'");
    expect(res.status).not.toBe(307); // não é redirect
  });

  it("gera um nonce diferente a cada request", () => {
    const grab = () =>
      proxy(new NextRequest(url("/termos")))
        .headers.get("content-security-policy")!
        .match(/'nonce-([^']+)'/)![1];
    expect(grab()).not.toBe(grab());
  });
});

describe("proxy — portão de /admin", () => {
  it("sem cookie de sessão → redireciona para /login com retorno", () => {
    const res = proxy(new NextRequest(url("/admin/orders")));
    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("redirect")).toBe("/admin/orders");
  });

  it("com cookie de sessão → segue (não redireciona) e recebe CSP", () => {
    const req = new NextRequest(url("/admin/orders"), {
      headers: { cookie: `${SESSION_COOKIE}=qualquer-token` },
    });
    const res = proxy(req);
    expect(res.status).not.toBe(307);
    expect(res.headers.get("content-security-policy")).toBeTruthy();
  });
});
