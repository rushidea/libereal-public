import { describe, it, expect, beforeAll, beforeEach, vi, afterAll } from 'vitest';

const sessionMocks = vi.hoisted(() => ({ requireAdminStepUp: vi.fn() }));

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));
vi.mock('@/lib/admin-mfa-settings', () => ({
  isAdminMfaScenarioEnabled: vi.fn(async () => false),
  requiresAdminMfaForPermission: vi.fn(async () => false),
}));
vi.mock('@/lib/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/session')>()),
  requireAdminStepUp: sessionMocks.requireAdminStepUp,
}));

import * as sessions from '@/lib/session';
import * as organizations from '@/lib/organization-service';
import { prisma } from '@/lib/prisma';
import { receiveInventoryBatch, reserveOrderInventory } from '@/lib/inventory';
import { PATCH as generalPATCH } from '@/app/api/orders/[id]/route';
import { GET as orderGET, PATCH as orderPATCH } from '@/app/api/admin/orders/[id]/route';
import { POST as shipmentPOST } from '@/app/api/admin/orders/[id]/shipments/route';
import { POST as adjustmentPOST } from '@/app/api/admin/orders/[id]/adjustments/route';
import { POST as pointsRefundPOST } from '@/app/api/admin/orders/[id]/points-refund/route';
import { PATCH as archivePATCH } from '@/app/api/admin/orders/archive/route';
import { GET as archivedGET } from '@/app/api/admin/orders/archived/route';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminMfaScenarioEnabled, requiresAdminMfaForPermission } from '@/lib/admin-mfa-settings';
import { getTestDb, closeTestDb, seedAdmin, seedUser, clearAllTables } from './db-helpers';

beforeAll(() => { getTestDb(); });
afterAll(() => { closeTestDb(); });

function seedOrder(db: ReturnType<typeof getTestDb>, order: {
  id: string;
  email: string;
  items?: string;
  subtotal?: number;
  status?: string;
  shippingMethod?: string;
  archivedAt?: string | null;
}) {
  db.prepare(`INSERT OR IGNORE INTO Product (id, catalogNumber, name, brand, price, stockQuantity, applications, reactivity, createdAt, updatedAt) VALUES ('p1', 'p1', '产品A', '测试品牌', 100, -1, '[]', '[]', datetime('now'), datetime('now'))`).run();
  db.prepare(`
    INSERT INTO "Order" (id, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt, archivedAt)
    VALUES (?, ?, ?, ?, ?, ?, '[]', datetime('now'), datetime('now'), ?)
  `).run(
    order.id,
    order.email,
    order.subtotal ?? 200,
    order.subtotal ?? 200,
    order.status ?? 'pending',
    order.shippingMethod ?? 'logistics',
    order.archivedAt ?? null,
  );
  const item = JSON.parse(order.items ?? JSON.stringify([{ productId: 'p1', name: '产品A', price: 100, quantity: 2 }]))[0];
  db.prepare(`
    INSERT INTO OrderItem (id, orderId, position, productId, name, unitPrice, quantity, shippedQty, status, createdAt, updatedAt)
    VALUES (?, ?, 0, ?, ?, ?, ?, 0, 'pending', datetime('now'), datetime('now'))
  `).run(`${order.id}_item_0`, order.id, item.productId ?? null, item.name, item.price, item.quantity);
}

describe('GET /api/admin/orders/[id]', () => {
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedOrder(db, { id: 'o1', email: 'u1@test.com' });
  });

  it('returns order by id', async () => {
    getTestDb().prepare('UPDATE OrderItem SET catalogNumber = ?, metadata = ? WHERE orderId = ?')
      .run('CAT-A', JSON.stringify({ spec: '10 mL' }), 'o1');
    const res = await orderGET(new NextRequest('http://localhost:3000/api/admin/orders/o1') as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.order.id).toBe('o1');
    expect(json.order.email).toBe('u1@test.com');
    expect(json.order.items).toEqual([
      expect.objectContaining({ productId: 'p1', name: '产品A', catalogNumber: 'CAT-A', spec: '10 mL', price: 100, quantity: 2 }),
    ]);
    expect(json.order.payment).toBeNull();
    expect(json.order).not.toHaveProperty('paymentAttempts');
  });

  it('returns 404 for non-existent order', async () => {
    const res = await orderGET(new NextRequest('http://localhost:3000/api/admin/orders/nonexistent') as NextRequest, {
      params: Promise.resolve({ id: 'nonexistent' }),
    });
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/admin/orders/[id]', () => {
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedOrder(db, { id: 'o1', email: 'u1@test.com' });
  });

  function makePatch(id: string, body: object): NextRequest {
    return new NextRequest(`http://localhost:3000/api/admin/orders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it.each([['admin', orderPATCH], ['general', generalPATCH]] as const)(
    'rechecks the tier on prepaid completion through the %s route even after monthly evaluation',
    async (_label, handler) => {
      const db = getTestDb();
      seedUser(db, { id: 'buyer', email: 'u1@test.com', tier: 'standard' });
      db.exec(`
        UPDATE User SET tierBelowSince=CURRENT_TIMESTAMP,tierEvaluatedAt=CURRENT_TIMESTAMP WHERE id='buyer';
        UPDATE "Order" SET customerId='buyer',status='shipped',paymentMethod='alipay',paidAt=CURRENT_TIMESTAMP WHERE id='o1';
        UPDATE OrderItem SET shippedQty=quantity WHERE orderId='o1';
        INSERT INTO Shipment (id, orderId, method, status, shippedAt, deliveredAt, createdAt, updatedAt)
          VALUES ('ship_o1', 'o1', 'logistics', 'delivered', datetime('now'), datetime('now'), datetime('now'), datetime('now'));
        INSERT INTO ShipmentItem (id, shipmentId, orderItemId, quantity, createdAt)
          VALUES ('ship_o1_item', 'ship_o1', 'o1_item_0', 2, datetime('now'));
      `);
      const response = await handler(makePatch('o1', { status: 'completed' }), { params: Promise.resolve({ id: 'o1' }) });
      expect(response.status).toBe(200);
      expect(db.prepare("SELECT tierBelowSince FROM User WHERE id='buyer'").get()).toEqual({ tierBelowSince: null });
      expect(db.prepare("SELECT rollingSpend FROM UserTierHistory WHERE userId='buyer'").get()).toEqual({ rollingSpend: 200 });
    },
  );

  async function seedSharedParentVariantReservation() {
    const db = getTestDb();
    db.exec(`
      UPDATE Product
      SET catalogNumber = 'SHARED-CAT', spec = 'Parent 1 L', stockQuantity = 4, inStock = 1
      WHERE id = 'p1';
      INSERT INTO ProductVariant(id, productId, catalogNumber, spec, price)
        VALUES ('shared-pack', 'p1', 'SHARED-CAT', 'Variant 50 µL', 100);
      INSERT INTO InventoryAccount (
        id, stockMode, supplierStatus, productId, variantId,
        actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity,
        createdAt, updatedAt
      ) VALUES
        ('shared-parent-account', 'own_only', 'in_stock', 'p1', NULL, 4, 4, 0, 0, 0, datetime('now'), datetime('now')),
        ('shared-variant-account', 'own_only', 'in_stock', 'p1', 'shared-pack', 4, 4, 0, 0, 0, datetime('now'), datetime('now'));
    `);
    await prisma.$transaction(tx => reserveOrderInventory(tx, 'o1'));
  }

  it.each([
    { label: 'parent', inputSpec: ' parent 1 l ', expectedSpec: 'Parent 1 L', accountId: 'shared-parent-account', variantId: null },
    { label: 'variant', inputSpec: ' variant 50 µl ', expectedSpec: 'Variant 50 µL', accountId: 'shared-variant-account', variantId: 'shared-pack' },
  ])('replaces a pending line by top-level spec and reserves the $label pool canonically', async ({ inputSpec, expectedSpec, accountId, variantId }) => {
    await seedSharedParentVariantReservation();

    const response = await generalPATCH(makePatch('o1', {
      items: [{
        productId: 'p1', catalogNumber: ' SHARED-CAT ', name: '产品A', price: 100,
        quantity: 2, spec: inputSpec,
      }],
      confirmWarnings: true,
    }), { params: Promise.resolve({ id: 'o1' }) });

    expect(response.status).toBe(200);
    const item = await prisma.orderItem.findFirstOrThrow({ include: { inventoryReservation: true } });
    expect(item).toMatchObject({ productId: 'p1', quantity: 2, inventoryExempt: false });
    expect(JSON.parse(item.metadata ?? '{}')).toEqual({
      ...(variantId ? { variantId } : {}),
      spec: expectedSpec,
    });
    expect(item.inventoryReservation).toMatchObject({
      inventoryAccountId: accountId, quantity: 2, status: 'active',
    });
    expect(await prisma.inventoryReservation.count()).toBe(1);

    expect(await prisma.inventoryAccount.findUnique({ where: { id: 'shared-parent-account' } }))
      .toMatchObject({ reservedQuantity: variantId ? 0 : 2, availableQuantity: variantId ? 4 : 2 });
    expect(await prisma.inventoryAccount.findUnique({ where: { id: 'shared-variant-account' } }))
      .toMatchObject({ reservedQuantity: variantId ? 2 : 0, availableQuantity: variantId ? 2 : 4 });
  });

  it('rejects a mismatched shared catalog specification without releasing the old reservation', async () => {
    await seedSharedParentVariantReservation();

    const response = await generalPATCH(makePatch('o1', {
      items: [{
        productId: 'p1', catalogNumber: ' shared-cat ', name: '产品A', price: 100,
        quantity: 2, spec: ' unknown package ',
      }],
      confirmWarnings: true,
    }), { params: Promise.resolve({ id: 'o1' }) });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: 'CATALOG_LINE_UNAVAILABLE' });
    expect(await prisma.orderItem.findMany()).toMatchObject([
      { id: 'o1_item_0', productId: 'p1', quantity: 2, metadata: null },
    ]);
    expect(await prisma.inventoryReservation.findMany()).toMatchObject([
      { orderItemId: 'o1_item_0', inventoryAccountId: 'shared-parent-account', quantity: 2, status: 'active' },
    ]);
    expect(await prisma.inventoryReservation.count()).toBe(1);
    expect(await prisma.inventoryAccount.findUnique({ where: { id: 'shared-parent-account' } }))
      .toMatchObject({ reservedQuantity: 2, availableQuantity: 2 });
    expect(await prisma.inventoryAccount.findUnique({ where: { id: 'shared-variant-account' } }))
      .toMatchObject({ reservedQuantity: 0, availableQuantity: 4 });
  });

  it('rejects closing a paid Alipay order without refund', async () => {
    getTestDb().prepare(`UPDATE "Order" SET status = 'pending', paymentMethod = 'alipay', paidAt = datetime('now') WHERE id = 'o1'`).run();
    const res = await orderPATCH(makePatch('o1', { status: 'closed' }) as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: 'PAID_ORDER_REFUND_REQUIRED' });
    expect(getTestDb().prepare('SELECT status FROM "Order" WHERE id = ?').get('o1')).toEqual({ status: 'pending' });
  });

  it.each([
    ['customer order route', generalPATCH],
    ['admin order route', orderPATCH],
  ] as const)('returns a clear 409 for an ambiguous active email on the %s and rolls back the update', async (_label, handler) => {
    const db = getTestDb();
    seedUser(db, { id: 'buyer_lower', email: 'buyer@example.test' });
    seedUser(db, { id: 'buyer_upper', email: 'Buyer@example.test' });
    db.prepare(`UPDATE "Order" SET email = 'BUYER@EXAMPLE.TEST', customerId = NULL, status = 'pending', paymentMethod = 'bank_transfer' WHERE id = 'o1'`).run();

    const customerRoute = handler === generalPATCH;
    if (customerRoute) {
      seedUser(db, { id: 'reviewer', email: 'reviewer@example.test' });
      db.exec(`UPDATE "Order" SET owner_scope='organization', organization_id='org' WHERE id='o1'`);
    }
    const snapshot = () => ({
      order: db.prepare('SELECT status, customerId, total FROM "Order" WHERE id = ?').get('o1'),
      items: db.prepare('SELECT id, quantity, unitPrice FROM OrderItem WHERE orderId = ?').all('o1'),
      histories: db.prepare('SELECT COUNT(*) AS count FROM OrderStatusHistory WHERE orderId = ?').get('o1'),
      events: db.prepare('SELECT COUNT(*) AS count FROM OrderEvent WHERE orderId = ?').get('o1'),
    });
    const before = snapshot();
    const actor = customerRoute ? vi.spyOn(sessions, 'requireActiveSession').mockResolvedValueOnce({
      id: 'reviewer', email: 'reviewer@example.test', role: 'customer',
    }) : null;
    const approval = customerRoute ? vi.spyOn(organizations, 'requireOrganizationPermission')
      .mockResolvedValueOnce({ id: 'reviewer-membership' } as never) : null;
    const path = customerRoute ? '/api/orders/o1' : '/api/admin/orders/o1';
    let response: Response;
    try {
      response = await handler(new NextRequest('http://localhost:3000' + path, {
        method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }),
      }), { params: Promise.resolve({ id: 'o1' }) });
      if (approval) expect(approval).toHaveBeenCalledWith('reviewer', 'org', 'organization.orders.review');
    } finally {
      actor?.mockRestore();
      approval?.mockRestore();
    }
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(customerRoute
      ? {
        code: 'ORG_ORDER_REVIEW_PREVIEW_REQUIRED',
        error: '请在组织采购页面查看订单明细后提交组织审核。',
      }
      : {
        code: 'AMBIGUOUS_CUSTOMER_ACCOUNT',
        error: '存在多个同邮箱客户账号，请指定明确客户后重试。',
      });
    expect(snapshot()).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS count FROM InventoryReservation WHERE orderId = ?').get('o1')).toEqual({ count: 0 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({ count: 0 });
  });

  it.each([
    { status: 403, code: 'ACCOUNT_DEACTIVATED', error: '账户已停用，不能提交交易。' },
    { status: 409, code: 'AMBIGUOUS_CUSTOMER_ACCOUNT', error: '存在多个同邮箱客户账号，请指定明确客户后重试。' },
  ])('rejects an item-only pending edit without changing holds or credit for $code', async ({ status, code, error }) => {
    const db = getTestDb();
    seedUser(db, { id: 'buyer', email: 'buyer@example.test' });
    if (code === 'ACCOUNT_DEACTIVATED') {
      db.exec("UPDATE User SET deactivatedAt = CURRENT_TIMESTAMP WHERE id = 'buyer'");
    } else {
      seedUser(db, { id: 'buyer_upper', email: 'Buyer@example.test' });
    }
    db.prepare('UPDATE "Order" SET customerId = ?, email = ? WHERE id = ?')
      .run(status === 403 ? 'buyer' : null, 'BUYER@EXAMPLE.TEST', 'o1');
    db.exec(`
      INSERT INTO CreditAccount (id, userId, baseLimit, usedAmount, status, paymentTermDays, createdAt, updatedAt)
        SELECT 'credit-' || id, id, 1000, 125, 'active', 30, datetime('now'), datetime('now')
        FROM User WHERE id IN ('buyer', 'buyer_upper');
      UPDATE Product SET stockQuantity = 0 WHERE id = 'p1';
    `);
    await prisma.$transaction(async tx => {
      await receiveInventoryBatch(tx, { productId: 'p1', batchNumber: 'pending-edit', quantity: 4 });
      await reserveOrderInventory(tx, 'o1');
    });
    const snapshot = () => ({
      items: db.prepare('SELECT * FROM OrderItem WHERE orderId = ? ORDER BY position').all('o1'),
      reservations: db.prepare('SELECT * FROM InventoryReservation WHERE orderId = ? ORDER BY id').all('o1'),
      stock: db.prepare('SELECT * FROM InventoryAccount ORDER BY id').all(),
      productStock: db.prepare('SELECT stockQuantity FROM Product WHERE id = ?').get('p1'),
      credit: db.prepare('SELECT * FROM CreditAccount ORDER BY id').all(),
    });
    const before = snapshot();
    expect(before.reservations).toHaveLength(1);
    expect(before.stock).toContainEqual(expect.objectContaining({ availableQuantity: 2, reservedQuantity: 2 }));
    expect(before.credit).toHaveLength(status === 403 ? 1 : 2);

    const response = await generalPATCH(makePatch('o1', {
      items: [{ productId: 'p1', catalogNumber: 'p1', name: '产品A', price: 100, quantity: 1 }],
      confirmWarnings: true,
    }), { params: Promise.resolve({ id: 'o1' }) });

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ code, error });
    expect(snapshot()).toEqual(before);
  });

  it('updates status through an allowed transition', async () => {
    const res = await orderPATCH(makePatch('o1', { status: 'cancelled' }) as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.order.status).toBe('cancelled');

    const db = getTestDb();
    const o1 = db.prepare('SELECT status FROM "Order" WHERE id = ?').get('o1') as { status: string };
    expect(o1.status).toBe('cancelled');
    const history = db.prepare('SELECT fromStatus, toStatus FROM OrderStatusHistory WHERE orderId = ?')
      .all('o1') as Array<{ fromStatus: string; toStatus: string }>;
    expect(history).toEqual([{ fromStatus: 'pending', toStatus: 'cancelled' }]);
  });

  it('rejects an invalid status transition', async () => {
    const res = await orderPATCH(makePatch('o1', { status: 'shipped' }) as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });
    expect(res.status).toBe(409);
  });

  it.each([
    ['confirmed', 'partially_shipped'], ['confirmed', 'shipped'], ['confirmed', 'completed'],
    ['partially_shipped', 'shipped'], ['partially_shipped', 'completed'],
  ])('rejects %s -> %s on both generic routes without moving stock', async (from, status) => {
    getTestDb().prepare('UPDATE "Order" SET status = ? WHERE id = ?').run(from, 'o1');
    for (const handler of [orderPATCH, generalPATCH]) {
      const response = await handler(makePatch('o1', { status }), { params: Promise.resolve({ id: 'o1' }) });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'INVALID_ORDER_TRANSITION' });
    }
    expect(await prisma.order.findFirst()).toMatchObject({ status: from });
    expect(await prisma.shipment.count()).toBe(0);
  });

  it('releases the original batch before replacing pending lines and rolls back a failed edit', async () => {
    getTestDb().exec("UPDATE Product SET stockQuantity = 0 WHERE id = 'p1'");
    await prisma.$transaction(async tx => {
      await receiveInventoryBatch(tx, { productId: 'p1', batchNumber: 'edit', quantity: 4 });
      await reserveOrderInventory(tx, 'o1');
    });
    const edit = (quantity: number) => generalPATCH(makePatch('o1', {
      items: [{ productId: 'p1', catalogNumber: 'p1', name: '产品A', price: 100, quantity, shippedQty: 1 }],
      confirmWarnings: true,
    }), { params: Promise.resolve({ id: 'o1' }) });
    expect((await edit(4)).status).toBe(200);
    const replacement = await prisma.orderItem.findFirstOrThrow();
    expect(replacement.id).not.toBe('o1_item_0');
    expect(replacement).toMatchObject({ quantity: 4, shippedQty: 0 });
    expect((await edit(5)).status).toBe(409);
    expect(await prisma.orderItem.findMany()).toEqual([replacement]);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 4, availableQuantity: 0 });
    expect(await prisma.inventoryBatch.findFirst()).toMatchObject({ reservedQuantity: 4 });
    expect(await prisma.inventoryReservation.findMany()).toMatchObject([
      { orderItemId: replacement.id, quantity: 4, status: 'active' },
    ]);
    expect(await prisma.inventoryReservationBatch.count()).toBe(1);
    expect(await prisma.inventoryTransaction.count({ where: { type: 'release' } })).toBe(1);
  });

  it('rolls back released holds when a blank-product replacement resolves to zero stock', async () => {
    const db = getTestDb();
    db.exec("UPDATE Product SET stockQuantity = 0 WHERE id = 'p1'; INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, applications, reactivity, createdAt, updatedAt) VALUES ('p-zero', 'ZERO', '零库存', '测试品牌', 100, 0, '[]', '[]', datetime('now'), datetime('now'))");
    await prisma.$transaction(async tx => {
      await receiveInventoryBatch(tx, { productId: 'p1', batchNumber: 'edit', quantity: 2 });
      await reserveOrderInventory(tx, 'o1');
    });
    const response = await generalPATCH(makePatch('o1', {
      items: [
        { productId: 'p1', catalogNumber: 'p1', name: '产品A', price: 100, quantity: 1 },
        { productId: '', catalogNumber: ' zero ', brand: ' 测试品牌 ', name: '零库存', price: 100, quantity: 1 },
      ],
      confirmWarnings: true,
    }), { params: Promise.resolve({ id: 'o1' }) });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: 'INSUFFICIENT_AVAILABLE_INVENTORY' });
    expect(await prisma.orderItem.findMany({ orderBy: { position: 'asc' } })).toMatchObject([
      { productId: 'p1', quantity: 2 },
    ]);
    expect(await prisma.inventoryReservation.findMany()).toMatchObject([
      { orderItemId: 'o1_item_0', quantity: 2, status: 'active' },
    ]);
    expect(await prisma.inventoryAccount.findFirst({ where: { productId: 'p1', variantId: null } }))
      .toMatchObject({ reservedQuantity: 2, availableQuantity: 0 });
  });

  it('rejects ambiguous replacement lines and persists an explicit variant without a product ID', async () => {
    getTestDb().exec(`
      INSERT INTO ProductVariant(id,productId,catalogNumber,spec,price)
        VALUES ('pack-a','p1','PACK','A',100), ('pack-b','p1','PACK','B',100);
    `);
    const edit = (variantId?: string) => generalPATCH(makePatch('o1', {
      items: [{ catalogNumber: 'PACK', name: '产品A', price: 100, quantity: 1, variantId, inventoryExempt: true }],
      confirmWarnings: true,
    }), { params: Promise.resolve({ id: 'o1' }) });
    expect((await edit()).status).toBe(409);
    expect(await prisma.orderItem.findFirst()).toMatchObject({ id: 'o1_item_0', quantity: 2 });
    expect((await edit('pack-a')).status).toBe(200);
    const saved = await prisma.orderItem.findFirstOrThrow({ include: { inventoryReservation: true } });
    expect(saved).toMatchObject({ productId: 'p1', inventoryExempt: false, inventoryReservation: { quantity: 1 } });
    expect(JSON.parse(saved.metadata!)).toMatchObject({ variantId: 'pack-a' });
  });

  it('creates a shipment and updates shipped quantities', async () => {
    getTestDb().prepare(`UPDATE "Order" SET status = 'confirmed' WHERE id = 'o1'`).run();
    const req = new NextRequest('http://localhost:3000/api/admin/orders/o1/shipments', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'logistics', carrier: '顺丰', trackingNumber: 'SF1234567890',
        items: [{ orderItemId: 'o1_item_0', quantity: 2 }],
      }),
    });
    const res = await shipmentPOST(req, {
      params: Promise.resolve({ id: 'o1' }),
    });
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.orderStatus).toBe('shipped');
    expect(getTestDb().prepare('SELECT shippedQty FROM OrderItem WHERE id = ?').get('o1_item_0')).toEqual({ shippedQty: 2 });
  });

  it('rejects shipment quantities above the remaining quantity', async () => {
    getTestDb().prepare(`UPDATE "Order" SET status = 'confirmed' WHERE id = 'o1'`).run();
    const req = new NextRequest('http://localhost:3000/api/admin/orders/o1/shipments', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'logistics', carrier: '顺丰', trackingNumber: 'SF1', items: [{ orderItemId: 'o1_item_0', quantity: 3 }] }),
    });
    const res = await shipmentPOST(req, { params: Promise.resolve({ id: 'o1' }) });
    expect(res.status).toBe(400);
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM Shipment').get()).toEqual({ count: 0 });
  });

  it('rejects a negative final total without saving the adjustment', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/orders/o1/adjustments', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'discount', label: '测试折扣', amount: -201 }),
    });
    const res = await adjustmentPOST(req, { params: Promise.resolve({ id: 'o1' }) });
    expect(res.status).toBe(400);
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM OrderAdjustment').get()).toEqual({ count: 0 });
  });

  it('returns 404 for non-existent order', async () => {
    const res = await orderPATCH(makePatch('nonexistent', { status: 'shipped' }) as NextRequest, {
      params: Promise.resolve({ id: 'nonexistent' }),
    });
    expect(res.status).toBe(404);
  });

  it('handles empty PATCH (no fields) gracefully', async () => {
    const res = await orderPATCH(makePatch('o1', {}) as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });
    expect(res.status).toBe(200);
  });
});

describe('PATCH /api/admin/orders/archive', () => {
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedOrder(db, { id: 'o1', email: 'u1@test.com' });
    seedOrder(db, { id: 'o2', email: 'u2@test.com' });
    vi.mocked(isAdminMfaScenarioEnabled).mockReset();
    vi.mocked(isAdminMfaScenarioEnabled).mockResolvedValue(false);
    sessionMocks.requireAdminStepUp.mockReset();
  });

  function makeReq(body: object): NextRequest {
    return new NextRequest('http://localhost:3000/api/admin/orders/archive', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('archives multiple orders (sets archivedAt) when completed or inactive without open receivable', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE "Order" SET status = 'completed' WHERE id = 'o1'`).run();
    db.prepare(`UPDATE "Order" SET status = 'cancelled' WHERE id = 'o2'`).run();

    const res = await archivePATCH(makeReq({ orderIds: ['o1', 'o2'], action: 'archive' }) as NextRequest);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.count).toBe(2);

    const orders = db.prepare('SELECT id, archivedAt FROM "Order" ORDER BY id').all() as Array<{ id: string; archivedAt: string | null }>;
    expect(orders[0].archivedAt).not.toBeNull();
    expect(orders[1].archivedAt).not.toBeNull();
    expect(db.prepare("SELECT targetId, action FROM AuditLog WHERE action = 'order.archived' ORDER BY targetId").all()).toEqual([
      { targetId: 'o1', action: 'order.archived' },
      { targetId: 'o2', action: 'order.archived' },
    ]);
  });

  it('unarchives orders (sets archivedAt to NULL) and writes audit log', async () => {
    const db = getTestDb();
    db.prepare('UPDATE "Order" SET archivedAt = datetime(\'now\') WHERE id IN (?, ?)').run('o1', 'o2');

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'unarchive' }) as NextRequest);
    expect(res.status).toBe(200);

    const o1 = db.prepare('SELECT archivedAt FROM "Order" WHERE id = ?').get('o1') as { archivedAt: string | null };
    expect(o1.archivedAt).toBeNull();
    expect(db.prepare("SELECT targetId, action FROM AuditLog WHERE action = 'order.unarchived'").all()).toEqual([
      { targetId: 'o1', action: 'order.unarchived' },
    ]);
  });

  it('blocks archiving non-finished orders or orders with open/overdue receivables', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE "Order" SET status = 'completed' WHERE id = 'o2'`).run();

    // o1 is still pending
    const pendingRes = await archivePATCH(makeReq({ orderIds: ['o2', 'o1'], action: 'archive' }) as NextRequest);
    expect(pendingRes.status).toBe(409);
    await expect(pendingRes.json()).resolves.toEqual({ error: 'ORDER_ARCHIVE_BLOCKED', orderId: 'o1' });
    expect(db.prepare('SELECT archivedAt FROM "Order" WHERE id = ?').get('o2')).toEqual({ archivedAt: null });

    for (const status of ['confirmed', 'partially_shipped', 'shipped']) {
      db.prepare(`UPDATE "Order" SET status = ? WHERE id = 'o1'`).run(status);
      const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'archive' }) as NextRequest);
      expect(res.status).toBe(409);
      await expect(res.json()).resolves.toEqual({ error: 'ORDER_ARCHIVE_BLOCKED', orderId: 'o1' });
    }

    seedUser(db, { id: 'buyer_arc', email: 'buyer-arc@test.com' });
    db.prepare(`UPDATE "Order" SET status = 'completed', customerId = 'buyer_arc', paymentMethod = 'bank_transfer' WHERE id = 'o1'`).run();
    db.prepare(`
      INSERT INTO AccountReceivable (
        id, orderId, userId, amount, status, confirmedAt, paymentTermDaysSnapshot, createdAt, updatedAt
      ) VALUES ('ar_arc', 'o1', 'buyer_arc', 200, 'open', datetime('now'), 30, datetime('now'), datetime('now'))
    `).run();

    const receivableRes = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'archive' }) as NextRequest);
    expect(receivableRes.status).toBe(409);
    await expect(receivableRes.json()).resolves.toEqual({ error: 'ORDER_ARCHIVE_BLOCKED', orderId: 'o1' });
  });

  it('requires finance.write permission when withdrawing a postpaid order with an open receivable', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'buyer_fin', email: 'buyer-fin@test.com' });
    db.prepare(`
      UPDATE "Order"
      SET email = 'buyer-fin@test.com', customerId = 'buyer_fin', status = 'confirmed', paymentMethod = 'bank_transfer', total = 200
      WHERE id = 'o1'
    `).run();
    db.prepare(`
      INSERT INTO CreditAccount (id, userId, baseLimit, usedAmount, status, paymentTermDays, createdAt, updatedAt)
      VALUES ('ca_fin', 'buyer_fin', 20000, 200, 'active', 30, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO AccountReceivable (
        id, orderId, userId, amount, status, confirmedAt, paymentTermDaysSnapshot, createdAt, updatedAt
      ) VALUES ('ar_fin', 'o1', 'buyer_fin', 200, 'open', datetime('now'), 30, datetime('now'), datetime('now'))
    `).run();
    db.prepare("UPDATE AdminRole SET key = 'test_order_no_finance' WHERE key = 'super_admin'").run();
    db.prepare("DELETE FROM AdminRolePermission WHERE permissionId = 'perm_finance_write'").run();

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ requiredPermission: 'finance.write' });
    expect(db.prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toEqual({
      status: 'confirmed',
      archivedAt: null,
    });
    expect(db.prepare('SELECT status FROM AccountReceivable WHERE id = ?').get('ar_fin')).toEqual({ status: 'open' });
  });

  it('cancels and archives an order instead of deleting it', async () => {
    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.count).toBe(1);

    const db = getTestDb();
    const orders = db.prepare('SELECT id, status, archivedAt FROM "Order" ORDER BY id').all() as Array<{ id: string; status: string; archivedAt: string | null }>;
    expect(orders).toEqual([
      expect.objectContaining({ id: 'o1', status: 'cancelled', archivedAt: expect.any(String) }),
      expect.objectContaining({ id: 'o2', status: 'pending', archivedAt: null }),
    ]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM OrderItem').get()).toEqual({ count: 2 });
    expect(db.prepare('SELECT toStatus, reason FROM OrderStatusHistory WHERE orderId = ?').get('o1')).toEqual({
      toStatus: 'cancelled',
      reason: 'admin_withdraw',
    });
  });

  it('releases reserved stock, credit, and deducted points before archiving', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'buyer_1', email: 'buyer@test.com', points: 80 });
    db.prepare(`
      UPDATE "Order"
      SET email = 'buyer@test.com', customerId = 'buyer_1', status = 'confirmed', paymentMethod = 'bank_transfer',
          subtotal = 200, total = 180, pointsPersonal = 20, pointsDiscount = 20, pointsApplied = 1
      WHERE id = 'o1'
    `).run();
    db.prepare(`UPDATE Product SET stockQuantity = 10, inStock = 1 WHERE id = 'p1'`).run();
    db.prepare(`
      INSERT INTO InventoryAccount (
        stockMode, id, productId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt
      ) VALUES ('own_only', 'ia1', 'p1', 10, 8, 2, 0, 0, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO InventoryReservation (
        id, inventoryAccountId, orderId, orderItemId, quantity, fulfilledQuantity, status, createdAt, updatedAt
      ) VALUES ('ir1', 'ia1', 'o1', 'o1_item_0', 2, 0, 'active', datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO CreditAccount (id, userId, baseLimit, usedAmount, status, paymentTermDays, createdAt, updatedAt)
      VALUES ('ca1', 'buyer_1', 20000, 180, 'active', 30, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO AccountReceivable (
        id, orderId, userId, amount, status, confirmedAt, paymentTermDaysSnapshot, createdAt, updatedAt
      ) VALUES ('ar1', 'o1', 'buyer_1', 180, 'open', datetime('now'), 30, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO CreditTransaction (id, userId, orderId, type, amount, balanceAfter, actorId, createdAt)
      VALUES ('ct1', 'buyer_1', 'o1', 'reserve', 180, 180, 'admin_test_id', datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO PaymentAttempt (id, orderId, provider, outTradeNo, amount, status, createdAt, updatedAt)
      VALUES ('pa1', 'o1', 'bank_transfer', 'out-o1', 180, 'created', datetime('now'), datetime('now'))
    `).run();

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(200);

    expect(db.prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toMatchObject({
      status: 'cancelled',
    });
    expect(db.prepare('SELECT reservedQuantity, availableQuantity FROM InventoryAccount WHERE id = ?').get('ia1')).toEqual({
      reservedQuantity: 0,
      availableQuantity: 10,
    });
    expect(db.prepare('SELECT status FROM InventoryReservation WHERE id = ?').get('ir1')).toEqual({ status: 'released' });
    expect(db.prepare('SELECT stockQuantity FROM Product WHERE id = ?').get('p1')).toEqual({ stockQuantity: 10 });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE id = ?').get('ca1')).toEqual({ usedAmount: 0 });
    expect(db.prepare('SELECT status FROM AccountReceivable WHERE id = ?').get('ar1')).toEqual({ status: 'cancelled' });
    expect(db.prepare('SELECT points FROM User WHERE id = ?').get('buyer_1')).toEqual({ points: 100 });
    expect(db.prepare('SELECT pointsRefundedPersonal FROM "Order" WHERE id = ?').get('o1')).toEqual({ pointsRefundedPersonal: 20 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM PaymentAttempt').get()).toEqual({ count: 1 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM "Order"').get()).toEqual({ count: 2 });
    expect(db.prepare("SELECT action FROM AuditLog WHERE targetId = 'o1'").get()).toEqual({ action: 'order.withdrawn' });
  });

  it('releases a leftover reservation when archiving an already cancelled order', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE "Order" SET status = 'cancelled' WHERE id = 'o1'`).run();
    db.prepare(`UPDATE Product SET stockQuantity = 8 WHERE id = 'p1'`).run();
    db.prepare(`
      INSERT INTO InventoryAccount (
        stockMode, id, productId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt
      ) VALUES ('own_only', 'ia1', 'p1', 10, 8, 2, 0, 0, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO InventoryReservation (
        id, inventoryAccountId, orderId, orderItemId, quantity, fulfilledQuantity, status, createdAt, updatedAt
      ) VALUES ('ir1', 'ia1', 'o1', 'o1_item_0', 2, 0, 'active', datetime('now'), datetime('now'))
    `).run();

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(200);
    expect(db.prepare('SELECT status, archivedAt IS NOT NULL AS archived FROM "Order" WHERE id = ?').get('o1')).toEqual({
      status: 'cancelled',
      archived: 1,
    });
    expect(db.prepare('SELECT reservedQuantity, availableQuantity FROM InventoryAccount WHERE id = ?').get('ia1')).toEqual({
      reservedQuantity: 0,
      availableQuantity: 10,
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM OrderStatusHistory WHERE orderId = ?').get('o1')).toEqual({ count: 0 });
  });

  it('rejects shipped or paid orders and leaves the batch unchanged', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE "Order" SET status = 'confirmed' WHERE id = 'o1'`).run();
    db.prepare(`UPDATE "Order" SET status = 'shipped' WHERE id = 'o2'`).run();
    db.prepare(`
      INSERT INTO InventoryAccount (
        stockMode, id, productId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt
      ) VALUES ('own_only', 'ia1', 'p1', 10, 8, 2, 0, 0, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO InventoryReservation (
        id, inventoryAccountId, orderId, orderItemId, quantity, fulfilledQuantity, status, createdAt, updatedAt
      ) VALUES ('ir1', 'ia1', 'o1', 'o1_item_0', 2, 0, 'active', datetime('now'), datetime('now'))
    `).run();

    const blocked = await archivePATCH(makeReq({ orderIds: ['o1', 'o2'], action: 'delete' }) as NextRequest);
    expect(blocked.status).toBe(409);
    await expect(blocked.json()).resolves.toEqual({ error: 'ORDER_DELETE_BLOCKED', orderId: 'o2' });
    expect(db.prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toEqual({ status: 'confirmed', archivedAt: null });
    expect(db.prepare('SELECT reservedQuantity FROM InventoryAccount WHERE id = ?').get('ia1')).toEqual({ reservedQuantity: 2 });
    expect(db.prepare('SELECT status FROM InventoryReservation WHERE id = ?').get('ir1')).toEqual({ status: 'active' });

    db.prepare(`UPDATE "Order" SET status = 'confirmed', paymentMethod = 'alipay', paidAt = datetime('now') WHERE id = 'o2'`).run();
    const paid = await archivePATCH(makeReq({ orderIds: ['o2'], action: 'delete' }) as NextRequest);
    expect(paid.status).toBe(409);
    await expect(paid.json()).resolves.toEqual({ error: 'PAID_ORDER_REFUND_REQUIRED', orderId: 'o2' });
    expect(db.prepare('SELECT status FROM "Order" WHERE id = ?').get('o2')).toEqual({ status: 'confirmed' });
  });

  it('rejects a paid receivable and keeps the order open', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'buyer_1', email: 'buyer@test.com' });
    db.prepare(`
      UPDATE "Order"
      SET email = 'buyer@test.com', customerId = 'buyer_1', status = 'confirmed', paymentMethod = 'bank_transfer', total = 180
      WHERE id = 'o1'
    `).run();
    db.prepare(`
      INSERT INTO CreditAccount (id, userId, baseLimit, usedAmount, status, paymentTermDays, createdAt, updatedAt)
      VALUES ('ca1', 'buyer_1', 20000, 0, 'active', 30, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO AccountReceivable (
        id, orderId, userId, amount, status, confirmedAt, paymentTermDaysSnapshot, paidAt, createdAt, updatedAt
      ) VALUES ('ar1', 'o1', 'buyer_1', 180, 'paid', datetime('now'), 30, datetime('now'), datetime('now'), datetime('now'))
    `).run();

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: 'PAID_ORDER_REFUND_REQUIRED', orderId: 'o1' });
    expect(db.prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toEqual({
      status: 'confirmed',
      archivedAt: null,
    });
    expect(db.prepare('SELECT status FROM AccountReceivable WHERE id = ?').get('ar1')).toEqual({ status: 'paid' });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE id = ?').get('ca1')).toEqual({ usedAmount: 0 });
  });

  it('does not archive an order when deducted points cannot be refunded', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE "Order" SET pointsApplied = 1, pointsPersonal = 10, customerId = NULL WHERE id = 'o1'`).run();

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: 'POINTS_REFUND_FAILED', orderId: 'o1' });
    expect(db.prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toEqual({ status: 'pending', archivedAt: null });
  });

  it('returns 404 and changes nothing when an order id is missing', async () => {
    const res = await archivePATCH(makeReq({ orderIds: ['o1', 'missing'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: 'ORDER_NOT_FOUND' });
    expect(getTestDb().prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toEqual({
      status: 'pending',
      archivedAt: null,
    });
  });

  it('requires finance step-up before withdrawing orders when that scenario is enabled', async () => {
    vi.mocked(isAdminMfaScenarioEnabled).mockImplementation(async (id) => id === 'finance.write');
    sessionMocks.requireAdminStepUp.mockResolvedValue(
      NextResponse.json({ error: 'Admin MFA required' }, { status: 403 }),
    );

    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'delete' }) as NextRequest);
    expect(res.status).toBe(403);
    expect(sessionMocks.requireAdminStepUp).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin_test_id' }));
    expect(getTestDb().prepare('SELECT status, archivedAt FROM "Order" WHERE id = ?').get('o1')).toEqual({
      status: 'pending',
      archivedAt: null,
    });
  });

  it('returns 400 for empty orderIds', async () => {
    const res = await archivePATCH(makeReq({ orderIds: [], action: 'archive' }) as NextRequest);
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid action', async () => {
    const res = await archivePATCH(makeReq({ orderIds: ['o1'], action: 'purge' }) as NextRequest);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/admin/orders/archived', () => {
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedOrder(db, { id: 'o1', email: 'u1@test.com' });
    seedOrder(db, { id: 'o2', email: 'u2@test.com', archivedAt: new Date().toISOString() });
    seedOrder(db, { id: 'o3', email: 'u3@test.com', archivedAt: new Date(Date.now() - 86400000).toISOString() });
  });

  it('returns only archived orders, newest first', async () => {
    const res = await archivedGET(new NextRequest('http://localhost:3000/api/admin/orders/archived') as NextRequest);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.orders).toHaveLength(2);
    // o2 archived now, o3 archived 1 day ago → o2 first
    expect(json.orders[0].id).toBe('o2');
  });
});

describe('finance.write MFA scenario gating', () => {
  function makePatch(id: string, body: object): NextRequest {
    return new NextRequest(`http://localhost:3000/api/admin/orders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedOrder(db, { id: 'o1', email: 'u1@test.com' });
    vi.mocked(requiresAdminMfaForPermission).mockResolvedValue(false);
    vi.mocked(isAdminMfaScenarioEnabled).mockResolvedValue(false);
    sessionMocks.requireAdminStepUp.mockReset();
    sessionMocks.requireAdminStepUp.mockImplementation(async (user) => user);
  });

  it('does not apply finance step-up when cancelling an order that has not used credit', async () => {
    vi.mocked(requiresAdminMfaForPermission).mockImplementation(async (permission) => permission === 'finance.write');

    const res = await orderPATCH(makePatch('o1', { status: 'cancelled' }) as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });

    expect(sessionMocks.requireAdminStepUp).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it('blocks cancellation of a postpaid order with occupied credit when the finance step-up is rejected', async () => {
    vi.mocked(requiresAdminMfaForPermission).mockImplementation(async (permission) => permission === 'finance.write');
    const previousMfa = process.env.MFA_ADMIN_REQUIRED;
    process.env.MFA_ADMIN_REQUIRED = 'true';
    const db = getTestDb();
    seedUser(db, { id: 'credit-buyer', email: 'credit-buyer@example.test' });
    db.prepare(`UPDATE "Order" SET status = 'confirmed', paymentMethod = 'bank_transfer', customerId='credit-buyer' WHERE id = 'o1'`).run();
    db.prepare(`INSERT INTO CreditAccount (id,userId,baseLimit,usedAmount,status,paymentTermDays,createdAt,updatedAt)
      VALUES ('credit-hold','credit-buyer',200,40,'active',30,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run();
    db.prepare(`INSERT INTO AccountReceivable (id,orderId,userId,amount,status,confirmedAt,paymentTermDaysSnapshot,createdAt,updatedAt)
      VALUES ('credit-receivable','o1','credit-buyer',40,'open',CURRENT_TIMESTAMP,30,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run();

    try {
      const res = await orderPATCH(makePatch('o1', { status: 'cancelled' }) as NextRequest, {
        params: Promise.resolve({ id: 'o1' }),
      });

      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({ error: 'Admin MFA required' });
      expect(db.prepare('SELECT status FROM "Order" WHERE id = ?').get('o1')).toEqual({ status: 'confirmed' });
      expect(db.prepare('SELECT status,paidAt FROM AccountReceivable WHERE id = ?').get('credit-receivable')).toEqual({ status: 'open', paidAt: null });
      expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE id = ?').get('credit-hold')).toEqual({ usedAmount: 40 });
    } finally {
      if (previousMfa === undefined) delete process.env.MFA_ADMIN_REQUIRED;
      else process.env.MFA_ADMIN_REQUIRED = previousMfa;
    }
  });

  it('skips finance step-up when finance.write is disabled', async () => {
    const res = await orderPATCH(makePatch('o1', { status: 'cancelled' }) as NextRequest, {
      params: Promise.resolve({ id: 'o1' }),
    });

    expect(sessionMocks.requireAdminStepUp).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it('denies merchant acceptance without orders.write and leaves no acceptance history', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE "Order" SET paymentMethod = 'alipay', paidAt = datetime('now') WHERE id = 'o1'`).run();
    db.prepare("UPDATE AdminRole SET key = 'test_order_reader' WHERE key = 'super_admin'").run();
    db.prepare("DELETE FROM AdminRolePermission WHERE permissionId = 'perm_orders_write'").run();

    const res = await orderPATCH(makePatch('o1', { status: 'confirmed' }), {
      params: Promise.resolve({ id: 'o1' }),
    });

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ requiredPermission: 'orders.write' });
    expect(db.prepare('SELECT status FROM "Order" WHERE id = ?').get('o1')).toEqual({ status: 'pending' });
    expect(db.prepare('SELECT id FROM OrderStatusHistory WHERE orderId = ?').all('o1')).toEqual([]);
  });

  it('does not apply finance step-up to a confirming transition even when enabled', async () => {
    vi.mocked(requiresAdminMfaForPermission).mockImplementation(async (permission) => permission === 'finance.write');
    getTestDb().prepare(`UPDATE "Order" SET paymentMethod = 'alipay', paidAt = datetime('now') WHERE id = 'o1'`).run();

    const params = { params: Promise.resolve({ id: 'o1' }) };
    const detail = await orderGET(new NextRequest('http://localhost:3000/api/admin/orders/o1'), params);
    const approval = (await detail.json()).order.approvalPreview;
    const res = await orderPATCH(makePatch('o1', { status: 'confirmed', approvalVersion: approval.version }), params);

    expect(sessionMocks.requireAdminStepUp).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    const history = getTestDb().prepare('SELECT actorId, metadata FROM OrderStatusHistory WHERE orderId = ? AND toStatus = ?')
      .get('o1', 'confirmed') as { actorId: string; metadata: string };
    expect(history.actorId).toBe('admin_test_id');
    expect(JSON.parse(history.metadata)).toMatchObject({ action: 'accept_order', actorType: 'libereal_admin', orderVersion: approval.version });
  });

  it('requires admin step-up for points refund with finance.write enabled', async () => {
    vi.mocked(requiresAdminMfaForPermission).mockImplementation(async (permission) => permission === 'finance.write');
    const previousMfa = process.env.MFA_ADMIN_REQUIRED;
    process.env.MFA_ADMIN_REQUIRED = 'true';

    try {
      const req = new NextRequest('http://localhost:3000/api/admin/orders/o1/points-refund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refundYuan: 100 }),
      });
      const res = await pointsRefundPOST(req, { params: Promise.resolve({ id: 'o1' }) });

      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({ error: 'Admin MFA required' });
    } finally {
      if (previousMfa === undefined) delete process.env.MFA_ADMIN_REQUIRED;
      else process.env.MFA_ADMIN_REQUIRED = previousMfa;
    }
  });

  it('skips finance step-up for points refund when disabled and keeps order validation', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/orders/o1/points-refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refundYuan: 100 }),
    });
    const res = await pointsRefundPOST(req, { params: Promise.resolve({ id: 'o1' }) });

    expect(sessionMocks.requireAdminStepUp).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
  });
});
