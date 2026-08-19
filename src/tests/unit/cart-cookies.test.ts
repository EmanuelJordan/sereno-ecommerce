import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it } from "vitest";
import { CART_COOKIE } from "@/server/cart/constants";
import { readGuestCartId, writeCartCookie } from "@/server/cart/cookies";

/**
 * Unit da assinatura do cookie de carrinho (Fase 4). Não toca o banco: exercita
 * o round-trip write→read e a resistência a adulteração/forja. O `SESSION_SECRET`
 * vem do setup de env unitário.
 */

/** Escreve o cookie numa resposta e devolve o valor assinado bruto. */
function sign(cartId: string): string {
  const res = NextResponse.json({});
  writeCartCookie(res, cartId);
  return res.cookies.get(CART_COOKIE)!.value;
}

/** Monta um request só com o cookie de carrinho e resolve o id (ou null). */
function readBack(rawCookie: string): string | null {
  const req = new NextRequest("http://localhost:3000/api/cart", {
    headers: { cookie: `${CART_COOKIE}=${rawCookie}` },
  });
  return readGuestCartId(req);
}

const CART_ID = "clcart000000000000000000";

describe("cookie de carrinho — assinatura (Fase 4)", () => {
  it("round-trip: o id assinado é recuperado intacto", () => {
    const signed = sign(CART_ID);
    expect(signed.startsWith(`${CART_ID}.`)).toBe(true); // <id>.<mac>
    expect(readBack(signed)).toBe(CART_ID);
  });

  it("MAC adulterado é rejeitado (null)", () => {
    const signed = sign(CART_ID);
    const last = signed.slice(-1);
    const tampered = signed.slice(0, -1) + (last === "A" ? "B" : "A");
    expect(readBack(tampered)).toBeNull();
  });

  it("id trocado sem reassinar é rejeitado (null)", () => {
    const signed = sign(CART_ID);
    const mac = signed.slice(signed.lastIndexOf(".") + 1);
    // Mantém o MAC, troca o id: a assinatura não confere mais.
    expect(readBack(`clcart111111111111111111.${mac}`)).toBeNull();
  });

  it("valores malformados (sem ponto / vazios) são rejeitados", () => {
    expect(readBack("semponto")).toBeNull();
    expect(readBack(".somente-mac")).toBeNull();
    expect(readBack("")).toBeNull();
  });
});
