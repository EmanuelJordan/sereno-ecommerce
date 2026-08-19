import { describe, expect, it } from "vitest";
import { DiscountType } from "@/generated/prisma/enums";
import { ServiceError } from "@/server/services/errors";
import {
  assertCouponUsable,
  computeCouponDiscount,
  type CouponRules,
} from "@/server/services/coupon.service";

/**
 * Lógica pura de cupom (Fase 7): cálculo do desconto e as regras que não dependem
 * do usuário (janela, subtotal mínimo, limite global). As regras por usuário
 * (limite por conta, primeira compra) e o resgate são cobertos na integração.
 */

const PERCENT: Pick<CouponRules, "discountType" | "discountValue" | "maxDiscountCents"> = {
  discountType: DiscountType.PERCENTAGE,
  discountValue: 10,
  maxDiscountCents: null,
};

describe("computeCouponDiscount", () => {
  it("percentual: 10% de R$ 200,00 = R$ 20,00", () => {
    expect(computeCouponDiscount(PERCENT, 20000)).toBe(2000);
  });

  it("percentual com teto (maxDiscountCents) limita o desconto", () => {
    expect(
      computeCouponDiscount({ ...PERCENT, maxDiscountCents: 1500 }, 20000),
    ).toBe(1500);
  });

  it("percentual arredonda para baixo (centavos inteiros)", () => {
    // 10% de 1999 = 199.9 → 199
    expect(computeCouponDiscount({ ...PERCENT, discountValue: 10 }, 1999)).toBe(199);
  });

  it("fixo: desconta o valor em centavos", () => {
    expect(
      computeCouponDiscount(
        { discountType: DiscountType.FIXED, discountValue: 3000, maxDiscountCents: null },
        20000,
      ),
    ).toBe(3000);
  });

  it("nunca desconta mais que o subtotal (total não fica negativo)", () => {
    expect(
      computeCouponDiscount(
        { discountType: DiscountType.FIXED, discountValue: 999999, maxDiscountCents: null },
        5000,
      ),
    ).toBe(5000);
  });
});

const NOW = new Date("2026-07-20T12:00:00Z");

function rules(over: Partial<CouponRules> = {}): CouponRules {
  return {
    discountType: DiscountType.PERCENTAGE,
    discountValue: 10,
    maxDiscountCents: null,
    minOrderCents: null,
    maxRedemptions: null,
    timesRedeemed: 0,
    startsAt: null,
    expiresAt: null,
    active: true,
    ...over,
  };
}

/** Devolve o `code` do ServiceError lançado (ou null se não lançou). */
function usableError(coupon: CouponRules, subtotalCents: number): string | null {
  try {
    assertCouponUsable(coupon, { subtotalCents, now: NOW });
    return null;
  } catch (err) {
    if (err instanceof ServiceError) return err.code;
    throw err;
  }
}

describe("assertCouponUsable", () => {
  it("cupom válido não lança", () => {
    expect(usableError(rules(), 10000)).toBeNull();
  });

  it("inativo → coupon_not_active", () => {
    expect(usableError(rules({ active: false }), 10000)).toBe("coupon_not_active");
  });

  it("antes de startsAt → coupon_not_active", () => {
    expect(
      usableError(rules({ startsAt: new Date("2026-08-01T00:00:00Z") }), 10000),
    ).toBe("coupon_not_active");
  });

  it("depois de expiresAt → coupon_not_active", () => {
    expect(
      usableError(rules({ expiresAt: new Date("2026-07-01T00:00:00Z") }), 10000),
    ).toBe("coupon_not_active");
  });

  it("dentro da janela [startsAt, expiresAt) não lança", () => {
    expect(
      usableError(
        rules({
          startsAt: new Date("2026-07-01T00:00:00Z"),
          expiresAt: new Date("2026-08-01T00:00:00Z"),
        }),
        10000,
      ),
    ).toBeNull();
  });

  it("subtotal abaixo do mínimo → coupon_min_order", () => {
    expect(usableError(rules({ minOrderCents: 20000 }), 10000)).toBe(
      "coupon_min_order",
    );
  });

  it("limite global atingido → coupon_limit_reached", () => {
    expect(
      usableError(rules({ maxRedemptions: 5, timesRedeemed: 5 }), 10000),
    ).toBe("coupon_limit_reached");
  });
});
