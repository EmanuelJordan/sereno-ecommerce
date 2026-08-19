import { describe, expect, it } from "vitest";
import { customerDataGuardError } from "@/server/services/checkout.service";
import { ServiceError } from "@/server/services/errors";

/**
 * Guard CEDO de dados do cliente: CPF e telefone com DDD são obrigatórios em
 * TODO pedido (independente do gateway). Rejeita ANTES de qualquer escrita — sem
 * ele, um POST sem CPF criava pedido órfão persistindo PII (minimização de
 * dados/LGPD).
 */

const addr = (phone?: string) => ({
  recipientName: "Marina",
  cep: "90010000",
  street: "Rua",
  number: "1",
  district: "Centro",
  city: "POA",
  state: "RS",
  ...(phone ? { phone } : {}),
});

describe("customerDataGuardError", () => {
  it("sem CPF → ServiceError 422 charge_invalid", () => {
    const err = customerDataGuardError({
      cpf: undefined,
      shippingAddress: addr("51999998888"),
    });
    expect(err).toBeInstanceOf(ServiceError);
    expect(err?.code).toBe("charge_invalid");
    expect(err?.status).toBe(422);
  });

  it("sem telefone → ServiceError 422", () => {
    expect(
      customerDataGuardError({ cpf: "52998224725", shippingAddress: addr() })?.code,
    ).toBe("charge_invalid");
  });

  it("telefone sem DDD (poucos dígitos) → ServiceError 422", () => {
    expect(
      customerDataGuardError({
        cpf: "52998224725",
        shippingAddress: addr("99999"),
      })?.code,
    ).toBe("charge_invalid");
  });

  it("com CPF e telefone com DDD → passa", () => {
    expect(
      customerDataGuardError({
        cpf: "52998224725",
        shippingAddress: addr("(51) 99999-8888"),
      }),
    ).toBeNull();
  });
});
