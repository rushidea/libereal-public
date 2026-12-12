PRAGMA foreign_keys=OFF;
BEGIN IMMEDIATE;
ALTER TABLE "InventoryAccount" ADD COLUMN "stockMode" TEXT NOT NULL DEFAULT 'supplier_sync';
ALTER TABLE "InventoryAccount" ADD COLUMN "supplierStatus" TEXT NOT NULL DEFAULT 'in_stock';
ALTER TABLE "InventoryAccount" ADD COLUMN "supplierQuantity" INTEGER;
ALTER TABLE "InventoryAccount" ADD COLUMN "supplierLeadTime" TEXT;
ALTER TABLE "InventoryAccount" ADD COLUMN "supplierSyncedAt" DATETIME;
ALTER TABLE "InventoryAccount" ADD COLUMN "supplierSyncSource" TEXT;
ALTER TABLE "InventoryAccount" ADD COLUMN "supplierStatusLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "InventoryBatch" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'active';
ALTER TABLE "InventoryBatch" ADD COLUMN "receiptType" TEXT NOT NULL DEFAULT 'purchase';
ALTER TABLE "InventoryBatch" ADD COLUMN "supplierRef" TEXT;
ALTER TABLE "InventoryReservation" ADD COLUMN "supplierBackorderQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ShipmentItem" ADD COLUMN "batchId" TEXT;
ALTER TABLE "ShipmentItem" ADD COLUMN "batchNumber" TEXT;
ALTER TABLE "ShipmentItem" ADD COLUMN "batchAllocations" TEXT NOT NULL DEFAULT '[]';

-- Classify existing nonnegative rows BEFORE normalizing legacy supplier accounts.
UPDATE "InventoryAccount" SET "stockMode" = 'own_only' WHERE "actualQuantity" >= 0;
UPDATE "InventoryReservation" SET "supplierBackorderQty" = MAX(0, "quantity" - "fulfilledQuantity")
WHERE "status" = 'active' AND "inventoryAccountId" IN (SELECT "id" FROM "InventoryAccount" WHERE "actualQuantity" < 0);
UPDATE "InventoryAccount" SET "stockMode" = 'supplier_sync', "supplierStatus" = 'in_stock',
  "actualQuantity" = 0, "availableQuantity" = 0, "reservedQuantity" = 0 WHERE "actualQuantity" < 0;
UPDATE "InventoryBatch" SET "status" = 'depleted' WHERE "quantity" = 0;

-- SQLite requires a table rebuild to replace the two old -1 defaults.
CREATE TABLE "new_InventoryAccount" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "actualQuantity" INTEGER NOT NULL DEFAULT 0,
  "availableQuantity" INTEGER NOT NULL DEFAULT 0,
  "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
  "shippedQuantity" INTEGER NOT NULL DEFAULT 0,
  "inboundQuantity" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  "stockMode" TEXT NOT NULL DEFAULT 'supplier_sync',
  "supplierStatus" TEXT NOT NULL DEFAULT 'in_stock',
  "supplierQuantity" INTEGER,
  "supplierLeadTime" TEXT,
  "supplierSyncedAt" DATETIME,
  "supplierSyncSource" TEXT,
  "supplierStatusLocked" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "InventoryAccount_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InventoryAccount_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_InventoryAccount" ("id", "productId", "variantId", "actualQuantity", "availableQuantity", "reservedQuantity", "shippedQuantity", "inboundQuantity", "createdAt", "updatedAt", "stockMode", "supplierStatus", "supplierQuantity", "supplierLeadTime", "supplierSyncedAt", "supplierSyncSource", "supplierStatusLocked")
SELECT "id", "productId", "variantId", "actualQuantity", "availableQuantity", "reservedQuantity", "shippedQuantity", "inboundQuantity", "createdAt", "updatedAt", "stockMode", "supplierStatus", "supplierQuantity", "supplierLeadTime", "supplierSyncedAt", "supplierSyncSource", "supplierStatusLocked" FROM "InventoryAccount";
DROP TABLE "InventoryAccount";
ALTER TABLE "new_InventoryAccount" RENAME TO "InventoryAccount";
CREATE UNIQUE INDEX "InventoryAccount_productId_variantId_key" ON "InventoryAccount"("productId", "variantId");
CREATE INDEX "InventoryAccount_variantId_idx" ON "InventoryAccount"("variantId");
CREATE INDEX "InventoryAccount_availableQuantity_idx" ON "InventoryAccount"("availableQuantity");
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryAccount_productId_null_variant_key" ON "InventoryAccount"("productId") WHERE "variantId" IS NULL;
COMMIT;
PRAGMA foreign_keys=ON;
