CREATE TABLE "Supplier" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "supplierType" TEXT NOT NULL DEFAULT 'distributor',
  "status" TEXT NOT NULL DEFAULT 'active',
  "region" TEXT,
  "websiteUrl" TEXT,
  "paymentTerms" TEXT,
  "notes" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "Supplier_name_key" ON "Supplier"("name");
CREATE UNIQUE INDEX "Supplier_code_key" ON "Supplier"("code");
CREATE INDEX "Supplier_status_name_idx" ON "Supplier"("status", "name");

CREATE TABLE "SupplierBrandAgreement" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "supplierId" TEXT NOT NULL,
  "brandKey" TEXT NOT NULL,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "priorityOrder" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'active',
  "supplyScope" TEXT NOT NULL DEFAULT 'full',
  "scopeNote" TEXT,
  "regularCostDiscountRate" REAL,
  "costTaxBasis" TEXT NOT NULL DEFAULT 'included',
  "costVatRate" REAL,
  "catalogVersion" TEXT,
  "catalogUrl" TEXT,
  "validFrom" DATETIME,
  "validUntil" DATETIME,
  "leadTimeNote" TEXT,
  "paymentTerms" TEXT,
  "notes" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "SupplierBrandAgreement_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SupplierBrandAgreement_supplierId_brandKey_key" ON "SupplierBrandAgreement"("supplierId", "brandKey");
CREATE INDEX "SupplierBrandAgreement_brandKey_isPrimary_priorityOrder_status_idx" ON "SupplierBrandAgreement"("brandKey", "isPrimary", "priorityOrder", "status");
CREATE UNIQUE INDEX "SupplierBrandAgreement_active_primary_brandKey_idx"
  ON "SupplierBrandAgreement"("brandKey")
  WHERE "isPrimary" = 1 AND "status" = 'active';

ALTER TABLE "BusinessLetterContact" ADD COLUMN "supplierId" TEXT;
CREATE INDEX "BusinessLetterContact_supplierId_idx" ON "BusinessLetterContact"("supplierId");
