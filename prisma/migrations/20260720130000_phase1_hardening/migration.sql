-- Fase 1 — hardening pós-review.
-- 1) Índices/constraints derivados do schema (Payment único por provedor;
--    OrderStatusHistory.createdByUser vira FK real com índice).
-- 2) CHECK constraints de integridade (defense-in-depth): a aplicação valida
--    antes, mas o banco é o backstop final contra quantidade/dinheiro negativos
--    e faixa de cupom inválida (itens do pentest da Fase 9).

-- CreateIndex
CREATE INDEX "OrderStatusHistory_createdByUserId_idx" ON "OrderStatusHistory"("createdByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_externalId_key" ON "Payment"("provider", "externalId");

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── CHECK constraints (integridade de valores) ──────────────────────────────

ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_priceCents_check" CHECK ("priceCents" >= 0),
  ADD CONSTRAINT "ProductVariant_compareAtPriceCents_check" CHECK ("compareAtPriceCents" IS NULL OR "compareAtPriceCents" >= 0),
  ADD CONSTRAINT "ProductVariant_stockQuantity_check" CHECK ("stockQuantity" >= 0),
  ADD CONSTRAINT "ProductVariant_position_check" CHECK ("position" >= 0);

ALTER TABLE "CartItem"
  ADD CONSTRAINT "CartItem_quantity_check" CHECK ("quantity" > 0);

ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_quantity_check" CHECK ("quantity" > 0),
  ADD CONSTRAINT "OrderItem_unitPriceCents_check" CHECK ("unitPriceCents" >= 0),
  ADD CONSTRAINT "OrderItem_totalCents_check" CHECK ("totalCents" >= 0);

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_subtotalCents_check" CHECK ("subtotalCents" >= 0),
  ADD CONSTRAINT "Order_discountCents_check" CHECK ("discountCents" >= 0),
  ADD CONSTRAINT "Order_shippingCents_check" CHECK ("shippingCents" >= 0),
  ADD CONSTRAINT "Order_totalCents_check" CHECK ("totalCents" >= 0);

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amountCents_check" CHECK ("amountCents" >= 0),
  ADD CONSTRAINT "Payment_installments_check" CHECK ("installments" >= 1);

ALTER TABLE "StockMovement"
  ADD CONSTRAINT "StockMovement_delta_check" CHECK ("delta" <> 0);

ALTER TABLE "CouponRedemption"
  ADD CONSTRAINT "CouponRedemption_amountCents_check" CHECK ("amountCents" >= 0);

ALTER TABLE "Coupon"
  ADD CONSTRAINT "Coupon_discountValue_check" CHECK ("discountValue" >= 0),
  ADD CONSTRAINT "Coupon_percentage_range_check" CHECK ("discountType" <> 'PERCENTAGE' OR ("discountValue" >= 1 AND "discountValue" <= 100)),
  ADD CONSTRAINT "Coupon_maxDiscountCents_check" CHECK ("maxDiscountCents" IS NULL OR "maxDiscountCents" >= 0),
  ADD CONSTRAINT "Coupon_minOrderCents_check" CHECK ("minOrderCents" IS NULL OR "minOrderCents" >= 0),
  ADD CONSTRAINT "Coupon_maxRedemptions_check" CHECK ("maxRedemptions" IS NULL OR "maxRedemptions" >= 0),
  ADD CONSTRAINT "Coupon_maxRedemptionsPerUser_check" CHECK ("maxRedemptionsPerUser" IS NULL OR "maxRedemptionsPerUser" >= 0),
  ADD CONSTRAINT "Coupon_timesRedeemed_check" CHECK ("timesRedeemed" >= 0);
