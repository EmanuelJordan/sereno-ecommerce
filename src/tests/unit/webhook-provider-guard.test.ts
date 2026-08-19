import { describe, expect, it } from "vitest";
import { isWebhookProviderEnabled } from "@/server/payments/registry";

/**
 * Go-live: em produção o provider `mock` não é superfície pública de webhook —
 * a rota responde o MESMO 404 de provedor desconhecido (fail-closed, sem vazar
 * que o adapter existe no bundle).
 */
describe("isWebhookProviderEnabled", () => {
  it("mock existe fora de produção (dev/testes)", () => {
    expect(isWebhookProviderEnabled("mock", false)).toBe(true);
  });

  it("mock NÃO existe em produção", () => {
    expect(isWebhookProviderEnabled("mock", true)).toBe(false);
  });

  it("appmax existe nos dois ambientes", () => {
    expect(isWebhookProviderEnabled("appmax", false)).toBe(true);
    expect(isWebhookProviderEnabled("appmax", true)).toBe(true);
  });

  it("provedor desconhecido nunca existe", () => {
    expect(isWebhookProviderEnabled("stripe", false)).toBe(false);
    expect(isWebhookProviderEnabled("stripe", true)).toBe(false);
  });
});
