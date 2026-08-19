import { describe, expect, it } from "vitest";
import {
  generateSessionToken,
  hashToken,
  safeEqualHex,
} from "@/server/auth/tokens";

describe("tokens de sessão", () => {
  it("gera tokens únicos, url-safe e de alta entropia", () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/); // base64url
    expect(a.length).toBeGreaterThanOrEqual(43); // 32 bytes → 43 chars
  });

  it("hashToken é SHA-256 hex determinístico", () => {
    const token = "meu-token-secreto";
    const hash = hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hash); // determinístico
    expect(hashToken("outro-token")).not.toBe(hash);
  });

  it("safeEqualHex compara em tempo constante", () => {
    const hash = hashToken("x");
    expect(safeEqualHex(hash, hash)).toBe(true);
    expect(safeEqualHex(hash, hashToken("y"))).toBe(false);
    expect(safeEqualHex("aa", "aabb")).toBe(false); // tamanhos diferentes
  });
});
