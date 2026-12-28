import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';
import { prisma } from '@/lib/prisma';
import { refundOrderPointsProportionally } from '@/lib/points-checkout-service';

const authMock = vi.hoisted(() => vi.fn());
const beforeConfirmTransaction = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth', () => ({
  auth: (...args: unknown[]) => authMock(...args),
}));

vi.mock('@/data/inquiry-order-number', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/inquiry-order-number')>();
  const withAllocatedInquiryOrderNumber: typeof actual.withAllocatedInquiryOrderNumber = (db, id, run, token) => {
    beforeConfirmTransaction();
    return actual.withAllocatedInquiryOrderNumber(db, id, run, token);
  };
  return { ...actual, withAllocatedInquiryOrderNumber };
});

import { POST as quotePOST } from '@/app/api/inquiries/[id]/quote/route';
import { POST as confirmQuotePOST } from '@/app/api/orders/[id]/confirm-items/route';

function asUser(user: { id: string; email: string; role: 'admin' | 'customer' }) {
  authMock.mockResolvedValue({
    user: {
      id: user.id,
      email: user.email,
      name: user.role === 'admin' ? 'Admin' : '询价人',
      role: user.role,
      sessionId: `session-${user.id}`,
    },
  });
}

function seedInquiry(db: ReturnType<typeof getTestDb>) {
  db.prepare(`
    INSERT INTO Inquiry (id, name, email, phone, institution, status, createdAt, operationLogs)
    VALUES ('i1', '询价人', 'q@test.com', '13800000000', '清华大学', 'pending_quote', datetime('now'), '[]')
  `).run();
  db.prepare(`
    INSERT INTO InquiryItem (id, inquiryId, position, productId, name, unitPrice, quantity, lineTotal, createdAt, updatedAt)
    VALUES ('i1_item_0', 'i1', 0, 'p1', 'A', 100, 1, 100, datetime('now'), datetime('now'))
  `).run();
  db.prepare('UPDATE Inquiry SET userId = ? WHERE id = ?').run('buyer_points', 'i1');
}

function seedHistoricalCatalog(db: ReturnType<typeof getTestDb>, stockQuantity: number) {
  db.prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, updatedAt)
    VALUES ('p1', 'CAT1', '合成商品', '示例', 150, ?, datetime('now'))
  `).run(stockQuantity);
}

function rewriteQuoteAsHistoricalCatalogLine(quoteId: string, metadata: Record<string, unknown>) {
  getTestDb().prepare('UPDATE QuoteItem SET productId = NULL, catalogNumber = ?, metadata = ? WHERE quoteId = ?')
    .run('CAT1', JSON.stringify(metadata), quoteId);
}

describe('POST /api/orders/[id]/confirm-items customer points', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    beforeConfirmTransaction.mockReset();
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedUser(db, { id: 'buyer_points', email: 'q@test.com', name: '询价人', points: 40, role: 'customer' });
    seedInquiry(db);
    asUser({ id: 'admin_test_id', email: 'admin@test.com', role: 'admin' });
  });

  async function quotedId() {
    const response = await quotePOST(new NextRequest('http://localhost:3000/api/inquiries/i1/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ productId: 'p1', name: 'A', price: 150, quantity: 2 }] }),
    }), { params: Promise.resolve({ id: 'i1' }) });
    expect(response.status).toBe(200);
    return (getTestDb().prepare('SELECT id FROM Quote WHERE inquiryId = ?').get('i1') as { id: string }).id;
  }

  it('still lets the customer deduct their own points when accepting a quote', async () => {
    const quoteId = await quotedId();
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost:3000/api/orders/i1/confirm-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemIndices: [0],
        quantities: { 0: 2 },
        quoteId,
        quoteVersion: 1,
        acceptanceAttemptId: 'customer-accept-points',
        acceptedLegalIds: ['site-sales-terms', 'customer-purchase'],
        paymentMethod: 'alipay',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        personalPoints: 40,
      }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(200);
    const db = getTestDb();
    const order = db.prepare('SELECT id, total, pointsPersonal, pointsDiscount, pointsApplied, customerId, status FROM "Order"').get() as {
      id: string;
      total: number;
      pointsPersonal: number;
      pointsDiscount: number;
      pointsApplied: number;
      customerId: string;
      status: string;
    };
    expect(order).toMatchObject({
      total: 260,
      pointsPersonal: 40,
      pointsDiscount: 40,
      pointsApplied: 1,
      customerId: 'buyer_points',
      status: 'unpaid',
    });
    expect(db.prepare('SELECT points FROM User WHERE id = ?').get('buyer_points')).toEqual({ points: 0 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM PointsLog WHERE userId = ? AND type = ?').get('buyer_points', 'order_redeem')).toEqual({ count: 1 });

    expect(await prisma.orderItem.findFirst({ where: { orderId: order.id } })).toMatchObject({
      productId: 'p1', inventoryExempt: true,
    });
    const refunded = await prisma.$transaction((tx) => refundOrderPointsProportionally(tx, {
      orderId: order.id,
      refundYuan: 300,
      originalPaidYuan: 300,
      actorUserId: 'buyer_points',
      reason: '订单取消退回积分',
    }));
    expect(refunded).toEqual({ ok: true, personal: 40, group: 0 });
    expect(db.prepare('SELECT points FROM User WHERE id = ?').get('buyer_points')).toEqual({ points: 40 });
  });

  it('rejects a frozen customer even when the session still looks active', async () => {
    const quoteId = await quotedId();
    const db = getTestDb();
    db.prepare("UPDATE User SET isFrozen = 1 WHERE id = 'buyer_points'").run();
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost:3000/api/orders/i1/confirm-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIndices: [0], quoteId, quoteVersion: 1, acceptanceAttemptId: 'frozen-customer-accept' }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: 'ACCOUNT_FROZEN' });
    expect(db.prepare('SELECT COUNT(*) AS count FROM "Order"').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT status FROM Quote WHERE id = ?').get(quoteId)).toEqual({ status: 'sent' });
  });

  it('rejects a deactivated customer before accepting a quote', async () => {
    const quoteId = await quotedId();
    const db = getTestDb();
    beforeConfirmTransaction.mockImplementationOnce(() => db.prepare(
      "UPDATE User SET deactivatedAt = datetime('now') WHERE id = 'buyer_points'",
    ).run());
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost:3000/api/orders/i1/confirm-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIndices: [0], quoteId, quoteVersion: 1, acceptanceAttemptId: 'deactivated-customer-accept' }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: 'ACCOUNT_DEACTIVATED' });
    expect(db.prepare('SELECT COUNT(*) AS count FROM "Order"').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT status FROM Quote WHERE id = ?').get(quoteId)).toEqual({ status: 'sent' });
  });

  it('rejects an email-only quote acceptance when multiple active accounts share the normalized email', async () => {
    const quoteId = await quotedId();
    const db = getTestDb();
    seedUser(db, { id: 'buyer_duplicate', email: 'Buyer@example.test', name: 'Duplicate Buyer' });
    db.prepare("UPDATE User SET email = 'buyer@example.test' WHERE id = 'buyer_points'").run();
    db.prepare("UPDATE Inquiry SET userId = NULL, email = 'BUYER@EXAMPLE.TEST' WHERE id = 'i1'").run();
    asUser({ id: 'admin_test_id', email: 'admin@test.com', role: 'admin' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost:3000/api/orders/i1/confirm-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemIndices: [0],
        quantities: { 0: 2 },
        quoteId,
        quoteVersion: 1,
        acceptanceAttemptId: 'ambiguous-email-acceptance',
        paymentMethod: 'bank_transfer',
      }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      code: 'AMBIGUOUS_CUSTOMER_ACCOUNT',
      error: '存在多个同邮箱客户账号，请指定明确客户后重试。',
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM "Order"').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT status FROM Quote WHERE id = ?').get(quoteId)).toEqual({ status: 'sent' });
    expect(db.prepare('SELECT orderedQty FROM QuoteItem WHERE quoteId = ?').get(quoteId)).toEqual({ orderedQty: 0 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM QuoteConfirmation').get()).toEqual({ count: 0 });
  });

  it('backfills a historical catalog identity and reserves its actual stock', async () => {
    const db = getTestDb();
    seedHistoricalCatalog(db, 1);
    const quoteId = await quotedId();
    rewriteQuoteAsHistoricalCatalogLine(quoteId, { brand: '示例' });
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost/api/orders/i1/confirm-items', {
      method: 'POST', body: JSON.stringify({
        itemIndices: [0], quantities: { 0: 1 }, quoteId, quoteVersion: 1,
        acceptanceAttemptId: 'historical-catalog-success',
        acceptedLegalIds: ['site-sales-terms', 'customer-purchase'], paymentMethod: 'alipay',
        invoiceTitle: '合成测试大学', invoiceTaxId: '91110000000000001X',
      }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(200);
    const order = await prisma.order.findFirst({ include: { orderItems: true } });
    expect(order?.orderItems[0]).toMatchObject({
      productId: 'p1', catalogNumber: 'CAT1', inventoryExempt: false,
    });
    expect(await prisma.inventoryReservation.count()).toBe(1);
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({ quantity: 1, status: 'active' });
    expect(await prisma.inventoryAccount.findFirst({ where: { productId: 'p1', variantId: null } }))
      .toMatchObject({ reservedQuantity: 1, availableQuantity: 0 });
  });

  it('does not let an out-of-stock historical catalog line bypass acceptance checks', async () => {
    const db = getTestDb();
    seedHistoricalCatalog(db, 0);
    const quoteId = await quotedId();
    rewriteQuoteAsHistoricalCatalogLine(quoteId, { brand: '示例' });
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost/api/orders/i1/confirm-items', {
      method: 'POST', body: JSON.stringify({
        itemIndices: [0], quantities: { 0: 1 }, quoteId, quoteVersion: 1,
        acceptanceAttemptId: 'historical-catalog-empty',
        acceptedLegalIds: ['site-sales-terms', 'customer-purchase'], paymentMethod: 'alipay',
        invoiceTitle: '合成测试大学', invoiceTaxId: '91110000000000001X',
      }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.inventoryReservation.count()).toBe(0);
    expect(db.prepare('SELECT orderedQty FROM QuoteItem WHERE quoteId = ?').get(quoteId)).toEqual({ orderedQty: 0 });
  });

  it('keeps a genuinely unlinked historical line exempt when its brand does not match', async () => {
    const db = getTestDb();
    seedHistoricalCatalog(db, 0);
    const quoteId = await quotedId();
    rewriteQuoteAsHistoricalCatalogLine(quoteId, { brand: '其他品牌' });
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });

    const response = await confirmQuotePOST(new NextRequest('http://localhost/api/orders/i1/confirm-items', {
      method: 'POST', body: JSON.stringify({
        itemIndices: [0], quantities: { 0: 1 }, quoteId, quoteVersion: 1,
        acceptanceAttemptId: 'historical-manual-line',
        acceptedLegalIds: ['site-sales-terms', 'customer-purchase'], paymentMethod: 'alipay',
        invoiceTitle: '合成测试大学', invoiceTaxId: '91110000000000001X',
      }),
    }), { params: Promise.resolve({ id: 'i1' }) });

    expect(response.status).toBe(200);
    const order = await prisma.order.findFirst({ include: { orderItems: true } });
    expect(order?.orderItems[0]).toMatchObject({ productId: null, inventoryExempt: true });
    expect(await prisma.inventoryReservation.count()).toBe(0);
  });

  it.each(['unlisted', 'deleted', 'hazardous', 'inactive-package', 'legacy-catalog'])('rejects a quote when its catalog line becomes %s before the write transaction', async (state) => {
    const db = getTestDb();
    db.prepare("INSERT INTO Product (id, catalogNumber, name, brand, price, updatedAt) VALUES ('p1', 'CAT1', '合成商品', '示例', 150, datetime('now'))").run();
    const quoteId = await quotedId();
    if (state === 'inactive-package') {
      db.prepare("INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES ('stale-pack', 'p1', 'CAT1-PACK', '盒', 150)").run();
      db.prepare('UPDATE QuoteItem SET metadata = ? WHERE quoteId = ?').run(JSON.stringify({ variantId: 'stale-pack' }), quoteId);
      beforeConfirmTransaction.mockImplementationOnce(() => db.prepare('UPDATE ProductVariant SET isActive = 0 WHERE id = ?').run('stale-pack'));
    } else {
      if (state === 'legacy-catalog') db.prepare("UPDATE QuoteItem SET productId = NULL, catalogNumber = 'CAT1' WHERE quoteId = ?").run(quoteId);
      beforeConfirmTransaction.mockImplementationOnce(() => db.prepare('UPDATE Product SET isListed = ?, deletedAt = ?, hazardous = ? WHERE id = ?')
        .run(state === 'unlisted' || state === 'legacy-catalog' ? 0 : 1, state === 'deleted' ? new Date().toISOString() : null, state === 'hazardous' ? 1 : 0, 'p1'));
    }
    asUser({ id: 'buyer_points', email: 'q@test.com', role: 'customer' });
    const response = await confirmQuotePOST(new NextRequest('http://localhost/api/orders/i1/confirm-items', {
      method: 'POST', body: JSON.stringify({
        itemIndices: [0], quantities: { 0: 1 }, quoteId, quoteVersion: 1, acceptanceAttemptId: 'check-catalog-state',
        acceptedLegalIds: ['site-sales-terms', 'customer-purchase'], paymentMethod: 'alipay',
        invoiceTitle: '合成测试大学', invoiceTaxId: '91110000000000001X',
      }),
    }), { params: Promise.resolve({ id: 'i1' }) });
    expect(response.status).toBe(400);
    expect(beforeConfirmTransaction).toHaveBeenCalledOnce();
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('无法确认报价') });
    expect(db.prepare('SELECT COUNT(*) AS count FROM "Order"').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT orderedQty FROM QuoteItem WHERE quoteId = ?').get(quoteId)).toEqual({ orderedQty: 0 });
    expect(db.prepare('SELECT status FROM Quote WHERE id = ?').get(quoteId)).toEqual({ status: 'sent' });
  });
});
