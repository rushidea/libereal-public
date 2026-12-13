// @vitest-environment node
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { assertVariantCheckoutStock, reserveOrderInventory, shipOrderInventory } from '@/lib/inventory';
import { getVerifiedInventoryError, verifyAndPriceItems } from '@/lib/pricing';
import { ProductSearchService } from '@/lib/product-search';
import { closeTestDb, getTestDb } from './db-helpers';

// Isolate DDL from the database shared by other suites.
const path = vi.hoisted(() => {
  const file = process.env.DATABASE_PATH + '.' + crypto.randomUUID() + '.db';
  vi.stubEnv('DATABASE_PATH', file);
  return file;
});

afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
  vi.unstubAllEnvs();
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true });
});

const migration = (dir: string) => readFileSync(join('prisma/migrations', dir, 'migration.sql'), 'utf8');
const listing = migration('20261212090000_add_product_listing_and_variant_active');
const dualPool = migration('20261212103000_add_dual_pool_inventory');
const safeguards = migration('20261212120000_order_inventory_safeguards');

function legacyDatabase() {
  const db = getTestDb();
  if (db.name !== path) throw new Error('Expected isolated migration database');
  // Reuse the service fixture for unrelated tables and the original inventory
  // migration for pre-pool constraints. No Git history is required in CI.
  db.exec(`
    DROP TABLE InventoryReservationBatch;
    DROP TABLE InventoryTransaction;
    DROP TABLE InventoryReservation;
    DROP TABLE InventoryBatch;
    DROP TABLE InventoryAccount;
    ALTER TABLE OrderItem DROP COLUMN inventoryExempt;
    DROP INDEX IF EXISTS Product_isListed_deletedAt_idx;
    ALTER TABLE Product DROP COLUMN isListed;
    ALTER TABLE ProductVariant DROP COLUMN isActive;
    ALTER TABLE ShipmentItem DROP COLUMN batchId;
    ALTER TABLE ShipmentItem DROP COLUMN batchNumber;
    ALTER TABLE ShipmentItem DROP COLUMN batchAllocations;
    DROP TABLE Shipment;
    CREATE TABLE Shipment (id TEXT PRIMARY KEY, orderId TEXT NOT NULL REFERENCES "Order"(id));
    ${migration('20260713060000_add_inventory_batches')}
    ALTER TABLE "InventoryReservation" ADD COLUMN "releasedQuantity" INTEGER NOT NULL DEFAULT 0 CHECK ("releasedQuantity" >= 0 AND "releasedQuantity" + "fulfilledQuantity" <= "quantity");
    ALTER TABLE "InventoryReservationBatch" ADD COLUMN "releasedQuantity" INTEGER NOT NULL DEFAULT 0 CHECK ("releasedQuantity" >= 0 AND "releasedQuantity" + "fulfilledQuantity" <= "quantity");
    ${listing}
    INSERT INTO Product(id,catalogNumber,name,brand,price,inStock,stockQuantity,updatedAt) VALUES
      ('p','EQUAL','Equal','Mock',10,1,5,CURRENT_TIMESTAMP),
      ('m','MIXED','Mixed','Mock',10,1,7,CURRENT_TIMESTAMP),
      ('n','UNAVAILABLE','Unavailable','Mock',10,0,-1,CURRENT_TIMESTAMP),
      ('y','UNLIMITED','Unlimited','Mock',10,1,-1,CURRENT_TIMESTAMP),
      ('p2','equal','Equal duplicate','Mock',10,1,5,CURRENT_TIMESTAMP),
      ('vp','VARIANT-PARENT','Variant parent','VariantBrand',10,1,5,CURRENT_TIMESTAMP),
      ('rp','RESERVED-PRODUCT','Reserved product','ReservedBrand',10,1,1,CURRENT_TIMESTAMP);
    UPDATE Product SET spec = 'box' WHERE id = 'vp';
    INSERT INTO ProductVariant(id,productId,catalogNumber,spec,price) VALUES
      ('v-shared','vp','VARIANT-PARENT','vial',10),
      ('v-unique','vp','PACK-UNIQUE','1 box',10),
      ('v-ambig-a','vp','PACK-AMBIG','1 box',10),
      ('v-ambig-b','vp','pack-ambig','2 box',10);
    INSERT INTO InventoryAccount(id,productId,actualQuantity,availableQuantity,reservedQuantity,updatedAt) VALUES
      ('a','p',5,3,2,CURRENT_TIMESTAMP),('b','m',7,7,0,CURRENT_TIMESTAMP),
      ('c','n',-1,-1,0,CURRENT_TIMESTAMP),('d','y',-1,-1,0,CURRENT_TIMESTAMP),
      ('e','rp',1,0,1,CURRENT_TIMESTAMP);
    INSERT INTO InventoryBatch(id,inventoryAccountId,batchNumber,quantity,reservedQuantity,updatedAt) VALUES
      ('lot','a','LOT',5,0,CURRENT_TIMESTAMP),('mixed','b','MIX',3,0,CURRENT_TIMESTAMP);
    INSERT INTO "Order"(id,email,subtotal,total,status,updatedAt)
      VALUES ('o','test@example.invalid',20,20,'confirmed',CURRENT_TIMESTAMP),
             ('partial','test@example.invalid',100,100,'partially_shipped',CURRENT_TIMESTAMP);
    INSERT INTO OrderItem(id,orderId,position,catalogNumber,name,unitPrice,quantity,shippedQty,updatedAt)
      VALUES ('partial-line','partial',0,'MIXED','Mixed',10,10,6,CURRENT_TIMESTAMP);
    INSERT INTO OrderItem(id,orderId,position,productId,name,unitPrice,quantity,updatedAt)
      VALUES ('i','o',0,'p','Equal',10,2,CURRENT_TIMESTAMP);
    INSERT INTO OrderItem(id,orderId,position,catalogNumber,name,unitPrice,metadata,updatedAt) VALUES
      ('parent-box','o',7,'VARIANT-PARENT','Parent',10,'{"spec":" box ","unit":"pcs"}',CURRENT_TIMESTAMP),
      ('child-vial','o',8,'VARIANT-PARENT','Child',10,'{"spec":"VIAL","unit":"pcs"}',CURRENT_TIMESTAMP),
      ('no-spec','o',9,'VARIANT-PARENT','Ambiguous',10,NULL,CURRENT_TIMESTAMP);
    INSERT INTO OrderItem(id,orderId,position,productId,catalogNumber,brand,name,unitPrice,quantity,updatedAt)
      VALUES
        ('i-unique','o',1,'stale-product',' mixed ',' mock ','Mixed',10,1,CURRENT_TIMESTAMP),
        ('i-variant','o',2,NULL,' pack-unique ',' variantbrand ','Variant',10,1,CURRENT_TIMESTAMP),
        ('i-ambiguous-product','o',3,'stale-ambiguous',' equal ',' mock ','Ambiguous',10,1,CURRENT_TIMESTAMP),
        ('i-ambiguous-variant','o',4,NULL,' PACK-AMBIG ',' VariantBrand ','Ambiguous variant',10,1,CURRENT_TIMESTAMP),
        ('i-zero','o',5,'legacy-manual','does-not-exist','Unknown','Manual',10,1,CURRENT_TIMESTAMP),
        ('i-reserved-legacy','o',6,'legacy-reserved','does-not-exist','Unknown','Reserved legacy',10,1,CURRENT_TIMESTAMP);
    INSERT INTO InventoryReservation(id,inventoryAccountId,orderId,orderItemId,quantity,updatedAt)
      VALUES ('r','a','o','i',2,CURRENT_TIMESTAMP);
    INSERT INTO InventoryReservation(id,inventoryAccountId,orderId,orderItemId,quantity,updatedAt)
      VALUES ('r-legacy','e','o','i-reserved-legacy',1,CURRENT_TIMESTAMP);
  `);
  return db;
}

it('migrates mixed and equal-total legacy balances, ships the old lock and preserves supplier availability', async () => {
  const db = legacyDatabase();
  db.exec("UPDATE InventoryBatch SET expiryDate='2000-01-01' WHERE id='lot'");
  expect(() => db.exec(dualPool)).toThrow('INVENTORY_RESERVATION_MISMATCH');
  expect(db.prepare('SELECT reservedQuantity FROM InventoryAccount WHERE id=?').pluck().get('a')).toBe(2);
  expect(db.prepare('SELECT count(*) FROM InventoryReservationBatch').pluck().get()).toBe(0);
  expect(db.pragma('table_info(InventoryAccount)')).not.toContainEqual(expect.objectContaining({ name: 'stockMode' }));
  db.exec("UPDATE InventoryBatch SET expiryDate=NULL WHERE id='lot'");

  for (const migration of [dualPool, safeguards]) {
    db.exec(migration);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.prepare('SELECT quantity,reservedQuantity FROM InventoryBatch WHERE id=?').get('lot'))
      .toEqual({ quantity: 5, reservedQuantity: 2 });
    expect(db.prepare('SELECT reservationId,batchId,quantity FROM InventoryReservationBatch').all())
      .toEqual([{ reservationId: 'r', batchId: 'lot', quantity: 2 }]);
    expect(db.prepare('SELECT quantity FROM InventoryBatch WHERE batchNumber=?').pluck().get('LEGACY-OPENING-b')).toBe(4);
  }
  const shared = db.prepare('SELECT productId, inventoryExempt, metadata FROM OrderItem WHERE id=?');
  expect(shared.get('parent-box')).toEqual({ productId: 'vp', inventoryExempt: 0, metadata: '{"spec":" box ","unit":"pcs"}' });
  expect(shared.get('child-vial')).toEqual({ productId: 'vp', inventoryExempt: 0, metadata: '{"spec":"VIAL","unit":"pcs","variantId":"v-shared"}' });
  expect(shared.get('no-spec')).toEqual({ productId: null, inventoryExempt: 0, metadata: null });
  expect(db.prepare('SELECT productId, inventoryExempt FROM OrderItem WHERE id=?').get('i-unique'))
    .toEqual({ productId: 'm', inventoryExempt: 0 });
  expect(db.prepare('SELECT productId, inventoryExempt, metadata FROM OrderItem WHERE id=?').get('i-variant'))
    .toMatchObject({ productId: 'vp', inventoryExempt: 0, metadata: expect.stringContaining('v-unique') });
  expect(db.prepare('SELECT productId, inventoryExempt FROM OrderItem WHERE id=?').get('i-ambiguous-product'))
    .toEqual({ productId: 'stale-ambiguous', inventoryExempt: 0 });
  expect(db.prepare('SELECT productId, inventoryExempt FROM OrderItem WHERE id=?').get('i-ambiguous-variant'))
    .toEqual({ productId: null, inventoryExempt: 0 });
  expect(db.prepare('SELECT productId, inventoryExempt FROM OrderItem WHERE id=?').get('i-zero'))
    .toEqual({ productId: 'legacy-manual', inventoryExempt: 1 });
  expect(db.prepare('SELECT productId, inventoryExempt FROM OrderItem WHERE id=?').get('i-reserved-legacy'))
    .toEqual({ productId: 'legacy-reserved', inventoryExempt: 0 });
  await expect(prisma.$transaction(tx => reserveOrderInventory(tx, 'o', null, 'payment', { catalogLinesOnly: true })))
    .rejects.toThrow('INVENTORY_CATALOG_UNRESOLVED');
  expect(await prisma.inventoryReservation.findUnique({ where: { orderItemId: 'i-unique' } })).toBeNull();
  await prisma.$transaction(tx => shipOrderInventory(tx, 'partial', 'partial-line', 4));
  expect(await prisma.inventoryReservation.findUnique({ where: { orderItemId: 'partial-line' } }))
    .toMatchObject({ status: 'fulfilled', quantity: 4, fulfilledQuantity: 4 });
  expect(await prisma.inventoryAccount.findUnique({ where: { id: 'b' } }))
    .toMatchObject({ reservedQuantity: 0, availableQuantity: 3 });
  expect(await prisma.$transaction(tx => shipOrderInventory(tx, 'o', 'i', 2))).toEqual([
    { batchId: 'lot', batchNumber: 'LOT', quantity: 2 },
  ]);
  expect(await prisma.inventoryAccount.findUnique({ where: { id: 'a' } })).toMatchObject({
    actualQuantity: 3, availableQuantity: 3, reservedQuantity: 0, shippedQuantity: 2,
  });
  for (const [productId, keyword, inStock] of [['n', 'UNAVAILABLE', false], ['y', 'UNLIMITED', true]] as const) {
    expect(await prisma.inventoryAccount.findFirst({ where: { productId } })).toMatchObject({
      stockMode: 'supplier_sync', actualQuantity: 0, availableQuantity: 0, reservedQuantity: 0,
      supplierStatus: inStock ? 'in_stock' : 'out_of_stock', supplierQuantity: inStock ? null : 0,
    });
    const line = { productId, name: keyword, price: 10, quantity: 1 };
    const [priced] = (await verifyAndPriceItems([line])).verifiedItems;
    expect(priced).toMatchObject({ available: inStock, stockQuantity: inStock ? null : 0 });
    expect(getVerifiedInventoryError(priced)).toBe(inStock ? null : 'PRODUCT_OUT_OF_STOCK');
    const checkout = prisma.$transaction(tx => assertVariantCheckoutStock(tx, [line]));
    if (inStock) await expect(checkout).resolves.toBeUndefined();
    else await expect(checkout).rejects.toThrow('INSUFFICIENT_STOCK');
    expect((await ProductSearchService.search({ keyword })).products[0]).toMatchObject({ catalogNumber: keyword, inStock });
  }
});
