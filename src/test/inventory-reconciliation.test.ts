// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { editSupplierInventory } from '@/lib/inventory/supplier-stock';
import { decideFulfillment, effectivePool, receiveInventoryBatch, recomputeAccountFromBatches, releaseOrderInventory, shipOrderInventory } from '@/lib/inventory';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

describe('legacy inventory reconciliation', () => {
  beforeAll(() => getTestDb());
  afterAll(() => closeTestDb());
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    db.exec(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, category, updatedAt)
        VALUES ('p', '0001', '测试商品', 'Mock', 100, 0, 'test', CURRENT_TIMESTAMP);
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price)
        VALUES ('v', 'p', 'V01', '盒', 100);
    `);
  });

  it('opens deterministic surplus and assigns unallocated active reservation shortfall', async () => {
    getTestDb().exec(`
      INSERT INTO InventoryAccount (id, productId, actualQuantity, availableQuantity, reservedQuantity, updatedAt)
        VALUES ('a', 'p', 10, 6, 4, CURRENT_TIMESTAMP);
      INSERT INTO InventoryBatch (id, inventoryAccountId, batchNumber, quantity, reservedQuantity, expiryDate, updatedAt)
        VALUES ('b', 'a', 'RECORDED', 6, 1, '2099-01-01T00:00:00Z', CURRENT_TIMESTAMP);
      INSERT INTO "Order" (id, email, subtotal, total, status, updatedAt)
        VALUES ('o', 'test@example.invalid', 300, 300, 'confirmed', CURRENT_TIMESTAMP);
      INSERT INTO OrderItem (id, orderId, position, productId, name, unitPrice, quantity, updatedAt)
        VALUES ('i', 'o', 0, 'p', '测试商品', 100, 4, CURRENT_TIMESTAMP);
      INSERT INTO InventoryReservation (id, inventoryAccountId, orderId, orderItemId, quantity, updatedAt)
        VALUES ('r', 'a', 'o', 'i', 4, CURRENT_TIMESTAMP);
      INSERT INTO InventoryReservationBatch (id, reservationId, batchId, quantity) VALUES ('existing', 'r', 'b', 1);
    `);
    const mixed = await prisma.inventoryAccount.findFirstOrThrow({ include: { batches: true } });
    expect(effectivePool(mixed)).toMatchObject({ actualQuantity: 10, availableQuantity: 6 });
    const account = await prisma.$transaction(tx => recomputeAccountFromBatches(tx, 'a'));
    expect(account.actualQuantity).toBe(10);
    expect(await prisma.inventoryBatch.findUnique({ where: { inventoryAccountId_batchNumber: { inventoryAccountId: 'a', batchNumber: 'LEGACY-OPENING-a' } } })).toMatchObject({
      quantity: 4, reservedQuantity: 0, status: 'active', receiptType: 'surplus',
    });
    expect(await prisma.inventoryReservationBatch.findFirst({ where: { reservationId: 'r', batchId: 'b' } })).toMatchObject({ quantity: 4 });
    await prisma.$transaction(tx => recomputeAccountFromBatches(tx, 'a'));
    expect(await prisma.inventoryBatch.count({ where: { inventoryAccountId: 'a', batchNumber: 'LEGACY-OPENING-a' } })).toBe(1);
    await prisma.$transaction(tx => shipOrderInventory(tx, 'o', 'i', 2));
    await prisma.$transaction(tx => releaseOrderInventory(tx, 'o'));
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 8, availableQuantity: 8, reservedQuantity: 0 });
    expect(await prisma.inventoryBatch.aggregate({ _sum: { reservedQuantity: true } })).toMatchObject({ _sum: { reservedQuantity: 0 } });
  });

  it.each([false, true])('repairs equal-total batch gaps or rolls back when capacity is blocked (%s)', async blocked => {
    getTestDb().exec(`
      INSERT INTO InventoryAccount (id, productId, stockMode, actualQuantity, availableQuantity, reservedQuantity, updatedAt)
        VALUES ('a', 'p', 'own_only', 5, 3, 2, CURRENT_TIMESTAMP);
      INSERT INTO InventoryBatch (id, inventoryAccountId, batchNumber, quantity, reservedQuantity, expiryDate, status, updatedAt)
        VALUES ('x', 'a', 'expired', 2, 0, '2001-01-01T00:00:00Z', 'active', CURRENT_TIMESTAMP),
               ('b', 'a', 'early', 1, 0, '2098-01-01T00:00:00Z', 'active', CURRENT_TIMESTAMP),
               ('c', 'a', 'late', 2, 0, NULL, '${blocked ? 'quarantined' : 'active'}', CURRENT_TIMESTAMP);
      INSERT INTO "Order" (id, email, subtotal, total, status, updatedAt)
        VALUES ('o', 'test@example.invalid', 200, 200, 'confirmed', CURRENT_TIMESTAMP);
      INSERT INTO OrderItem (id, orderId, position, productId, name, unitPrice, quantity, updatedAt)
        VALUES ('i', 'o', 0, 'p', '测试商品', 100, 2, CURRENT_TIMESTAMP);
      INSERT INTO InventoryReservation (id, inventoryAccountId, orderId, orderItemId, quantity, updatedAt)
        VALUES ('r', 'a', 'o', 'i', 2, CURRENT_TIMESTAMP);
    `);
    const ship = prisma.$transaction(tx => shipOrderInventory(tx, 'o', 'i', 2));
    if (blocked) {
      await expect(ship).rejects.toThrow('INVENTORY_RESERVATION_MISMATCH');
      expect(await prisma.inventoryReservationBatch.count()).toBe(0);
      expect(await prisma.inventoryBatch.count({ where: { reservedQuantity: { gt: 0 } } })).toBe(0);
      expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 2 });
    } else {
      await expect(ship).resolves.toMatchObject([{ batchId: 'b', quantity: 1 }, { batchId: 'c', quantity: 1 }]);
      expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 0, actualQuantity: 1, shippedQuantity: 2 });
      expect(await prisma.inventoryBatch.count()).toBe(3);
    }
  });

  it('fails explicitly when recorded active batches exceed the legacy account total', async () => {
    getTestDb().exec(`
      INSERT INTO InventoryAccount (id, productId, actualQuantity, availableQuantity, updatedAt)
        VALUES ('a', 'p', 2, 2, CURRENT_TIMESTAMP);
      INSERT INTO InventoryBatch (id, inventoryAccountId, batchNumber, quantity, updatedAt)
        VALUES ('b', 'a', 'RECORDED', 3, CURRENT_TIMESTAMP);
    `);
    await expect(prisma.$transaction(tx => recomputeAccountFromBatches(tx, 'a'))).rejects.toThrow('INVENTORY_NEGATIVE_BATCH_RESIDUAL');
  });

  it.each([['limited', 4, 4], ['out_of_stock', null, 0]] as const)(
    'preserves the %s supplier ceiling on a lead-time-only variant edit', async (supplierStatus, supplierQuantity, ceiling) => {
      await prisma.$transaction(tx => editSupplierInventory(tx, 'p', null, {
        stockMode: 'supplier_sync', supplierStatus, supplierQuantity,
      }, 'admin'));
      const account = await prisma.$transaction(tx => editSupplierInventory(tx, 'p', 'v', { supplierLeadTime: '2天' }, 'admin'));
      expect(decideFulfillment(account).capacity).toBe(ceiling);
      expect(account).toMatchObject({ supplierStatus, supplierLeadTime: '2天' });
    },
  );

  it.each([true, false])('does not infer an unlimited variant ceiling from a missing parent account (inStock %s)', async inStock => {
    await prisma.product.update({ where: { id: 'p' }, data: { stockQuantity: -1, inStock } });
    const account = await prisma.$transaction(tx => editSupplierInventory(tx, 'p', 'v', { supplierLeadTime: '2天' }, 'admin'));
    expect(decideFulfillment(account).capacity).toBe(0);
  });

  it('inherits parent supplier state when a variant receives its first batch', async () => {
    await prisma.$transaction(tx => editSupplierInventory(tx, 'p', null, {
      stockMode: 'own_only', supplierStatus: 'out_of_stock', supplierQuantity: 7, supplierLeadTime: '5天',
    }, 'admin'));
    const created = await prisma.$transaction(tx => receiveInventoryBatch(tx, {
      productId: 'p', variantId: 'v', batchNumber: 'V-1', quantity: 2,
    }));
    expect(created.account).toMatchObject({
      stockMode: 'own_only', supplierStatus: 'out_of_stock', supplierQuantity: 7, supplierLeadTime: '5天', actualQuantity: 2,
    });
    const edited = await prisma.$transaction(tx => editSupplierInventory(tx, 'p', 'v', {
      supplierStatus: 'limited', supplierQuantity: 3, supplierLeadTime: '2天',
    }, 'admin'));
    expect(edited).toMatchObject({ stockMode: 'own_only', supplierStatus: 'limited', supplierQuantity: 3, supplierLeadTime: '2天', actualQuantity: 2 });
  });
});

it('migration snapshots mixed legacy balances and rejects negative residuals', () => {
  const migration = readFileSync(join(process.cwd(), 'prisma/migrations/20261212103000_add_dual_pool_inventory/migration.sql'), 'utf8');
  const legacy = readFileSync(join(process.cwd(), 'prisma/migrations/20260713060000_add_inventory_batches/migration.sql'), 'utf8');
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE Product(id TEXT PRIMARY KEY, stockQuantity INTEGER, inStock BOOLEAN DEFAULT 1); CREATE TABLE ProductVariant(id TEXT PRIMARY KEY); CREATE TABLE ShipmentItem(id TEXT PRIMARY KEY); CREATE TABLE "Order"(id TEXT PRIMARY KEY); CREATE TABLE OrderItem(id TEXT PRIMARY KEY);');
    db.exec(legacy);
    db.exec(`
      INSERT INTO Product(id) VALUES ('p'); INSERT INTO "Order" VALUES ('o'); INSERT INTO OrderItem VALUES ('i');
      INSERT INTO InventoryAccount(id, productId, actualQuantity, availableQuantity, reservedQuantity, updatedAt)
        VALUES ('a', 'p', 10, 6, 4, CURRENT_TIMESTAMP);
      INSERT INTO InventoryBatch(id, inventoryAccountId, batchNumber, quantity, reservedQuantity, expiryDate, updatedAt)
        VALUES ('b', 'a', 'RECORDED', 6, 1, '2099-01-01T00:00:00Z', CURRENT_TIMESTAMP);
      INSERT INTO InventoryReservation(id, inventoryAccountId, orderId, orderItemId, quantity, updatedAt)
        VALUES ('r', 'a', 'o', 'i', 4, CURRENT_TIMESTAMP);
      INSERT INTO InventoryReservationBatch (id, reservationId, batchId, quantity) VALUES ('existing', 'r', 'b', 1);
    `);
    db.exec(migration);
    expect(db.prepare("SELECT batchNumber, quantity, reservedQuantity FROM InventoryBatch WHERE batchNumber='LEGACY-OPENING-a'").get()).toMatchObject({ quantity: 4, reservedQuantity: 0 });
    expect(db.prepare('SELECT quantity FROM InventoryReservationBatch ORDER BY quantity').all()).toEqual([{ quantity: 4 }]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  } finally {
    db.close();
  }

  const broken = new Database(':memory:');
  try {
    broken.exec('CREATE TABLE Product(id TEXT PRIMARY KEY, stockQuantity INTEGER, inStock BOOLEAN DEFAULT 1); CREATE TABLE ProductVariant(id TEXT PRIMARY KEY); CREATE TABLE ShipmentItem(id TEXT PRIMARY KEY); CREATE TABLE "Order"(id TEXT PRIMARY KEY); CREATE TABLE OrderItem(id TEXT PRIMARY KEY);');
    broken.exec(legacy);
    broken.exec("INSERT INTO Product(id) VALUES ('p'); INSERT INTO InventoryAccount(id, productId, actualQuantity, availableQuantity, updatedAt) VALUES ('a', 'p', 2, 2, CURRENT_TIMESTAMP); INSERT INTO InventoryBatch(id, inventoryAccountId, batchNumber, quantity, updatedAt) VALUES ('b', 'a', 'RECORDED', 3, CURRENT_TIMESTAMP);");
    expect(() => broken.exec(migration)).toThrow(/INVENTORY_NEGATIVE_BATCH_RESIDUAL/);
  } finally {
    broken.close();
  }
});
