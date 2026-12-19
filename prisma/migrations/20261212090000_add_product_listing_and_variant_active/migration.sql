ALTER TABLE "Product" ADD COLUMN "isListed" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ProductVariant" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX "Product_isListed_deletedAt_idx" ON "Product"("isListed", "deletedAt");
