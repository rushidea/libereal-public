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

-- A legacy account may have a partial batch ledger.  A negative remainder is
-- irreconcilable; abort the migration instead of silently losing physical
-- stock.  The historical -1 supplier sentinel with no batches remains valid.
CREATE TEMP TABLE "inventory_migration_guard" ("id" INTEGER);
CREATE TEMP TRIGGER "inventory_migration_guard_check"
BEFORE INSERT ON "inventory_migration_guard"
WHEN EXISTS (
  SELECT 1 FROM "InventoryAccount" a
  WHERE EXISTS (SELECT 1 FROM "InventoryBatch" b WHERE b."inventoryAccountId" = a."id")
    AND a."actualQuantity" < (SELECT COALESCE(SUM(b."quantity"), 0) FROM "InventoryBatch" b WHERE b."inventoryAccountId" = a."id")
)
BEGIN
  SELECT RAISE(ROLLBACK, 'INVENTORY_NEGATIVE_BATCH_RESIDUAL');
END;
INSERT INTO "inventory_migration_guard" VALUES (1);
DROP TRIGGER "inventory_migration_guard_check";
DROP TABLE "inventory_migration_guard";

-- Classify existing nonnegative rows BEFORE normalizing legacy supplier accounts.
UPDATE "InventoryAccount" SET "stockMode" = 'own_only' WHERE "actualQuantity" >= 0;
UPDATE "InventoryReservation" SET "supplierBackorderQty" = MAX(0, "quantity" - "fulfilledQuantity")
WHERE "status" = 'active' AND "inventoryAccountId" IN (SELECT "id" FROM "InventoryAccount" WHERE "actualQuantity" < 0);
UPDATE "InventoryAccount" AS a SET "stockMode" = 'supplier_sync',
  "supplierStatus" = CASE WHEN p."inStock" THEN 'in_stock' ELSE 'out_of_stock' END,
  "supplierQuantity" = CASE WHEN p."inStock" THEN NULL ELSE 0 END,
  "actualQuantity" = 0, "availableQuantity" = 0, "reservedQuantity" = 0
FROM "Product" p WHERE p."id" = a."productId" AND a."actualQuantity" < 0;
UPDATE "InventoryBatch" SET "status" = 'depleted' WHERE "quantity" = 0;

-- Preserve an account total that exceeds its recorded batches as one stable
-- opening surplus.  Existing batch reservations are left untouched; the
-- residual reservation balance is assigned below in reservation-id order.
INSERT INTO "InventoryBatch" ("id", "inventoryAccountId", "batchNumber", "quantity", "reservedQuantity", "status", "receiptType", "createdAt", "updatedAt")
SELECT 'LEGACY-OPENING-' || a."id", a."id", 'LEGACY-OPENING-' || a."id",
  a."actualQuantity" - COALESCE(SUM(b."quantity"), 0),
  0, 'active', 'surplus', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "InventoryAccount" a
JOIN "InventoryBatch" b ON b."inventoryAccountId" = a."id"
GROUP BY a."id"
HAVING a."actualQuantity" > SUM(b."quantity");

-- Open physical stock and outstanding locks independently. An allocation
-- that was fulfilled or released no longer consumes a batch lock.
CREATE TEMP VIEW active_batch_locks AS
SELECT x.batchId, SUM(x.quantity - x.fulfilledQuantity) AS held
FROM InventoryReservationBatch x JOIN InventoryReservation r ON r.id = x.reservationId
WHERE r.status = 'active' GROUP BY x.batchId;

CREATE TEMP VIEW reservation_gaps AS
SELECT r.id, r.inventoryAccountId,
  r.quantity - r.fulfilledQuantity - r.supplierBackorderQty
    - COALESCE(SUM(x.quantity - x.fulfilledQuantity), 0) AS gap
FROM InventoryReservation r LEFT JOIN InventoryReservationBatch x ON x.reservationId = r.id
WHERE r.status = 'active'
  AND EXISTS (SELECT 1 FROM InventoryBatch b WHERE b.inventoryAccountId = r.inventoryAccountId)
GROUP BY r.id;

-- Match cumulative demand and capacity intervals, without expanding units
-- into individual rows. Attach any already counted but unlinked locks first,
-- then take free capacity in FEFO order. SQLite dates may be epoch ms or ISO.
WITH lots AS (
  SELECT b.*, COALESCE(l.held, 0) AS held,
    CASE WHEN typeof(expiryDate) IN ('integer','real') THEN julianday(expiryDate/1000.0,'unixepoch')
         ELSE julianday(expiryDate) END AS expiry,
    CASE WHEN typeof(receivedAt) IN ('integer','real') THEN julianday(receivedAt/1000.0,'unixepoch')
         ELSE julianday(receivedAt) END AS received
  FROM InventoryBatch b LEFT JOIN active_batch_locks l ON l.batchId = b.id
  WHERE b.status = 'active'
), capacity AS (
  SELECT *, 0 AS priority, reservedQuantity - held AS units FROM lots
  UNION ALL
  SELECT *, 1, quantity - MAX(reservedQuantity, held) FROM lots
), supply AS (
  SELECT *, SUM(units) OVER (PARTITION BY inventoryAccountId
    ORDER BY priority, expiry IS NULL, expiry, received, id ROWS UNBOUNDED PRECEDING) AS stop
  FROM capacity WHERE units > 0 AND (expiryDate IS NULL OR expiry >= julianday('now'))
), demand AS (
  SELECT *, SUM(gap) OVER (PARTITION BY inventoryAccountId ORDER BY id ROWS UNBOUNDED PRECEDING) AS stop
  FROM reservation_gaps WHERE gap > 0
)
INSERT INTO InventoryReservationBatch (id, reservationId, batchId, quantity)
SELECT lower(hex(randomblob(16))), d.id, s.id,
  SUM(MIN(d.stop, s.stop) - MAX(d.stop - d.gap, s.stop - s.units))
FROM demand d JOIN supply s ON d.inventoryAccountId = s.inventoryAccountId
WHERE d.stop > s.stop - s.units AND s.stop > d.stop - d.gap
GROUP BY d.id, s.id
ON CONFLICT(reservationId, batchId) DO UPDATE SET quantity = quantity + excluded.quantity;

UPDATE InventoryBatch AS b SET reservedQuantity = l.held
FROM active_batch_locks l WHERE b.id = l.batchId AND l.held > b.reservedQuantity;

-- Abort the entire migration if matching would lose a lock or overbook a lot.
CREATE TEMP TABLE reservation_guard (id INTEGER);
CREATE TEMP TRIGGER check_reservations BEFORE INSERT ON reservation_guard
WHEN EXISTS (SELECT 1 FROM reservation_gaps WHERE gap <> 0)
  OR EXISTS (SELECT 1 FROM InventoryBatch b LEFT JOIN active_batch_locks l ON l.batchId = b.id
             WHERE b.reservedQuantity <> COALESCE(l.held, 0) OR b.reservedQuantity > b.quantity)
  OR EXISTS (SELECT 1 FROM InventoryBatch b JOIN InventoryAccount a ON a.id = b.inventoryAccountId
             GROUP BY a.id HAVING SUM(b.reservedQuantity) <> a.reservedQuantity)
BEGIN
  SELECT RAISE(ROLLBACK, 'INVENTORY_RESERVATION_MISMATCH');
END;
INSERT INTO reservation_guard VALUES (1);
DROP TRIGGER check_reservations;
DROP TABLE reservation_guard;
DROP VIEW reservation_gaps;
DROP VIEW active_batch_locks;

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
