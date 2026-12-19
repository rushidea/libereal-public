// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Workbook } from 'exceljs';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { adjustInventoryBatch, assertVariantCheckoutStock, editSupplierInventory, receiveInventoryBatch, releaseOrderInventory, reserveOrderInventory,
  setActualInventory, setInboundInventory, shipOrderInventory, syncSupplierInventory } from '@/lib/inventory';
import { parseSupplierFile } from '@/lib/inventory/supplier-file';
import { getProductFulfillmentPresentation } from '@/lib/product-fulfillment';
import { ProductSearchService } from '@/lib/product-search';
import { getVerifiedInventoryError, verifyAndPriceItems } from '@/lib/pricing';
import { GET, POST, PATCH } from '@/app/api/admin/inventory/route';
import { GET as supplierGET, PATCH as supplierPATCH } from '@/app/api/admin/inventory/supplier/route';
import { POST as syncPOST } from '@/app/api/admin/inventory/supplier/sync/route';
import { GET as historyGET } from '@/app/api/admin/inventory/transactions/route';
import { GET as detail } from '@/app/api/admin/orders/[id]/route';
import { POST as ship } from '@/app/api/admin/orders/[id]/shipments/route';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const mocks = vi.hoisted(() => ({ admin: vi.fn(), consume: vi.fn() }));
vi.mock('@/lib/session', () => ({ requireAdmin: mocks.admin, getAdminPermissions: vi.fn(async () => ['orders.read', 'orders.write']) }));
vi.mock('@/lib/security/security-step-up', () => ({ consumeSecurityStepUpGrant: mocks.consume }));

const productId = 'p';
const request = (query = '', body?: unknown) => new NextRequest('http://localhost/api/admin/inventory' + query,
  body ? { method: 'POST', body: JSON.stringify(body) } : {});
const receive = (batchNumber: string, quantity: number, expiryDate?: Date) =>
  prisma.$transaction(tx => receiveInventoryBatch(tx, { productId, quantity, batchNumber, expiryDate }));
const reserve = () => prisma.$transaction(tx => reserveOrderInventory(tx, 'o'));
const mode = (stockMode: string, supplierQuantity: number | null = null, supplierStatus = 'in_stock') =>
  prisma.$transaction(tx => editSupplierInventory(tx, productId, null, { stockMode, supplierQuantity, supplierStatus }, 'admin'));
const record = { brand: 'Mock', catalogNumber: '0001', supplierStatus: 'limited', supplierQuantity: 4, supplierLeadTime: '3天' };

describe('dual pool inventory', () => {
  beforeAll(() => getTestDb());
  afterAll(() => closeTestDb());
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    mocks.admin.mockResolvedValue({ id: 'admin', sessionId: 'session' });
    mocks.consume.mockResolvedValue(true);
    db.exec(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, category, updatedAt)
        VALUES ('p', '0001', '合成商品', 'Mock', 100, 0, 'test', CURRENT_TIMESTAMP);
      INSERT INTO ProductVariant (id,productId,catalogNumber,spec,price) VALUES ('v','p','V01','盒',100);
      INSERT INTO "Order" (id,email,subtotal,total,status,updatedAt) VALUES ('o','test@example.invalid',500,500,'confirmed',CURRENT_TIMESTAMP);
      INSERT INTO OrderItem (id,orderId,position,productId,name,unitPrice,quantity,updatedAt)
        VALUES ('i','o',0,'p','合成商品',100,5,CURRENT_TIMESTAMP);
    `);
  });

  it('reserves a shared product pool once for a variant and does not duplicate balances on SKU creation', async () => {
    getTestDb().exec(`
      UPDATE Product SET stockQuantity=5;
      UPDATE OrderItem SET metadata='{"variantId":"v"}';
      INSERT INTO "Order" (id,email,subtotal,total,status,updatedAt) VALUES ('other','test@example.invalid',100,100,'pending',CURRENT_TIMESTAMP);
      INSERT INTO OrderItem (id,orderId,position,productId,name,unitPrice,quantity,metadata,updatedAt)
        VALUES ('other-i','other',0,'p','测试',100,1,'{"variantId":"v"}',CURRENT_TIMESTAMP);
    `);
    const checkout = (orderId: string) => prisma.$transaction(tx => reserveOrderInventory(tx, orderId, 'user', '下单', { catalogLinesOnly: true }));
    await checkout('o');
    await expect(checkout('other')).rejects.toThrow('VARIANT_INSUFFICIENT_STOCK');
    await prisma.$transaction(tx => releaseOrderInventory(tx, 'o'));
    const { account } = await prisma.$transaction(tx => receiveInventoryBatch(tx, { productId, variantId: 'v', batchNumber: 'new', quantity: 1 }));
    expect(account.actualQuantity).toBe(1);
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: null } })).toMatchObject({ actualQuantity: 5, reservedQuantity: 0 });
  });

  it('keeps quarantined holds releasable without allowing expired units back into sale', async () => {
    const { batch } = await receive('held', 5);
    await reserve();
    await prisma.$transaction(tx => adjustInventoryBatch(tx, { batchId: batch.id, action: 'quarantine', quarantined: true }));
    await expect(prisma.$transaction(tx => shipOrderInventory(tx, 'o', 'i', 1))).rejects.toThrow('INSUFFICIENT_ACTUAL_INVENTORY');
    await prisma.$transaction(tx => releaseOrderInventory(tx, 'o'));
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 0, availableQuantity: 0, reservedQuantity: 0 });
    expect(await prisma.inventoryBatch.findFirst()).toMatchObject({ quantity: 5, reservedQuantity: 0, status: 'quarantined' });
  });

  it('splits 3 + 2, consumes own holds first and cancels only the unshipped remainder', async () => {
    await mode('hybrid', 2);
    await receive('dated', 3, new Date(Date.now() + 86400000));
    await reserve();
    await reserve();
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({ quantity: 5, supplierBackorderQty: 2 });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 3, availableQuantity: 0 });
    await prisma.$transaction(tx => shipOrderInventory(tx, 'o', 'i', 4));
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({ fulfilledQuantity: 4, supplierBackorderQty: 1 });
    expect(await prisma.inventoryBatch.findFirst()).toMatchObject({ status: 'depleted', quantity: 0, reservedQuantity: 0 });
    await prisma.$transaction(tx => releaseOrderInventory(tx, 'o'));
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({ status: 'released', supplierBackorderQty: 0 });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 0, reservedQuantity: 0, shippedQuantity: 4 });
  });

  it.each([['own_only', 'in_stock', null], ['hybrid', 'inquiry', null], ['hybrid', 'out_of_stock', null],
    ['hybrid', 'limited', 1], ['supplier_sync', 'limited', 4], ['supplier_sync', 'out_of_stock', null]] as const)
    ('rejects insufficient %s %s %s atomically', async (stockMode, status, limit) => {
      await mode(stockMode, limit, status);
      await receive('physical', 3);
      await expect(reserve()).rejects.toThrow('INSUFFICIENT_AVAILABLE_INVENTORY');
      expect(await prisma.inventoryReservation.count()).toBe(0);
      expect(await prisma.inventoryBatch.findFirst()).toMatchObject({ reservedQuantity: 0 });
    });

  it('can ship supplier procurement from an explicitly received batch', async () => {
    await mode('supplier_sync');
    await reserve();
    const { batch } = await receive('arrived', 5);
    const trace = await prisma.$transaction(tx => shipOrderInventory(tx, 'o', 'i', 5, 'admin', { batchId: batch.id }));
    expect(trace).toEqual([{ batchId: batch.id, batchNumber: 'arrived', quantity: 5 }]);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 0, reservedQuantity: 0, shippedQuantity: 5 });
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({ status: 'fulfilled', supplierBackorderQty: 0 });
  });

  it('tracks receipts by source, excludes quarantined and expired units, and rejects direct edits', async () => {
    await prisma.$transaction(tx => setInboundInventory(tx, { productId, quantity: 12 }));
    await expect(receive('expired', 2, new Date(0))).rejects.toThrow('EXPIRED_BATCH');
    for (const receiptType of ['return', 'surplus', 'purchase'] as const) {
      const { account } = await prisma.$transaction(tx => receiveInventoryBatch(tx, {
        productId, quantity: 2, receiptType, batchNumber: receiptType, supplierRef: 'ref',
        expiryDate: receiptType === 'surplus' ? new Date(0) : null, allowQuarantinedExpired: true,
      }));
      expect(account.inboundQuantity).toBe(receiptType === 'purchase' ? 10 : 12);
    }
    expect(await prisma.inventoryBatch.findFirst({ where: { batchNumber: 'surplus' } })).toMatchObject({ status: 'quarantined', supplierRef: 'ref' });
    await expect(prisma.$transaction(tx => setActualInventory(tx, { productId, actualQuantity: 7 }))).rejects.toThrow('BATCH_ADJUSTMENT_REQUIRED');
    const { batch } = await receive('adjust', 6);
    const adjust = (action: 'outbound' | 'loss' | 'stocktake', quantity: number) =>
      prisma.$transaction(tx => adjustInventoryBatch(tx, { batchId: batch.id, action, quantity }));
    expect((await adjust('loss', 2)).account.actualQuantity).toBe(8);
    expect((await adjust('outbound', 1)).account.actualQuantity).toBe(7);
    expect((await adjust('stocktake', 2)).account.actualQuantity).toBe(6);
    await reserve();
    await expect(adjust('stocktake', 0)).rejects.toThrow('INVENTORY_BELOW_RESERVED');
    await prisma.$transaction(tx => releaseOrderInventory(tx, 'o'));
    expect((await adjust('stocktake', 0)).batch.status).toBe('depleted');
  });

  it('isolates locked variants and keeps listing and hazard flags untouched, including previews', async () => {
    await prisma.product.update({ where: { id: productId }, data: { hazardous: true, isListed: false, stockQuantity: -1 } });
    await prisma.$transaction(tx => editSupplierInventory(tx, productId, 'v', { supplierStatusLocked: true, supplierStatus: 'inquiry' }, 'admin'));
    const records = [record, { ...record, catalogNumber: 'V01' }, { ...record, catalogNumber: 'unknown' }];
    const preview = await syncPOST(request('', { records, source: 'demo', dryRun: true }));
    expect(await preview.json()).toMatchObject({ updatedCount: 0, lockedSkippedCount: 1, unmatchedCount: 1,
      rows: [{ status: 'preview', operation: 'create', before: null }, { status: 'locked' }, { status: 'unmatched' }],
    });
    expect(await prisma.inventoryAccount.count()).toBe(1);
    const result = await syncSupplierInventory(prisma, records, { source: 'demo', actorId: 'admin', syncedAt: new Date(1000) });
    expect(result).toMatchObject({ updatedCount: 1, lockedSkippedCount: 1, unmatchedCount: 1 });
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: 'v' } })).toMatchObject({ supplierStatus: 'inquiry', supplierSyncedAt: null });
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: null } })).toMatchObject({
      supplierSyncSource: 'demo', supplierQuantity: 4, supplierSyncedAt: new Date(1000), supplierLeadTime: '3天',
    });
    const nextPreview = await syncSupplierInventory(prisma, [{ ...record, supplierQuantity: 6 }], { source: 'demo', dryRun: true });
    expect(nextPreview.rows).toMatchObject([{ operation: 'update', before: { supplierQuantity: 4 }, changes: { supplierQuantity: 6 } }]);
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: null } })).toMatchObject({ supplierQuantity: 4 });
    expect(await prisma.product.findFirst()).toMatchObject({ isListed: false, hazardous: true, inStock: true });
  });

  it('inherits a locked shared pool for previews and never creates an independent variant', async () => {
    await receive('shared', 5);
    await prisma.$transaction(tx => editSupplierInventory(tx, productId, null,
      { stockMode: 'supplier_sync', supplierStatus: 'limited', supplierQuantity: 5, supplierStatusLocked: true }, 'admin'));
    const variantRecord = { ...record, catalogNumber: 'V01' };
    const preview = await syncSupplierInventory(prisma, [variantRecord], { source: 'locked', dryRun: true });
    expect(preview).toMatchObject({ matchedCount: 1, updatedCount: 0, lockedSkippedCount: 1,
      rows: [{ variantId: 'v', status: 'locked' }] });
    expect(await prisma.inventoryAccount.count({ where: { variantId: 'v' } })).toBe(0);
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: null } })).toMatchObject({ actualQuantity: 5, supplierQuantity: 5 });

    const applied = await syncSupplierInventory(prisma, [variantRecord], { source: 'locked', actorId: 'admin' });
    expect(applied).toMatchObject({ matchedCount: 1, updatedCount: 0, lockedSkippedCount: 1,
      rows: [{ variantId: 'v', status: 'locked' }] });
    expect(await prisma.inventoryAccount.count({ where: { variantId: 'v' } })).toBe(0);
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: null } })).toMatchObject({ actualQuantity: 5, supplierQuantity: 5 });
    await expect(prisma.$transaction(tx => assertVariantCheckoutStock(tx, [{ productId, variantId: 'v', quantity: 5 }]))).resolves.toBeUndefined();
    await expect(prisma.$transaction(tx => assertVariantCheckoutStock(tx, [{ productId, variantId: 'v', quantity: 6 }]))).rejects.toThrow('VARIANT_INSUFFICIENT_STOCK');
  });

  it('snapshots shared limits before previewing or applying either supplier row order', async () => {
    const parent = { ...record, supplierQuantity: 9 };
    const variant = { brand: record.brand, catalogNumber: 'V01', supplierStatus: 'limited' };
    const run = async (rows: (typeof variant)[]) => {
      await mode('hybrid', 5, 'limited');
      const options = { source: 'snapshot', syncedAt: new Date(1000) };
      const preview = await syncSupplierInventory(prisma, rows, { ...options, dryRun: true });
      expect(preview.rows).toMatchObject([
        { variantId: null, changes: { supplierQuantity: 9 } },
        { variantId: 'v', operation: 'create', changes: { supplierQuantity: 5, supplierLeadTime: null } },
      ]);
      expect(await prisma.inventoryAccount.count()).toBe(1);
      const applied = await syncSupplierInventory(prisma, rows, options);
      const accounts = await prisma.inventoryAccount.findMany({
        orderBy: { variantId: 'asc' },
        select: { variantId: true, stockMode: true, supplierQuantity: true, supplierLeadTime: true,
          availableQuantity: true, supplierSyncedAt: true, supplierStatus: true },
      });
      expect(accounts).toMatchObject([
        { variantId: null, supplierQuantity: 9, supplierLeadTime: '3天' },
        { variantId: 'v', stockMode: 'hybrid', supplierQuantity: 5, supplierLeadTime: null, availableQuantity: 0 },
      ]);
      return { preview, applied, accounts };
    };
    const forward = await run([parent, variant]);
    await prisma.inventoryAccount.deleteMany({ where: { productId } });
    expect(await run([variant, parent])).toEqual(forward);
  });

  it.each([1, { formula: '1+0', result: 1 }])('rejects formatted numeric XLSX identifiers before matching 1 or 0001 (%j)', async value => {
    getTestDb().exec(`INSERT INTO Product (id,catalogNumber,name,brand,price,stockQuantity,category,updatedAt)
      VALUES ('other','1','另一个商品','Mock',100,0,'test',CURRENT_TIMESTAMP)`);
    const book = new Workbook();
    const sheet = book.addWorksheet('feed');
    sheet.addRows([Object.keys(record), Object.values(record)]);
    sheet.getCell('B2').value = value;
    sheet.getCell('B2').numFmt = '0000';
    const form = new FormData();
    form.set('source', 'form');
    form.set('dryRun', 'false');
    form.set('file', new Blob([await book.xlsx.writeBuffer()]), 'feed.xlsx');
    const response = await syncPOST(new NextRequest('http://localhost/api/admin/inventory/supplier/sync', {
      method: 'POST', body: form,
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: expect.stringMatching(/第 2 行 catalogNumber.*文本/),
      rowErrors: [{ row: 2, column: 'catalogNumber', code: 'NUMERIC_CATALOG_NUMBER' }],
    });
    expect(await prisma.inventoryAccount.count()).toBe(0);
  });

  it('updates an uninitialized variant when the shared pool is not locked', async () => {
    await receive('shared', 5);
    const variantRecord = { ...record, catalogNumber: 'V01' };
    const preview = await syncSupplierInventory(prisma, [variantRecord], { source: 'open', dryRun: true });
    expect(preview).toMatchObject({ matchedCount: 1, updatedCount: 0, lockedSkippedCount: 0,
      rows: [{ variantId: 'v', status: 'preview', operation: 'create' }] });
    const applied = await syncSupplierInventory(prisma, [variantRecord], { source: 'open', actorId: 'admin' });
    expect(applied).toMatchObject({ matchedCount: 1, updatedCount: 1, lockedSkippedCount: 0,
      rows: [{ variantId: 'v', status: 'updated' }] });
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: 'v' } })).toMatchObject({
      actualQuantity: 0, availableQuantity: 0, supplierQuantity: 4, supplierStatusLocked: false,
    });
    expect(await prisma.inventoryAccount.findFirst({ where: { variantId: null } })).toMatchObject({ actualQuantity: 5 });
  });

  it('parses CSV/XLSX without losing catalog zeros and runs the CLI dry-run and actual import', async () => {
    const keys = Object.keys(record);
    const csv = [keys.join(','), Object.values(record).join(',')].join('\n');
    expect(await parseSupplierFile('feed.csv', Buffer.from(csv))).toEqual([record]);
    const book = new Workbook();
    book.addWorksheet('test').addRows([keys, Object.values(record)]);
    expect(await parseSupplierFile('feed.xlsx', Buffer.from(await book.xlsx.writeBuffer()))).toEqual([record]);
    const file = join(process.cwd(), 'node_modules', '.cache', 'phase2a-' + process.pid + '.json');
    writeFileSync(file, JSON.stringify([record]), { flag: 'wx' });
    try {
      const run = (...flags: string[]) => JSON.parse(execFileSync(process.execPath,
        ['--import', 'tsx', 'scripts/sync-supplier-inventory.ts', '--file', file, '--source', 'test', ...flags],
        { encoding: 'utf8', env: { ...process.env, DATABASE_PATH: process.env.DATABASE_PATH } }));
      expect(run('--dry-run')).toMatchObject({ matchedCount: 1, updatedCount: 0 });
      expect(await prisma.inventoryAccount.count()).toBe(0);
      expect(run()).toMatchObject({ updatedCount: 1 });
      expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ supplierQuantity: 4, supplierSyncSource: 'test' });
    } finally { unlinkSync(file); }
  });

  it('uses the same sellable quantity for the search variant, presentation and pricing', async () => {
    await prisma.$transaction(tx => editSupplierInventory(tx, productId, 'v', {
      stockMode: 'hybrid', supplierStatus: 'limited', supplierQuantity: 3, supplierLeadTime: '2天',
    }, 'admin'));
    const read = async () => (await ProductSearchService.search({ keyword: '0001' })).products[0].variants![0];
    const variant = await read();
    expect(variant).toMatchObject({ inStock: true, stockMode: 'hybrid', stockQuantity: 0 });
    expect(getProductFulfillmentPresentation({ ...variant, inStock: true, salesUnit: '盒' })).toMatchObject({ label: '有货', detail: '预计 2天' });
    await prisma.$transaction(tx => receiveInventoryBatch(tx, { productId, variantId: 'v', batchNumber: 'V', quantity: 2 }));
    expect(getProductFulfillmentPresentation({ ...await read(), inStock: true, salesUnit: '盒' })).toMatchObject({ label: '库存紧张', detail: '仅余 2盒' });
    const priced = await verifyAndPriceItems([{ productId, variantId: 'v', name: '合成商品', quantity: 6, price: 100 }]);
    expect(priced.verifiedItems[0].stockQuantity).toBe(5);
    expect(getVerifiedInventoryError(priced.verifiedItems[0])).toBe('INSUFFICIENT_STOCK');
  });

  it('paginates alerts before loading detail, reverse-searches batches and variants, audits writes with MFA', async () => {
    const body = { productId, variantId: 'v', batchNumber: 'LOT-V', quantity: 3, expiryDate: new Date(Date.now() + 86400000), stepUpToken: 'grant' };
    mocks.consume.mockResolvedValueOnce(false);
    expect((await POST(request('', body))).status).toBe(403);
    expect(await prisma.inventoryAccount.count()).toBe(0);
    const created = await POST(request('', body));
    expect(created.status).toBe(201);
    expect(mocks.admin).toHaveBeenCalledWith('inventory.write', { token: 'grant', action: 'admin_sensitive' });
    const { batch, account } = await created.json();
    await prisma.productVariant.update({ where: { id: 'v' }, data: { salesUnit: '盒' } });
    await receive('base', 8);
    const list = await (await GET(request('?pageSize=1'))).json();
    expect(list).toMatchObject({ total: 2, alertCounts: { low_stock: 1, expiring_soon: 1, expired: 0 } });
    expect(list.accounts).toHaveLength(1);
    for (const search of ['LOT-V', 'v01']) {
      const filtered = await (await GET(request('?alert=expiring_soon&search=' + search))).json();
      expect(filtered).toMatchObject({ total: 1, accounts: [{
        variant: { spec: '盒', salesUnit: '盒' }, id: account.id,
        alerts: { expiring_soon: true, expired: false, low_stock: true, quarantined: false },
      }] });
    }
    const change = (fields: object) => PATCH(request('', { batchId: batch.id, ...fields }));
    expect((await change({ action: 'quarantine', quarantined: true })).status).toBe(200);
    expect(await prisma.inventoryAccount.findUnique({ where: { id: account.id } })).toMatchObject({ actualQuantity: 0 });
    expect(await (await GET(request('?search=LOT-V'))).json()).toMatchObject({ accounts: [{ alerts: { quarantined: true } }] });
    await change({ action: 'quarantine', quarantined: false });
    await change({ action: 'loss', quantity: 1 });
    const history = await (await historyGET(request('?accountId=' + account.id + '&type=loss'))).json();
    expect(history).toMatchObject({ total: 1, transactions: [{ batchNumber: 'LOT-V', actorId: 'admin', actualBefore: 3, actualAfter: 2 }] });
    expect(await prisma.auditLog.count({ where: { targetId: batch.id } })).toBe(4);
    await change({ action: 'expiry', expiryDate: new Date(0) });
    expect(await (await GET(request('?alert=expired'))).json()).toMatchObject({ total: 1, accounts: [{ availableQuantity: 0, alerts: { expired: true } }] });
    await prisma.product.update({ where: { id: productId }, data: { deletedAt: new Date() } });
    expect(await (await GET(request())).json()).toMatchObject({ total: 0 });
  });

  it('previews CSV uploads without writing, then applies XLSX with the same contract', async () => {
    const upload = async (name: string, data: Blob, dryRun: boolean) => {
      const form = new FormData();
      form.set('source', 'form');
      form.set('dryRun', String(dryRun));
      form.set('file', data, name);
      const result = await syncPOST(new NextRequest('http://localhost/api/admin/inventory/supplier/sync', {
        method: 'POST', body: form,
      }));
      expect(result.status).toBe(200);
      return result.json();
    };
    const csv = [Object.keys(record).join(','), Object.values(record).join(',')].join('\n');
    expect(await upload('feed.csv', new Blob([csv]), true)).toMatchObject({ updatedCount: 0, matchedCount: 1 });
    expect(await prisma.inventoryAccount.count()).toBe(0);
    const book = new Workbook();
    book.addWorksheet('test').addRows([Object.keys(record), Object.values(record)]);
    expect(await upload('feed.xlsx', new Blob([await book.xlsx.writeBuffer()]), false)).toMatchObject({ updatedCount: 1 });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ supplierSyncSource: 'form', supplierQuantity: 4 });
  });

  it('shows inherited limits in the supplier editor before the first package write', async () => {
    await mode('supplier_sync', 3, 'limited');
    const result = await (await supplierGET(request('?stockMode=supplier_sync&supplierStatus=limited'))).json();
    expect(result.total).toBe(2);
    expect(result.accounts[1]).toMatchObject({ variantId: 'v', id: null, updatedAt: null, supplierStatus: 'limited', supplierQuantity: 3 });
  });

  it('pages all catalog entries even without accounts and filters by lock, category and mode', async () => {
    const list = async (query: string) => (await supplierGET(request(query))).json();
    await prisma.productVariant.create({ data: { id: 'inactive', productId, catalogNumber: 'OFF', spec: '盒', price: 100, isActive: false } });
    expect(await list('?page=2&pageSize=1')).toMatchObject({ total: 2, accounts: [{ variantId: 'v', id: null }] });
    expect((await supplierPATCH(request('', { productId, variantId: 'v', stockMode: 'hybrid', supplierStatusLocked: true,
      reason: '核对厂家快照', expectedUpdatedAt: null }))).status).toBe(200);
    expect(await prisma.auditLog.findFirst({ where: { action: 'inventory.supplier.edit' } })).toMatchObject({ reason: '核对厂家快照' });
    expect(await list('?brand=Mock&category=test&stockMode=hybrid&locked=true')).toMatchObject({ total: 1, accounts: [{ variantId: 'v' }] });
    const sync = await syncPOST(request('', { source: 'api', records: [record, { ...record, catalogNumber: 'V01' }] }));
    expect(await sync.json()).toMatchObject({ updatedCount: 1, lockedSkippedCount: 1 });
    expect(await prisma.auditLog.count({ where: { actorId: 'admin' } })).toBe(3);
  });

  it('rejects a stale supplier edit without clobbering a concurrent update', async () => {
    await mode('supplier_sync', 9, 'limited');
    const list = await (await supplierGET(request())).json();
    const expectedUpdatedAt = list.accounts[0].updatedAt;
    expect(expectedUpdatedAt).toBe((await prisma.inventoryAccount.findFirstOrThrow()).updatedAt.toISOString());
    await syncSupplierInventory(prisma, [{ ...record, supplierQuantity: 0 }], { source: 'feed' });

    const response = await supplierPATCH(request('', {
      productId, variantId: null, supplierLeadTime: '6 天', reason: '过期快照', expectedUpdatedAt,
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'INVENTORY_CONFLICT' });
    const current = await prisma.inventoryAccount.findFirstOrThrow();
    expect(current).toMatchObject({ supplierQuantity: 0, supplierLeadTime: '3天' });
    const equivalentOffsetTimestamp = new Date(current.updatedAt.getTime() + 8 * 60 * 60 * 1000).toISOString().replace('Z', '+08:00');
    const retry = await supplierPATCH(request('', {
      productId, variantId: null, supplierLeadTime: '6 天', reason: '核对后重试', expectedUpdatedAt: equivalentOffsetTimestamp,
    }));
    expect(retry.status).toBe(200);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ supplierQuantity: 0, supplierLeadTime: '6 天' });
  });

  it.each([
    ['missing', undefined],
    ['empty', '  '],
    ['invalid', 'not-a-date'],
    ['non-string', 123],
  ])('rejects an external supplier edit with a %s expectedUpdatedAt', async (_label, expectedUpdatedAt) => {
    const body = { productId, variantId: null, supplierLeadTime: '6 天',
      ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }) };
    const response = await supplierPATCH(request('', body));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'EXPECTED_UPDATED_AT_REQUIRED' });
    expect(await prisma.inventoryAccount.count()).toBe(0);
  });

  it('rejects a missing-to-created supplier edit when another writer initializes the account', async () => {
    const list = await (await supplierGET(request('?page=1&pageSize=2'))).json();
    expect(list.accounts.find((account: { variantId: string | null }) => account.variantId === 'v')).toMatchObject({ id: null, updatedAt: null });
    await prisma.$transaction(tx => editSupplierInventory(tx, productId, 'v', { supplierQuantity: 2 }, 'admin'));

    const response = await supplierPATCH(request('', {
      productId, variantId: 'v', supplierStatus: 'limited', expectedUpdatedAt: null,
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'INVENTORY_CONFLICT' });
    expect(await prisma.inventoryAccount.findFirst({ where: { productId, variantId: 'v' } })).toMatchObject({ supplierQuantity: 2 });
  });

  it('suggests FEFO lots, rejects invalid substitutions and persists the actual multi-lot trace', async () => {
    const a = await receive('A', 5, new Date(Date.now() + 86400000));
    const b = await receive('B', 3);
    await reserve();
    const params = { params: Promise.resolve({ id: 'o' }) };
    const info = await (await detail(request(), params)).json();
    expect(info.order.items[0].suggestedBatchAllocations).toMatchObject([{ batchNumber: 'A', quantity: 5 }]);
    const send = (choice: object) => ship(request('', { method: 'dedicated_delivery', items: [{ orderItemId: 'i', quantity: 5, ...choice }] }), params);
    expect((await send({ batchId: b.batch.id })).status).toBe(409);
    expect((await send({ batchAllocations: [{ batchId: b.batch.id, quantity: 1 }] })).status).toBe(400);
    expect(await prisma.shipment.count()).toBe(0);
    const parts = [{ batchId: b.batch.id, quantity: 3 }, { batchId: a.batch.id, quantity: 2 }];
    const sent = await send({ batchAllocations: parts });
    expect(sent.status).toBe(201);
    const line = await prisma.shipmentItem.findFirstOrThrow();
    expect(line).toMatchObject({ batchId: b.batch.id, batchNumber: 'B' });
    expect(JSON.parse(line.batchAllocations)).toEqual([{ ...parts[0], batchNumber: 'B' }, { ...parts[1], batchNumber: 'A' }]);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 3, availableQuantity: 3, reservedQuantity: 0 });
    expect(await prisma.inventoryBatch.findUnique({ where: { id: a.batch.id } })).toMatchObject({ quantity: 3, reservedQuantity: 0 });
  });
});

it('migrates legacy balances and open orders without breaking FKs or allowing duplicate product accounts', () => {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE Product(id TEXT PRIMARY KEY, stockQuantity INTEGER, inStock BOOLEAN DEFAULT 1); CREATE TABLE ProductVariant(id TEXT PRIMARY KEY); CREATE TABLE ShipmentItem(id TEXT PRIMARY KEY); CREATE TABLE "Order"(id TEXT PRIMARY KEY); CREATE TABLE OrderItem(id TEXT PRIMARY KEY);');
    const migration = (folder: string) => readFileSync(join('prisma/migrations', folder, 'migration.sql'), 'utf8');
    db.exec(migration('20260713060000_add_inventory_batches'));
    db.exec(`
      INSERT INTO Product(id) VALUES ('p'),('q'),('r');
      INSERT INTO "Order" VALUES ('o');
      INSERT INTO OrderItem VALUES ('i');
      INSERT INTO InventoryAccount (id,productId,actualQuantity,availableQuantity,reservedQuantity,updatedAt)
        VALUES ('a','p',-1,-1,2,CURRENT_TIMESTAMP),('b','q',5,5,0,CURRENT_TIMESTAMP);
      INSERT INTO InventoryReservation (id,inventoryAccountId,orderId,orderItemId,quantity,fulfilledQuantity,updatedAt)
        VALUES ('res','a','o','i',3,1,CURRENT_TIMESTAMP);
      INSERT INTO InventoryBatch (id,inventoryAccountId,batchNumber,quantity,updatedAt) VALUES ('lot','b','B',5,CURRENT_TIMESTAMP);
    `);
    db.exec(migration('20261212103000_add_dual_pool_inventory'));
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.prepare('SELECT * FROM InventoryAccount WHERE id=?').get('a')).toMatchObject({ actualQuantity: 0, reservedQuantity: 0, stockMode: 'supplier_sync' });
    expect(db.prepare('SELECT * FROM InventoryReservation').get()).toMatchObject({ supplierBackorderQty: 2 });
    expect(db.prepare('SELECT * FROM InventoryBatch').get()).toMatchObject({ status: 'active', quantity: 5 });
    expect(db.prepare('SELECT * FROM InventoryAccount WHERE id=?').get('b')).toMatchObject({ actualQuantity: 5, stockMode: 'own_only' });
    const insert = db.prepare('INSERT INTO InventoryAccount(id,productId,updatedAt) VALUES(?,?,CURRENT_TIMESTAMP)');
    expect(() => insert.run('c', 'p')).toThrow(/UNIQUE/);
    insert.run('d', 'r');
    expect(db.prepare('SELECT * FROM InventoryAccount WHERE id=?').get('d')).toMatchObject({ actualQuantity: 0, availableQuantity: 0 });
  } finally { db.close(); }
});
