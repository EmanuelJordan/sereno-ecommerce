import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "@/server/security/crypto";

/**
 * Cifragem AES-256-GCM de PII (Fase 5) — usada para o CPF no snapshot do pedido.
 */
describe("crypto AES-256-GCM", () => {
  it("round-trip: decrypt(encrypt(x)) === x", () => {
    const cpf = "39053344705";
    expect(decrypt(encrypt(cpf))).toBe(cpf);
  });

  it("cifrar o mesmo texto duas vezes gera saídas diferentes (IV aleatório)", () => {
    expect(encrypt("11144477735")).not.toBe(encrypt("11144477735"));
  });

  it("rejeita envelope adulterado (autenticação GCM)", () => {
    const enc = encrypt("segredo");
    const parts = enc.split(".");
    const tampered = [parts[0], parts[1], parts[2], "QUJD"].join(".");
    expect(() => decrypt(tampered)).toThrow();
  });

  it("rejeita versão/formato desconhecido", () => {
    expect(() => decrypt("9.a.b.c")).toThrow();
    expect(() => decrypt("naoehvalido")).toThrow();
  });
});
