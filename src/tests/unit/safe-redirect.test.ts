import { describe, expect, it } from "vitest";
import { safeRedirect } from "@/lib/safe-redirect";

const BASE = "http://localhost:3000";

describe("safeRedirect (anti open-redirect)", () => {
  it("mantém caminhos internos", () => {
    expect(safeRedirect("/admin", BASE)).toBe("/admin");
    expect(safeRedirect("/admin/orders?status=PAID", BASE)).toBe(
      "/admin/orders?status=PAID",
    );
  });

  it("rejeita alvos que resolvem para outra origem", () => {
    expect(safeRedirect("//evil.com", BASE)).toBe("/admin");
    expect(safeRedirect("/\\evil.com", BASE)).toBe("/admin"); // bypass de barra invertida
    expect(safeRedirect("https://evil.com/phish", BASE)).toBe("/admin");
    expect(safeRedirect("http://evil.com", BASE)).toBe("/admin");
  });

  it("vazio/nulo → default seguro", () => {
    expect(safeRedirect(null, BASE)).toBe("/admin");
    expect(safeRedirect("", BASE)).toBe("/admin");
  });

  it("uma referência relativa resolve para a própria origem (permitida)", () => {
    // Não é open-redirect: fica na mesma origem.
    expect(safeRedirect("orders", BASE)).toBe("/orders");
  });
});
