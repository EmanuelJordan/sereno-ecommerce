import { describe, expect, it } from "vitest";
import { fakeVerify, hashPassword, verifyPassword } from "@/server/auth/password";

describe("password (Argon2id)", () => {
  it("faz hash e verifica a senha correta", async () => {
    const hash = await hashPassword("senha-correta-123");
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, "senha-correta-123")).toBe(true);
  });

  it("rejeita senha errada", async () => {
    const hash = await hashPassword("senha-correta-123");
    expect(await verifyPassword(hash, "senha-ERRADA")).toBe(false);
  });

  it("não lança com hash malformado — retorna false", async () => {
    expect(await verifyPassword("isto-não-é-um-hash", "x")).toBe(false);
  });

  it("o mesmo texto gera hashes diferentes (sal aleatório)", async () => {
    const a = await hashPassword("mesma-senha");
    const b = await hashPassword("mesma-senha");
    expect(a).not.toBe(b);
  });

  it("fakeVerify roda sem lançar", async () => {
    await expect(fakeVerify("qualquer-coisa")).resolves.toBeUndefined();
  });
});
