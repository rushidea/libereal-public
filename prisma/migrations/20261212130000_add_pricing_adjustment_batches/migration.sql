-- Preserve existing history and foreign keys. A NULL amount represents a cleared price.
CREATE TABLE "new_ProductPrice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "kind" TEXT NOT NULL,
    "amount" REAL,
    "batchId" TEXT,
    "reason" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'CNY',
    "startsAt" DATETIME,
    "endsAt" DATETIME,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProductPrice_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ProductPrice" ("amount", "createdAt", "createdBy", "currency", "endsAt", "id", "isActive", "kind", "productId", "source", "startsAt", "variantId") SELECT "amount", "createdAt", "createdBy", "currency", "endsAt", "id", "isActive", "kind", "productId", "source", "startsAt", "variantId" FROM "ProductPrice";
DROP TABLE "ProductPrice";
ALTER TABLE "new_ProductPrice" RENAME TO "ProductPrice";
CREATE INDEX "ProductPrice_productId_kind_createdAt_idx" ON "ProductPrice"("productId", "kind", "createdAt");
CREATE INDEX "ProductPrice_variantId_idx" ON "ProductPrice"("variantId");
CREATE INDEX "ProductPrice_isActive_startsAt_endsAt_idx" ON "ProductPrice"("isActive", "startsAt", "endsAt");

-- CreateTable
CREATE TABLE "PricingAdjustmentPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mode" TEXT NOT NULL,
    "scopeJson" TEXT NOT NULL,
    "summaryJson" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PricingAdjustmentPlanItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "planId" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "hasWarnings" BOOLEAN NOT NULL DEFAULT false,
    "changesCost" BOOLEAN NOT NULL DEFAULT false,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "PricingAdjustmentPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PricingAdjustmentPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PricingAdjustmentBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "planId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "scopeSummary" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "totalItems" INTEGER NOT NULL,
    "appliedItems" INTEGER NOT NULL DEFAULT 0,
    "rolledBackItems" INTEGER NOT NULL DEFAULT 0,
    "chunkSize" INTEGER NOT NULL,
    "selectionHash" TEXT NOT NULL,
    "riskSummary" TEXT NOT NULL,
    "changesCost" BOOLEAN NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByEmail" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "rolledBackAt" DATETIME,
    "rolledBackById" TEXT,
    "rolledBackReason" TEXT
);

-- CreateTable
CREATE TABLE "PricingAdjustmentItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "catalogNumber" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "spec" TEXT,
    "status" TEXT NOT NULL,
    "manuallyResolved" BOOLEAN NOT NULL DEFAULT false,
    "changedFields" TEXT NOT NULL,
    "beforePrices" TEXT NOT NULL,
    "afterPrices" TEXT NOT NULL,
    "warnings" TEXT NOT NULL,
    "rolledBackAt" DATETIME,
    "rolledBackById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PricingAdjustmentItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "PricingAdjustmentBatch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PricingAdjustmentPlan_expiresAt_idx" ON "PricingAdjustmentPlan"("expiresAt");

-- CreateIndex
CREATE INDEX "PricingAdjustmentPlan_createdById_createdAt_idx" ON "PricingAdjustmentPlan"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "PricingAdjustmentPlanItem_planId_status_rowIndex_idx" ON "PricingAdjustmentPlanItem"("planId", "status", "rowIndex");

-- CreateIndex
CREATE INDEX "PricingAdjustmentPlanItem_planId_selected_rowIndex_idx" ON "PricingAdjustmentPlanItem"("planId", "selected", "rowIndex");

-- CreateIndex
CREATE UNIQUE INDEX "PricingAdjustmentPlanItem_planId_rowIndex_key" ON "PricingAdjustmentPlanItem"("planId", "rowIndex");

-- CreateIndex
CREATE UNIQUE INDEX "PricingAdjustmentBatch_planId_key" ON "PricingAdjustmentBatch"("planId");

-- CreateIndex
CREATE INDEX "PricingAdjustmentBatch_createdAt_id_idx" ON "PricingAdjustmentBatch"("createdAt", "id");

-- CreateIndex
CREATE INDEX "PricingAdjustmentBatch_mode_status_createdAt_idx" ON "PricingAdjustmentBatch"("mode", "status", "createdAt");

-- CreateIndex
CREATE INDEX "PricingAdjustmentItem_batchId_status_idx" ON "PricingAdjustmentItem"("batchId", "status");

-- CreateIndex
CREATE INDEX "PricingAdjustmentItem_productId_variantId_idx" ON "PricingAdjustmentItem"("productId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "PricingAdjustmentItem_batchId_rowIndex_key" ON "PricingAdjustmentItem"("batchId", "rowIndex");

-- Match spreadsheet keys with surrounding whitespace without scanning the catalog.
CREATE INDEX "Product_adjustment_key_idx" ON "Product"(LOWER(TRIM("catalogNumber"))) WHERE "deletedAt" IS NULL;
CREATE INDEX "ProductVariant_adjustment_key_idx" ON "ProductVariant"(LOWER(TRIM("catalogNumber")));
