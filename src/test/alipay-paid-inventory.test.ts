import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { adjustInventoryBatch, receiveInventoryBatch, releaseOrderInventory, reserveOrderInventory, shipOrderInventory } from '@/lib/inventory';
import { closeStalePendingOrders, reconcileStockHeldAlipayPayments } from '@/lib/order-auto-close';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

vi.mock('@/lib/alipay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/alipay')>();
  return {
    ...actual,
    getAlipaySdk: () => ({
      config: { appId: '9021000000000000', sellerId: '2088000000000000' },
      sdk: { checkNotifySign: () => true },
    }),
  };
});

import { POST } from '@/app/api/payments/alipay/notify/route';

function notify(outTradeNo: string, amount = '100.00', tradeStatus = 'TRADE_SUCCESS', paidAt?: Date) {
  const body = new URLSearchParams({
    app_id: '9021000000000000',
    seller_id: '2088000000000000',
    out_trade_no: outTradeNo,
    total_amount: amount,
    trade_status: tradeStatus,
    trade_no: `trade-${outTradeNo}`,
    sign_type: 'RSA2',
    sign: 'signed-value',
  });
  if (paidAt) body.set('gmt_payment', new Date(paidAt.getTime() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' '));
  return new Request('https://libereal.cn/api/payments/alipay/notify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

function seedOrder(id: string, outTradeNo: string, quantity: number, stockQuantity: number) {
  const db = getTestDb();
  db.prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, applications, reactivity, createdAt, updatedAt)
    VALUES ('p1', 'CAT-1', '产品', 'CST', 100, ?, '[]', '[]', datetime('now'), datetime('now'))
    ON CONFLICT(id) DO UPDATE SET stockQuantity = excluded.stockQuantity
  `).run(stockQuantity);
  db.prepare(`
    INSERT INTO "Order" (
      id, email, subtotal, total, status, paymentMethod, owner_scope, shippingMethod, operationLogs,
      createdAt, updatedAt
    ) VALUES (?, 'buyer@example.com', ?, ?, 'unpaid', 'alipay', 'personal', 'logistics', '[]', datetime('now'), datetime('now'))
  `).run(id, 100 * quantity, 100 * quantity);
  db.prepare(`
    INSERT INTO OrderItem (
      id, orderId, position, productId, name, unitPrice, quantity, shippedQty, status, createdAt, updatedAt
    ) VALUES (?, ?, 0, 'p1', '产品', 100, ?, 0, 'pending', datetime('now'), datetime('now'))
  `).run(`${id}-item`, id, quantity);
  db.prepare(`
    INSERT INTO PaymentAttempt (id, orderId, provider, outTradeNo, amount, status, createdAt, updatedAt)
    VALUES (?, ?, 'alipay', ?, ?, 'redirected', datetime('now'), datetime('now'))
  `).run(`${id}-attempt`, id, outTradeNo, 100 * quantity);
}

describe('Alipay payment inventory reservation', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => { clearAllTables(getTestDb()); });

  it.each(['missing', 'deleted'])('accepts payment for a %s legacy reference without creating stock', async kind => {
    seedOrder('legacy', 'LP-LEGACY', 1, 0);
    if (kind === 'missing') getTestDb().exec('DELETE FROM Product');
    else getTestDb().exec('UPDATE Product SET deletedAt = CURRENT_TIMESTAMP');
    const response = await POST(notify('LP-LEGACY'));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('success');
    expect(await prisma.paymentAttempt.findFirst()).toMatchObject({ status: 'paid' });
    expect(await prisma.orderItem.findFirst()).toMatchObject({ inventoryExempt: true });
    expect(await prisma.inventoryReservation.count()).toBe(0);
  });

  it.each([null, 'retired'])('routes a paid, ambiguous catalog line (%s) to reconciliation', async productId => {
    seedOrder('ambiguous', 'LP-AMBIGUOUS', 1, 5);
    getTestDb().exec(`INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, updatedAt)
      VALUES ('other', 'CAT-1', '另一品牌', 'Other', 100, 5, CURRENT_TIMESTAMP)`);
    await prisma.orderItem.updateMany({ data: { productId, catalogNumber: 'CAT-1', inventoryExempt: false } });
    const response = await POST(notify('LP-AMBIGUOUS'));
    expect(response.status).toBe(200);
    expect(await prisma.paymentAttempt.findFirst()).toMatchObject({ status: 'paid_stock_shortfall_reconciliation_required' });
    expect(await prisma.order.findFirst()).toMatchObject({ status: 'unpaid', paidAt: null });
    expect(await prisma.orderItem.findFirst()).toMatchObject({ inventoryExempt: false });
    expect(await prisma.inventoryReservation.count()).toBe(0);
  });

  async function reserveLot() {
    seedOrder('held', 'LP-HELD', 1, 0);
    return prisma.$transaction(async tx => {
      const { batch } = await receiveInventoryBatch(tx, { productId: 'p1', batchNumber: 'original', quantity: 1 });
      await reserveOrderInventory(tx, 'held');
      return batch;
    });
  }

  it.each(['quarantine', 'expiry'] as const)('reconciles payment after %s without losing the old lock', async action => {
    const batch = await reserveLot();
    await prisma.$transaction(tx => adjustInventoryBatch(tx, {
      batchId: batch.id, action, quarantined: true, expiryDate: new Date(0),
    }));
    for (let i = 0; i < 2; i++) {
      const response = await POST(notify('LP-HELD'));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('success');
    }
    expect(await prisma.paymentAttempt.findFirst()).toMatchObject({ status: 'paid_stock_shortfall_reconciliation_required' });
    expect(await prisma.order.findFirst()).toMatchObject({ paidAt: null, status: 'unpaid' });
    expect(await prisma.inventoryBatch.findFirst()).toMatchObject({ reservedQuantity: 1 });
    expect(await prisma.inventoryReservationBatch.findFirst()).toMatchObject({ batchId: batch.id, quantity: 1 });
    expect(await prisma.auditLog.count({ where: { action: 'payment.alipay_stock_shortfall_reconciliation_required' } })).toBe(1);
  });

  it.each(['quarantine', 'expiry', 'short'] as const)('reallocates a %s lot once to the earliest eligible replacement', async action => {
    const original = await reserveLot();
    await prisma.$transaction(async tx => {
      for (const days of [3, 1]) {
        await receiveInventoryBatch(tx, {
          productId: 'p1', batchNumber: 'alt-' + days, quantity: 1, expiryDate: new Date(Date.now() + days * 86400000),
        });
      }
      if (action === 'short') {
        await tx.inventoryBatch.update({ where: { id: original.id }, data: { quantity: 0 } });
      } else {
        await adjustInventoryBatch(tx, { batchId: original.id, action, quarantined: true, expiryDate: new Date(0) });
      }
    });
    expect((await POST(notify('LP-HELD'))).status).toBe(200);
    expect((await POST(notify('LP-HELD'))).status).toBe(200);
    expect(await prisma.paymentAttempt.findFirst()).toMatchObject({ status: 'paid' });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 2, reservedQuantity: 1, availableQuantity: 1 });
    expect(await prisma.inventoryBatch.findUnique({ where: { id: original.id } })).toMatchObject({ reservedQuantity: 0 });
    expect(await prisma.inventoryReservationBatch.findMany({ include: { batch: true } })).toMatchObject([
      { quantity: 1, batch: { batchNumber: 'alt-1', reservedQuantity: 1 } },
    ]);
    expect(await prisma.$transaction(tx => shipOrderInventory(tx, 'held', 'held-item', 1))).toMatchObject([{ batchNumber: 'alt-1' }]);
    expect(await prisma.inventoryTransaction.count({ where: { type: 'reallocate' } })).toBe(1);
  });

  it('does not resurrect a missing unit when a short payment hold is cancelled', async () => {
    const original = await reserveLot();
    await prisma.inventoryBatch.update({ where: { id: original.id }, data: { quantity: 0 } });
    expect((await POST(notify('LP-HELD'))).status).toBe(200);
    expect(await prisma.paymentAttempt.findFirst()).toMatchObject({ status: 'paid_stock_shortfall_reconciliation_required' });
    await prisma.$transaction(tx => releaseOrderInventory(tx, 'held'));
    expect(await prisma.inventoryBatch.count()).toBe(1);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 0, reservedQuantity: 0, availableQuantity: 0 });
  });

  it.each([0, 1])('respects a hybrid supplier ceiling of %i on replacement', async supplierQuantity => {
    const original = await reserveLot();
    await prisma.$transaction(tx => adjustInventoryBatch(tx, { batchId: original.id, action: 'quarantine', quarantined: true }));
    await prisma.inventoryAccount.updateMany({ data: { stockMode: 'hybrid', supplierStatus: 'limited', supplierQuantity } });
    expect((await POST(notify('LP-HELD'))).status).toBe(200);
    expect(await prisma.paymentAttempt.findFirst()).toMatchObject({
      status: supplierQuantity ? 'paid' : 'paid_stock_shortfall_reconciliation_required',
    });
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({ supplierBackorderQty: supplierQuantity });
    expect(await prisma.inventoryBatch.findFirst()).toMatchObject({ reservedQuantity: 1 - supplierQuantity });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 1 - supplierQuantity });
  });

  it('reserves the paid quantity once and leaves a later payment unpaid when stock is short', async () => {
    seedOrder('order-a', 'LP-A', 1, 1);
    seedOrder('order-b', 'LP-B', 1, 1);

    const first = await POST(notify('LP-A'));
    expect(first.status).toBe(200);
    await expect(first.text()).resolves.toBe('success');

    const paid = await prisma.order.findUnique({ where: { id: 'order-a' }, select: { status: true, paidAt: true } });
    expect(paid?.status).toBe('pending');
    expect(paid?.paidAt).toBeTruthy();
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({
      actualQuantity: 1,
      reservedQuantity: 1,
      availableQuantity: 0,
    });
    expect(await prisma.product.findUnique({ where: { id: 'p1' }, select: { stockQuantity: true } })).toEqual({ stockQuantity: 0 });

    const second = await POST(notify('LP-B'));
    expect(second.status).toBe(200);
    await expect(second.text()).resolves.toBe('success');

    const unpaid = await prisma.order.findUnique({ where: { id: 'order-b' }, select: { status: true, paidAt: true } });
    expect(unpaid).toEqual({ status: 'unpaid', paidAt: null });
    expect(await prisma.paymentAttempt.findUnique({ where: { outTradeNo: 'LP-B' } })).toMatchObject({
      status: 'paid_stock_shortfall_reconciliation_required',
      tradeNo: 'trade-LP-B',
    });
    expect(await prisma.inventoryReservation.count()).toBe(1);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 1, availableQuantity: 0 });
    expect(await prisma.auditLog.count({ where: { action: 'payment.alipay_stock_shortfall_reconciliation_required' } })).toBe(1);

    const duplicate = await POST(notify('LP-A'));
    expect(duplicate.status).toBe(200);
    await prisma.$transaction((tx) => reserveOrderInventory(tx, 'order-a', 'admin'));
    expect(await prisma.inventoryReservation.count()).toBe(1);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ reservedQuantity: 1, availableQuantity: 0 });
    expect(await prisma.inventoryTransaction.count({ where: { orderId: 'order-a', type: 'reserve' } })).toBe(1);
  });

  it('rolls back a short reservation and can settle the same payment after stock is replenished', async () => {
    seedOrder('order-short', 'LP-SHORT', 2, 1);

    const short = await POST(notify('LP-SHORT', '200.00'));
    expect(short.status).toBe(200);
    expect(await prisma.order.findUnique({ where: { id: 'order-short' }, select: { status: true, paidAt: true } })).toEqual({
      status: 'unpaid',
      paidAt: null,
    });
    expect(await prisma.inventoryReservation.count()).toBe(0);
    expect(await prisma.product.findUnique({ where: { id: 'p1' }, select: { stockQuantity: true } })).toEqual({ stockQuantity: 1 });

    const repeat = await POST(notify('LP-SHORT', '200.00'));
    expect(repeat.status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'payment.alipay_stock_shortfall_reconciliation_required' } })).toBe(1);

    const delayed = await POST(notify('LP-SHORT', '200.00', 'TRADE_CLOSED'));
    await expect(delayed.text()).resolves.toBe('success');
    expect(await prisma.paymentAttempt.findUnique({ where: { outTradeNo: 'LP-SHORT' } })).toMatchObject({
      status: 'paid_stock_shortfall_reconciliation_required', tradeNo: 'trade-LP-SHORT',
    });

    getTestDb().prepare('UPDATE Product SET stockQuantity = 5 WHERE id = ?').run('p1');
    const recovered = await POST(notify('LP-SHORT', '200.00'));
    expect(recovered.status).toBe(200);
    expect(await prisma.order.findUnique({ where: { id: 'order-short' }, select: { status: true, paidAt: true } })).toMatchObject({
      status: 'pending',
    });
    expect((await prisma.order.findUnique({ where: { id: 'order-short' }, select: { paidAt: true } }))?.paidAt).toBeTruthy();
    expect(await prisma.paymentAttempt.findUnique({ where: { outTradeNo: 'LP-SHORT' } })).toMatchObject({ status: 'paid' });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({
      actualQuantity: 5,
      reservedQuantity: 2,
      availableQuantity: 3,
    });
  });

  it('protects an original signed receipt through a stale close scan and resumes it from the scheduled job after restock', async () => {
    seedOrder('held-office-order', 'LP-HELD-OFFICE', 2, 1);
    seedOrder('unpaid-office-order', 'LP-UNPAID-OFFICE', 1, 1);
    const expired = new Date(Date.now() - 60000);
    await prisma.order.updateMany({ where: { id: { in: ['held-office-order', 'unpaid-office-order'] } }, data: { autoCloseAt: expired } });
    const scanned = await prisma.order.findMany({ where: { id: 'held-office-order' } });
    const paidAt = new Date(Math.floor((Date.now() - 120000) / 1000) * 1000);
    await expect((await POST(notify('LP-HELD-OFFICE', '200.00', 'TRADE_SUCCESS', paidAt))).text()).resolves.toBe('success');
    const held = await prisma.paymentAttempt.findUniqueOrThrow({ where: { outTradeNo: 'LP-HELD-OFFICE' } });
    expect(held).toMatchObject({ status: 'paid_stock_shortfall_reconciliation_required', paidAt });
    const staleSelection = vi.spyOn(prisma.order, 'findMany').mockResolvedValueOnce(scanned);
    try {
      expect(await closeStalePendingOrders()).toMatchObject({ closed: 0 });
    } finally { staleSelection.mockRestore(); }
    expect(await closeStalePendingOrders()).toMatchObject({ closed: 1 });
    expect(await prisma.order.findUnique({ where: { id: 'unpaid-office-order' } })).toMatchObject({ status: 'closed' });
    expect(await prisma.order.findUnique({ where: { id: 'held-office-order' } })).toMatchObject({ status: 'unpaid', paidAt: null, autoCloseAt: expired });
    expect(await reconcileStockHeldAlipayPayments()).toEqual({ stockReceiptsResumed: 0, stockReceiptsDeferred: 1 });

    await prisma.product.update({ where: { id: 'p1' }, data: { stockQuantity: 5 } });
    expect(await reconcileStockHeldAlipayPayments()).toEqual({ stockReceiptsResumed: 1, stockReceiptsDeferred: 0 });
    expect(await reconcileStockHeldAlipayPayments()).toEqual({ stockReceiptsResumed: 0, stockReceiptsDeferred: 0 });
    expect(await closeStalePendingOrders()).toMatchObject({ closed: 0 });
    expect(await prisma.order.findUnique({ where: { id: 'held-office-order' } })).toMatchObject({ status: 'pending', autoCloseAt: null, paidAt });
    expect(await prisma.paymentAttempt.findUnique({ where: { id: held.id } })).toMatchObject({ status: 'paid', paidAt, notifiedAt: held.notifiedAt });
    expect(await prisma.orderEvent.count({ where: { orderId: 'held-office-order', type: 'payment_received' } })).toBe(1);
    expect(await prisma.inventoryReservation.count({ where: { orderId: 'held-office-order' } })).toBe(1);
  });

  it('still accepts payment for unknown stock without driving available quantity negative', async () => {
    seedOrder('order-open', 'LP-OPEN', 2, -1);
    const response = await POST(notify('LP-OPEN', '200.00'));
    expect(response.status).toBe(200);
    expect(await prisma.order.findUnique({ where: { id: 'order-open' }, select: { status: true } })).toEqual({ status: 'pending' });
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({
      stockMode: 'supplier_sync', actualQuantity: 0, availableQuantity: 0, reservedQuantity: 0,
    });
    expect(await prisma.inventoryReservation.findFirst()).toMatchObject({
      supplierBackorderQty: 2,
    });
  });
});
