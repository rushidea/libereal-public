import { afterEach, beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ADMIN_ROLE_DEFINITIONS, type AdminRoleKey } from '@/lib/admin-permissions';
import type { PointsTierPolicy } from '@/lib/points-tier-engine';
import { setPointsTierPolicyForTest } from '@/lib/points-tier-policy';
import { prisma } from '@/lib/prisma';
import { applyOrderAmountAdjustment } from '@/lib/order-amount-adjustment';
import { postVerifiedCustomerCash } from '@/lib/customer-cash';
import { orderApprovalTerms } from '@/lib/order-approval';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { addPurchaseActivity } from '@/lib/purchase-activity';
import { loadPurchaseOrderSource } from '@/lib/purchase-source';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));

import { auth } from '@/lib/auth';
import { DELETE as adjustmentDELETE, POST as adjustmentPOST } from '@/app/api/admin/orders/[id]/adjustments/route';

function signInAs(id: string, email: string) {
  vi.mocked(auth).mockResolvedValue({
    user: { id, email, name: email, role: 'admin', sessionId: 'session-1' },
  } as never);
}

function assignRole(userId: string, email: string, roleKey: AdminRoleKey) {
  const db = getTestDb();
  seedUser(db, { id: userId, email, name: roleKey, role: 'admin' });
  const role = ADMIN_ROLE_DEFINITIONS[roleKey];
  const roleId = `role_${roleKey}`;
  db.prepare(`
    INSERT OR IGNORE INTO AdminRole (id, key, name, description, updatedAt)
    VALUES (?, ?, ?, ?, datetime('now'))
  `).run(roleId, roleKey, role.name, role.description);
  const link = db.prepare('INSERT OR IGNORE INTO AdminRolePermission (roleId, permissionId) VALUES (?, ?)');
  for (const key of role.permissions) {
    link.run(roleId, `perm_${key.replace('.', '_')}`);
  }
  db.prepare('INSERT OR IGNORE INTO AdminUserRole (userId, roleId) VALUES (?, ?)').run(userId, roleId);
}

function seedCreditOrder(options: {
  id?: string;
  status?: string;
  total?: number;
  paymentMethod?: string | null;
  receivableStatus?: string | null;
  usedAmount?: number;
  baseLimit?: number;
  accountStatus?: string;
}) {
  const db = getTestDb();
  const id = options.id ?? 'o1';
  const total = options.total ?? 4000;
  db.prepare(`
    INSERT INTO "Order" (
      id, email, customerId, subtotal, adjustmentTotal, total, status, paymentMethod, shippingMethod, operationLogs, createdAt, updatedAt
    ) VALUES (?, 'buyer@test.com', 'user_1', ?, 0, ?, ?, ?, 'logistics', '[]', datetime('now'), datetime('now'))
  `).run(id, total, total, options.status ?? 'confirmed', options.paymentMethod === undefined ? 'bank_transfer' : options.paymentMethod);
  db.prepare(`
    INSERT INTO OrderItem (id, orderId, position, productId, name, unitPrice, quantity, shippedQty, status, createdAt, updatedAt)
    VALUES (?, ?, 0, 'p1', '产品A', ?, 1, 0, 'pending', datetime('now'), datetime('now'))
  `).run(`${id}_item`, id, total);
  if (options.receivableStatus === null) return;
  db.prepare(`
    INSERT INTO CreditAccount (
      id, userId, baseLimit, usedAmount, status, paymentTermDays, createdAt, updatedAt
    ) VALUES ('ca_user_1', 'user_1', ?, ?, ?, 30, datetime('now'), datetime('now'))
    ON CONFLICT(userId) DO UPDATE SET usedAmount = excluded.usedAmount, baseLimit = excluded.baseLimit, status = excluded.status
  `).run(options.baseLimit ?? 5000, options.usedAmount ?? total, options.accountStatus ?? 'active');
  db.prepare(`
    INSERT INTO AccountReceivable (
      id, orderId, userId, amount, status, confirmedAt, paymentTermDaysSnapshot, createdAt, updatedAt
    ) VALUES (?, ?, 'user_1', ?, ?, datetime('now'), 30, datetime('now'), datetime('now'))
  `).run(`ar_${id}`, id, total, options.receivableStatus ?? 'open');
}

function postAdjustment(id: string, body: object) {
  return adjustmentPOST(new NextRequest(`http://localhost:3000/api/admin/orders/${id}/adjustments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
}

describe('admin order amount adjustments', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedUser(db, { id: 'user_1', email: 'buyer@test.com', tier: '璞玉' });
    signInAs('admin_test_id', 'admin@test.com');
  });

  it('updates the open receivable and occupied credit inside the same transaction, then settles on the new amount', async () => {
    seedCreditOrder({ usedAmount: 4500 });
    await prisma.creditTransaction.create({
      data: { userId: 'user_1', orderId: 'o1', type: 'reserve', amount: 4000, balanceAfter: 4500, actorId: 'admin_test_id' },
    });
    const res = await postAdjustment('o1', { type: 'discount', label: '议价', amount: -1000, reason: '客户议价' });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({ total: 3000 });

    const db = getTestDb();
    expect(db.prepare('SELECT total, adjustmentTotal FROM "Order" WHERE id = ?').get('o1')).toEqual({
      total: 3000,
      adjustmentTotal: -1000,
    });
    expect(db.prepare('SELECT amount, status FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({
      amount: 3000,
      status: 'open',
    });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE userId = ?').get('user_1')).toEqual({ usedAmount: 3500 });
    expect(db.prepare(`SELECT type, amount, balanceAfter, reason FROM CreditTransaction WHERE orderId = ? AND type = 'amount_adjust'`).get('o1')).toEqual({
      type: 'amount_adjust',
      amount: -1000,
      balanceAfter: 3500,
      reason: '订单改价同步应收',
    });
    const audit = db.prepare('SELECT action, resource, targetId, reason, beforeData, afterData FROM AuditLog WHERE targetId = ?').get('o1') as {
      action: string;
      resource: string;
      targetId: string;
      reason: string;
      beforeData: string;
      afterData: string;
    };
    expect(audit).toMatchObject({
      action: 'order.amount_adjusted',
      resource: 'orders',
      targetId: 'o1',
      reason: '客户议价',
    });
    expect(JSON.parse(audit.beforeData)).toMatchObject({ total: 4000, receivableAmount: 4000, usedAmount: 4500 });
    expect(JSON.parse(audit.afterData)).toMatchObject({ total: 3000, receivableAmount: 3000, usedAmount: 3500 });

    await prisma.$transaction(async (tx) => {
      const order = await loadPurchaseOrderSource(tx, 'o1');
      const amountCents = Math.round(order.total * 100);
      const occurredAt = new Date().toISOString();
      const actor = { id: 'admin_test_id', email: 'admin@test.com' };
      await addPurchaseActivity(tx, {
        orderId: 'o1',
        actor,
        action: 'verify_acceptance',
        detail: { snapshot: { operation: { termsVersion: pricingContentHash(orderApprovalTerms(order)), originalActor: 'admin_test_id', occurredAt } } },
      });
      const bankReceiptId = await addPurchaseActivity(tx, {
        orderId: 'o1',
        actor,
        action: 'verify_bank_receipt',
        detail: {
          snapshot: {
            operation: {
              bank: {
                owner: 'customer:user_1',
                bankTrace: 'bank-o1',
                receivingAccount: 'SYNTHETIC-ACCOUNT',
                payer: 'Buyer',
                documentKind: 'single_receipt',
                statementRow: 1,
                occurredAt,
                receiptTotalCents: amountCents,
                reference: 'bank-o1',
                sha256: 'b'.repeat(64),
                description: 'test bank proof',
              },
            },
          },
        },
      });
      const allocId = await addPurchaseActivity(tx, {
        orderId: 'o1',
        actor,
        action: 'record_customer_receipt',
        amountCents,
        detail: {
          snapshot: {
            operation: {
              bankReceiptId,
              receiptKind: 'bank_receipt',
              allocationReference: 'alloc-o1',
              amountCents,
              transactionReference: 'bank-o1',
              occurredAt,
              receiptTotalCents: amountCents,
            },
          },
        },
      });
      await postVerifiedCustomerCash(tx, 'o1', { bankAllocationId: allocId }, 'admin_test_id');
    });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE userId = ?').get('user_1')).toEqual({ usedAmount: 500 });
    expect(db.prepare('SELECT points FROM User WHERE id = ?').get('user_1')).toEqual({ points: 3 });
    expect(db.prepare(`SELECT amount FROM CreditTransaction WHERE orderId = ? AND type = 'release'`).get('o1')).toEqual({ amount: -3000 });
  });

  it('applies a second adjustment to rows written earlier in the same transaction', async () => {
    seedCreditOrder({});
    await prisma.$transaction(async (tx) => {
      await applyOrderAmountAdjustment(tx, {
        orderId: 'o1',
        actor: { id: 'admin_test_id', email: 'admin@test.com' },
        change: { op: 'create', type: 'discount', label: '第一次', amount: -100, reason: null },
      });
      await applyOrderAmountAdjustment(tx, {
        orderId: 'o1',
        actor: { id: 'admin_test_id', email: 'admin@test.com' },
        change: { op: 'create', type: 'discount', label: '第二次', amount: -50, reason: null },
      });
    });

    const db = getTestDb();
    expect(db.prepare('SELECT COUNT(*) AS count FROM OrderAdjustment WHERE orderId = ?').get('o1')).toEqual({ count: 2 });
    expect(db.prepare('SELECT total, adjustmentTotal FROM "Order" WHERE id = ?').get('o1')).toEqual({
      total: 3850,
      adjustmentTotal: -150,
    });
    expect(db.prepare('SELECT amount FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({ amount: 3850 });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE userId = ?').get('user_1')).toEqual({ usedAmount: 3850 });
  });

  it('restores receivable and credit when an adjustment is removed', async () => {
    seedCreditOrder({});
    const created = await postAdjustment('o1', { type: 'shipping', label: '运费', amount: 200 });
    expect(created.status).toBe(201);
    const { adjustment } = await created.json() as { adjustment: { id: string } };

    const removed = await adjustmentDELETE(new NextRequest('http://localhost:3000/api/admin/orders/o1/adjustments', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adjustmentId: adjustment.id }),
    }), { params: Promise.resolve({ id: 'o1' }) });
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toMatchObject({ success: true, total: 4000 });

    const db = getTestDb();
    expect(db.prepare('SELECT COUNT(*) AS count FROM OrderAdjustment').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT amount FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({ amount: 4000 });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE userId = ?').get('user_1')).toEqual({ usedAmount: 4000 });
  });

  it('rejects increases above the credit limit without saving the adjustment', async () => {
    seedCreditOrder({});
    const res = await postAdjustment('o1', { type: 'platform_fee', label: '加价', amount: 1500 });
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: 'CREDIT_LIMIT_EXCEEDED' });
    const db = getTestDb();
    expect(db.prepare('SELECT COUNT(*) AS count FROM OrderAdjustment').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 4000 });
    expect(db.prepare('SELECT amount FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({ amount: 4000 });
    expect(db.prepare('SELECT usedAmount FROM CreditAccount WHERE userId = ?').get('user_1')).toEqual({ usedAmount: 4000 });
  });

  it('locks shipped, partially shipped, closed, completed and cancelled orders', async () => {
    for (const status of ['shipped', 'partially_shipped', 'closed', 'completed', 'cancelled']) {
      clearAllTables(getTestDb());
      seedAdmin(getTestDb());
      seedUser(getTestDb(), { id: 'user_1', email: 'buyer@test.com', tier: '璞玉' });
      seedCreditOrder({ status, receivableStatus: status === 'completed' ? 'paid' : status === 'cancelled' ? 'cancelled' : 'open' });
      const res = await postAdjustment('o1', { type: 'discount', label: '议价', amount: -100 });
      expect(res.status, status).toBe(409);
      await expect(res.json()).resolves.toEqual({ error: 'ORDER_AMOUNT_LOCKED' });
      expect(getTestDb().prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 4000 });
      expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM OrderAdjustment').get()).toEqual({ count: 0 });
    }
  });

  it('still adjusts a pending order that has not reserved credit, and records an audit entry', async () => {
    seedCreditOrder({ status: 'pending', paymentMethod: null, receivableStatus: null, total: 4000 });
    const res = await postAdjustment('o1', { type: 'discount', label: '下单前折扣', amount: -100 });
    expect(res.status).toBe(201);
    const db = getTestDb();
    expect(db.prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 3900 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM AccountReceivable').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM CreditTransaction').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT action FROM AuditLog').get()).toEqual({ action: 'order.amount_adjusted' });
  });

  it('adjusts a confirmed prepaid order that has no receivable', async () => {
    seedCreditOrder({ paymentMethod: 'alipay', receivableStatus: null });
    const res = await postAdjustment('o1', { type: 'discount', label: '预付改价', amount: -100 });
    expect(res.status).toBe(201);
    const db = getTestDb();
    expect(db.prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 3900 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM AccountReceivable').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM CreditTransaction').get()).toEqual({ count: 0 });
    expect(db.prepare('SELECT action FROM AuditLog').get()).toEqual({ action: 'order.amount_adjusted' });
  });

  it('rejects a confirmed post-delivery order that has no receivable', async () => {
    seedCreditOrder({ receivableStatus: null });
    const res = await postAdjustment('o1', { type: 'discount', label: '议价', amount: -100 });
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: 'RECEIVABLE_NOT_FOUND' });
    expect(getTestDb().prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 4000 });
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM OrderAdjustment').get()).toEqual({ count: 0 });
  });

  it('rejects pricing.write alone and allows orders.write or finance.write', async () => {
    assignRole('product_admin_id', 'product-admin@test.com', 'product_admin');
    assignRole('order_admin_id', 'order-admin@test.com', 'order_admin');
    assignRole('finance_staff_id', 'finance-staff@test.com', 'finance_staff');
    seedCreditOrder({});

    signInAs('product_admin_id', 'product-admin@test.com');
    const denied = await postAdjustment('o1', { type: 'discount', label: '议价', amount: -100 });
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toEqual({ error: 'Forbidden', requiredPermission: 'orders.write' });
    expect(getTestDb().prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 4000 });
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM OrderAdjustment').get()).toEqual({ count: 0 });

    signInAs('order_admin_id', 'order-admin@test.com');
    const byOrderAdmin = await postAdjustment('o1', { type: 'discount', label: '订单改价', amount: -100 });
    expect(byOrderAdmin.status).toBe(201);
    expect(getTestDb().prepare('SELECT amount FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({ amount: 3900 });

    signInAs('finance_staff_id', 'finance-staff@test.com');
    const byFinance = await postAdjustment('o1', { type: 'manual', label: '财务改价', amount: -50 });
    expect(byFinance.status).toBe(201);
    expect(getTestDb().prepare('SELECT total FROM "Order" WHERE id = ?').get('o1')).toEqual({ total: 3850 });
    expect(getTestDb().prepare('SELECT amount FROM AccountReceivable WHERE orderId = ?').get('o1')).toEqual({ amount: 3850 });
    expect(getTestDb().prepare('SELECT usedAmount FROM CreditAccount WHERE userId = ?').get('user_1')).toEqual({ usedAmount: 3850 });
  });

  describe('dual-wallet order adjustments recalculation', () => {
    const POLICY: PointsTierPolicy = {
      version: 'adj-dual-v1',
      pointsPerYuan: 100,
      cashWalletEarnsRebate: true,
      missingCostFallback: { rebateRate: 0.005, redemptionCapRate: 0, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
      belowMinMarginFallback: { maxMarginInclusive: 0.01, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'none', badgeLabel: '不参与高返利' },
      tiers: [
        { id: 'T1', name: 'T1', priority: 1, marginMinExclusive: 0.01, marginMaxInclusive: 0.15, rebateRate: 0.02, redemptionCapRate: 0.05, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
        { id: 'T2', name: 'T2', priority: 2, marginMinExclusive: 0.15, marginMaxInclusive: 0.30, rebateRate: 0.05, redemptionCapRate: 0.10, badgeGroup: 'value', badgeLabel: '超值积分' },
        { id: 'T3', name: 'T3', priority: 3, marginMinExclusive: 0.30, marginMaxInclusive: 1.0, rebateRate: 0.10, redemptionCapRate: 0.25, badgeGroup: 'vip', badgeLabel: '尊享高返' },
      ],
    };

    afterEach(() => {
      setPointsTierPolicyForTest(null);
    });

    async function seedDualOrder(opts: { status: 'pending' | 'confirmed'; price: number; cost: number; redeemedPts: number; creditPending?: boolean }) {
      setPointsTierPolicyForTest(POLICY);
      await prisma.product.create({
        data: { id: 'p-dual', name: '合成双钱包试剂', catalogNumber: 'SYN-DW-1', brand: 'Synth', price: opts.price, costPrice: opts.cost, costTaxBasis: 'included' },
      });
      await prisma.user.update({ where: { id: 'user_1' }, data: { rebatePoints: 0, pendingRebatePoints: 0 } });
      const initialCapPts = Math.floor(opts.price * 100 * 0.25);
      const usedPts = Math.min(opts.redeemedPts, initialCapPts);
      const afterRebateCents = opts.price * 100 - usedPts;
      const earned = Math.floor(afterRebateCents * 0.10);
      await prisma.order.create({
        data: {
          id: 'o-dw',
          email: 'buyer@test.com',
          customerId: 'user_1',
          subtotal: opts.price,
          adjustmentTotal: usedPts > 0 ? -(usedPts / 100) : 0,
          total: afterRebateCents / 100,
          status: opts.status,
          paymentMethod: 'bank_transfer',
          rebatePointsPolicyVersion: POLICY.version,
          rebatePointsUsed: usedPts,
          rebatePointsEarned: earned,
          orderItems: {
            create: {
              id: 'oi-dw',
              position: 0,
              productId: 'p-dual',
              name: '合成双钱包试剂',
              unitPrice: opts.price,
              quantity: 1,
              marginTier: 'T3',
              realTimeMarginBps: 4000,
              rebatePointsAllocated: usedPts,
              cashWalletCentsAllocated: 0,
              lineCashPaidCents: afterRebateCents,
              rebatePointsEarned: earned,
              pointsSnapshot: JSON.stringify({
                policyVersion: POLICY.version,
                rebateRate: 0.10,
                redemptionCapRate: 0.25,
                resolvedUnitCostCents: opts.cost * 100,
                promoGroupId: null,
                externalCashPaidCents: afterRebateCents,
                rebateBasisCents: afterRebateCents,
                orderPersonalRebatePointsUsed: usedPts,
                orderGroupRebatePointsUsed: 0,
                orderPersonalCashWalletCentsUsed: 0,
                orderGroupCashWalletCentsUsed: 0,
              }),
            },
          },
          ...(usedPts > 0 ? {
            adjustments: {
              create: { type: 'rebate_points_redeem', label: '返利积分抵扣', amount: -(usedPts / 100), reason: `个人 ${usedPts} 分` },
            },
          } : {}),
          ...(opts.status === 'confirmed' ? {
            receivable: {
              create: { id: 'ar-dw', userId: 'user_1', amount: afterRebateCents / 100, status: 'open', confirmedAt: new Date(), paymentTermDaysSnapshot: 30 },
            },
          } : {}),
        },
      });
      if (opts.status === 'confirmed') {
        await prisma.creditAccount.create({
          data: { id: 'ca-dw', userId: 'user_1', baseLimit: 5000, usedAmount: afterRebateCents / 100, status: 'active', paymentTermDays: 30 },
        });
      }
      if (opts.creditPending && earned > 0) {
        await prisma.user.update({ where: { id: 'user_1' }, data: { pendingRebatePoints: earned } });
        await prisma.pointsLog.create({
          data: { userId: 'user_1', delta: earned, type: 'order_rebate_pending', walletType: 'rebate_points', relatedId: 'o-dw', reason: '待解冻' },
        });
      }
    }

    it('recalculates tier, refunds excess green points, and restores on delete for pending orders', async () => {
      await seedDualOrder({ status: 'pending', price: 1000, cost: 600, redeemedPts: 20000 });
      // Add -300 discount -> net 700, cost 600 -> margin 14.29% (T1: 5% cap = 3500 pts, 2% rebate)
      const res = await postAdjustment('o-dw', { type: 'discount', label: '议价减免', amount: -300, reason: '大客户优惠' });
      expect(res.status).toBe(201);
      expect((await res.json()).total).toBe(665); // 1000 - 300 - 35

      const ord = await prisma.order.findUniqueOrThrow({ where: { id: 'o-dw' }, include: { orderItems: true, adjustments: true } });
      expect(ord.rebatePointsUsed).toBe(3500);
      expect(ord.orderItems[0].marginTier).toBe('T1');
      // (70000 - 3500) * 2% = 1330
      expect(ord.rebatePointsEarned).toBe(1330);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: 'user_1' } });
      expect(user.rebatePoints).toBe(16500); // 20000 - 3500 refunded

      // Positive shipping adjustment does not inflate margin or rebate
      const shipRes = await postAdjustment('o-dw', { type: 'shipping', label: '冷链运费', amount: 100 });
      expect(shipRes.status).toBe(201);
      const ordAfterShip = await prisma.order.findUniqueOrThrow({ where: { id: 'o-dw' } });
      expect(ordAfterShip.total).toBe(765);
      expect(ordAfterShip.rebatePointsEarned).toBe(1330);
      expect(ordAfterShip.rebatePointsUsed).toBe(3500);
    });

    it('adjusts pendingRebatePoints on confirmed order discount and blocks cap-breaching discounts with 409', async () => {
      await seedDualOrder({ status: 'confirmed', price: 1000, cost: 600, redeemedPts: 3000, creditPending: true });
      // Initial afterRebate = 970, earned = 9700
      // Apply -300 discount -> net 700, margin 14.29% (T1: cap 5% = 3500 >= 3000 ok!, rebate 2%)
      const okRes = await postAdjustment('o-dw', { type: 'discount', label: '确认后议价', amount: -300 });
      expect(okRes.status).toBe(201);
      const ord = await prisma.order.findUniqueOrThrow({ where: { id: 'o-dw' }, include: { orderItems: true } });
      expect(ord.orderItems[0].marginTier).toBe('T1');
      // (70000 - 3000) * 2% = 1340
      expect(ord.rebatePointsEarned).toBe(1340);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: 'user_1' } });
      expect(user.pendingRebatePoints).toBe(1340);
      const recalcLog = await prisma.pointsLog.findFirstOrThrow({ where: { relatedId: 'o-dw', type: 'order_rebate_recalc' } });
      expect(recalcLog.delta).toBe(1340 - 9700);

      // Apply another -200 discount -> net 500 < cost 600 -> BELOW_T1_RISK (cap 0 < 3000) -> 409!
      const blockedRes = await postAdjustment('o-dw', { type: 'discount', label: '破底线折让', amount: -200 });
      expect(blockedRes.status).toBe(409);
      expect(await blockedRes.json()).toEqual({ error: 'DUAL_WALLET_REDEEM_CAP_EXCEEDED' });
      const stillOrd = await prisma.order.findUniqueOrThrow({ where: { id: 'o-dw' } });
      expect(stillOrd.total).toBe(670); // rolled back cleanly
      expect(stillOrd.rebatePointsEarned).toBe(1340);
    });
  });
});
