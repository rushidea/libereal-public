ALTER TABLE "Product" ADD COLUMN "loginOnly" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Product_loginOnly_isListed_deletedAt_idx" ON "Product"("loginOnly", "isListed", "deletedAt");
