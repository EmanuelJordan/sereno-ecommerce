import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  SECURITY_HEADERS,
} from "@/server/security/headers";

describe("SECURITY_HEADERS", () => {
  const byKey = new Map(SECURITY_HEADERS.map((h) => [h.key, h.value]));

  it("inclui os cabeçalhos de segurança essenciais", () => {
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(byKey.get("Strict-Transport-Security")).toContain("max-age=");
    expect(byKey.has("Permissions-Policy")).toBe(true);
  });
});

describe("buildContentSecurityPolicy", () => {
  it("script-src estrito: nonce + strict-dynamic, sem unsafe-inline", () => {
    const csp = buildContentSecurityPolicy("abc123", { isDev: false });
    const scriptSrc = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src"))!;
    expect(scriptSrc).toContain("'nonce-abc123'");
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'"); // só em dev
  });

  it("fecha as diretivas de risco (frame-ancestors/object-src/base-uri)", () => {
    const csp = buildContentSecurityPolicy("n", { isDev: false });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("default-src 'self'");
  });

  it("em dev libera unsafe-eval (stacks de erro do React)", () => {
    const csp = buildContentSecurityPolicy("n", { isDev: true });
    const scriptSrc = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src"))!;
    expect(scriptSrc).toContain("'unsafe-eval'");
  });

  it("defaults Appmax: CDN estática em script-src, mesma origem em connect-src", () => {
    const csp = buildContentSecurityPolicy("n", { isDev: false });
    const directives = csp.split(";").map((s) => s.trim());
    expect(
      directives.find((s) => s.startsWith("script-src")),
    ).toContain("https://scripts.appmax.com.br");
    expect(directives.find((s) => s.startsWith("connect-src"))).toBe(
      "connect-src 'self' https://scripts.appmax.com.br",
    );
  });

  it("gateway de tokenize custom: connect-src recebe SÓ a origem (path fora); script-src mantém a CDN estática", () => {
    const csp = buildContentSecurityPolicy("n", {
      isDev: false,
      appmaxTokenizeUrl:
        "https://2ufaxwvzb7.execute-api.us-east-1.amazonaws.com/development",
    });
    const directives = csp.split(";").map((s) => s.trim());
    // Origem sem path: CSP só faz prefix-match de path com barra final —
    // colocar a URL inteira quebraria o fetch de /development/v1/... .
    expect(directives.find((s) => s.startsWith("connect-src"))).toBe(
      "connect-src 'self' https://2ufaxwvzb7.execute-api.us-east-1.amazonaws.com",
    );
    // O SDK estático (se um dia for carregado) continua vindo da CDN oficial.
    expect(
      directives.find((s) => s.startsWith("script-src")),
    ).toContain("https://scripts.appmax.com.br");
  });
});
