-- Dual-wallet separation (prepaid cash wallet vs T1-T8 rebate points),
-- cost tax-basis metadata, and OrderItem points allocation/reversal snapshots.

ALTER TABLE "User" ADD COLUMN "cash_wallet_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "rebate_points" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "pending_rebate_points" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ResearchGroup" ADD COLUMN "cash_wallet_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ResearchGroup" ADD COLUMN "rebate_points" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "PointsLog" ADD COLUMN "wallet_type" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE "PointsLog" ADD COLUMN "expires_at" DATETIME;
ALTER TABLE "PointsLog" ADD COLUMN "expired_at" DATETIME;
CREATE INDEX "PointsLog_wallet_type_expires_at_idx" ON "PointsLog"("wallet_type", "expires_at");

ALTER TABLE "GroupPointsLog" ADD COLUMN "wallet_type" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE "GroupPointsLog" ADD COLUMN "expires_at" DATETIME;
ALTER TABLE "GroupPointsLog" ADD COLUMN "expired_at" DATETIME;
CREATE INDEX "GroupPointsLog_wallet_type_expires_at_idx" ON "GroupPointsLog"("wallet_type", "expires_at");

ALTER TABLE "Product" ADD COLUMN "cost_tax_basis" TEXT;
ALTER TABLE "Product" ADD COLUMN "cost_vat_rate" REAL;

ALTER TABLE "ProductVariant" ADD COLUMN "cost_tax_basis" TEXT;
ALTER TABLE "ProductVariant" ADD COLUMN "cost_vat_rate" REAL;

ALTER TABLE "Order" ADD COLUMN "cash_wallet_cents_used" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "cash_wallet_cents_refunded" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "rebate_points_used" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "rebate_points_refunded" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "rebate_points_earned" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "rebate_points_clawed_back" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "rebate_points_policy_version" TEXT;

ALTER TABLE "OrderItem" ADD COLUMN "margin_tier" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "real_time_margin_bps" INTEGER;
ALTER TABLE "OrderItem" ADD COLUMN "rebate_points_allocated" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "cash_wallet_cents_allocated" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "line_cash_paid_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "rebate_points_earned" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "rebate_points_refunded" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "cash_wallet_cents_refunded" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "rebate_points_clawed_back" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "returned_quantity" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "points_snapshot" TEXT;
