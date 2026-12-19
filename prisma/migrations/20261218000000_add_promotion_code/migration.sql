-- AlterTable
ALTER TABLE "Promotion" ADD COLUMN "code" TEXT;

-- Backfill existing promotions with deterministic, unique management codes
UPDATE "Promotion"
SET "code" = 'PROMO-' || printf('%04d', (
  SELECT COUNT(*)
  FROM "Promotion" AS p2
  WHERE (p2."createdAt" < "Promotion"."createdAt")
     OR (p2."createdAt" = "Promotion"."createdAt" AND p2."id" <= "Promotion"."id")
))
WHERE "code" IS NULL OR TRIM("code") = '';

-- CreateIndex
CREATE UNIQUE INDEX "Promotion_code_key" ON "Promotion"("code");
