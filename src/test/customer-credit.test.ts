import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  CREDIT_REVIEW_POLICY,
  creditLimitForAccount,
  creditRestrictionForOverdueDays,
  creditStatusForOverdueReceivables,
  effectiveCreditLimit,
  ensureCreditAccount,
  finishCustomerReceivable,
  overdueDaysFromDueAt,
  recalculateUserTier,
  releaseOrderReceivableOnCancellation,
  reserveOrderCredit,
  retentionProgress,
  tierWindowStart,
  syncUnsettledReceivableAmount,
} from '@/lib/customer-credit';
import { postVerifiedCustomerCash } from '@/lib/customer-cash';
import { orderApprovalTerms } from '@/lib/order-approval';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { addPurchaseActivity } from '@/lib/purchase-activity';
import { loadPurchaseOrderSource } from '@/lib/purchase-source';
import { AmbiguousCheckoutCustomerError } from '@/lib/checkout-account';
import { getTierByRollingSpend } from '@/lib/discount';
const tierFixture = vi.hoisted(() => [{ level: 1, min: 0, name: 'Sample tier', creditLimit: 5000, discountRate: 0.9 }, { level: 2, min: 1000, name: 'Sample plus', creditLimit: 8000, discountRate: 0.85 }]);
vi.mock('@/lib/discount', () => ({ getTierByRollingSpend: (amount: number, tiers = tierFixture) => [...tiers].sort((a, b) => b.min - a.min).find((tier) => amount >= tier.min) ?? tierFixture[0], DEFAULT_TIER: tierFixture[0], TIERS: tierFixture, TIER_DISCOUNT_RATES: {} }));
import { calculateOrderPoints } from '@/lib/points';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

function seedOrder(id: string, email: string, subtotal: number, customerId: string | null = 'user_1') {
  getTestDb().prepare(`
    INSERT INTO "Order" (id, email, customerId, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, 'pending', 'logistics', '[]', datetime('now'), datetime('now'))
  `).run(id, email, customerId, subtotal, subtotal);
}

async function settleViaVerifiedCash(orderId: string, actorId = 'finance_1') {
  return prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id: orderId }, data: { status: 'confirmed' } });
    const order = await loadPurchaseOrderSource(tx, orderId);
    const amountCents = Math.round(order.total * 100);
    const occurredAt = new Date().toISOString();
    const trace = `bank-${orderId}-${Date.now()}`;
    const actor = { id: actorId, email: `${actorId}@test.com` };
    await addPurchaseActivity(tx, {
      orderId,
      actor,
      action: 'verify_acceptance',
      detail: { snapshot: { operation: { termsVersion: pricingContentHash(orderApprovalTerms(order)), originalActor: 'admin_1', occurredAt } } },
    });
    const bankReceiptId = await addPurchaseActivity(tx, {
      orderId,
      actor,
      action: 'verify_bank_receipt',
      detail: {
        snapshot: {
          operation: {
            bank: {
              owner: `customer:${order.customerId}`,
              bankTrace: trace,
              receivingAccount: 'SYNTHETIC-ACCOUNT',
              payer: 'Buyer',
              documentKind: 'single_receipt',
              statementRow: 1,
              occurredAt,
              receiptTotalCents: amountCents,
              reference: trace,
              sha256: 'a'.repeat(64),
              description: 'test bank proof',
            },
          },
        },
      },
    });
    const allocId = await addPurchaseActivity(tx, {
      orderId,
      actor,
      action: 'record_customer_receipt',
      amountCents,
      detail: {
        snapshot: {
          operation: {
            bankReceiptId,
            receiptKind: 'bank_receipt',
            allocationReference: `alloc-${trace}`,
            amountCents,
            transactionReference: trace,
            occurredAt,
            receiptTotalCents: amountCents,
          },
        },
      },
    });
    await postVerifiedCustomerCash(tx, orderId, { bankAllocationId: allocId }, actorId);
  });
}

describe('membership and customer credit', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedUser(db, { id: 'user_1', email: 'buyer@test.com', tier: 'Sample tier' });
  });

  it('uses supplied tier policy configuration', () => {
    expect(getTierByRollingSpend(0, tierFixture).name).toBe('Sample tier');
    expect(getTierByRollingSpend(1000, tierFixture).name).toBe('Sample plus');
  });

  it('uses a UTC 24-calendar-month window and counts retention from one', () => {
    const now = new Date('2028-02-29T12:34:56.789Z');
    expect(tierWindowStart(now)).toEqual(new Date('2026-02-28T12:34:56.789Z'));
    expect(retentionProgress(new Date('2026-12-15T00:00:00.000Z'), new Date('2027-11-01T00:00:00.000Z'))).toEqual({
      retentionMonthsElapsed: 12,
      retentionMonthsRemaining: 0,
    });
  });

  it('keeps monthly tier evaluation idempotent and downgrades only on month twelve', async () => {
    const firstMonth = new Date('2026-12-15T00:00:00.000Z');
    await prisma.user.update({ where: { id: 'user_1' }, data: { tier: 'Sample plus' } });
    const first = await prisma.$transaction((tx) => recalculateUserTier(tx, 'user_1', firstMonth));
    expect(first).toMatchObject({ action: 'retained', previousTier: 'Sample plus', newTier: 'Sample plus', retentionMonthsElapsed: 1, retentionMonthsRemaining: 11 });

    const sameMonth = await prisma.$transaction((tx) => recalculateUserTier(tx, 'user_1', new Date('2026-12-20T00:00:00.000Z')));
    expect(sameMonth).toMatchObject({ action: 'skipped', retentionMonthsElapsed: 1 });

    const forced = await prisma.$transaction((tx) => recalculateUserTier(tx, 'user_1', new Date('2026-12-20T00:00:00.000Z'), { force: true, actorId: 'admin_1' }));
    expect(forced).toMatchObject({ action: 'retained', retentionMonthsElapsed: 1, retentionMonthsRemaining: 11 });
    expect(await prisma.userTierHistory.count({ where: { userId: 'user_1', reason: 'monthly_retention_started' } })).toBe(1);

    expect(first.tierBelowSince).toEqual(new Date('2026-12-01T00:00:00.000Z'));
    for (let month = 1; month <= 10; month++) {
      const review = await prisma.$transaction(tx => recalculateUserTier(tx, 'user_1', new Date(Date.UTC(2027, month - 1, 1))));
      expect(review).toMatchObject({ action: 'retained', retentionMonthsElapsed: month + 1, retentionMonthsRemaining: 11 - month });
    }
    const downgrade = await prisma.$transaction(tx => recalculateUserTier(tx, 'user_1', new Date('2027-11-01T00:00:00.000Z')));
    expect(downgrade).toMatchObject({ action: 'downgrade', previousTier: 'Sample plus', newTier: 'Sample tier', tierBelowSince: null });
    expect(await prisma.userTierHistory.count({ where: { userId: 'user_1', reason: 'monthly_downgrade_after_12m_retention' } })).toBe(1);
  });

  it('upgrades on net completed spend within the exact 24-month window, including epoch and ISO boundaries', async () => {
    const now = new Date('2026-09-05T12:30:12.345Z');
    const from = tierWindowStart(now).getTime();
    const threshold = tierFixture[1].min;
    for (const [id, paid, amount, status] of [
      ['edge', from, threshold / 2, 'completed'], ['now', now.toISOString(), threshold / 2, 'completed'],
      ['old', from - 1, threshold, 'completed'], ['future', new Date(now.getTime() + 1).toISOString(), threshold, 'completed'],
      ['cancelled', from + 1, threshold, 'cancelled'], ['pending', from, threshold, 'pending'], ['unpaid', null, threshold, 'completed'],
    ] as const) {
      seedOrder(id, 'buyer@test.com', threshold * 10);
      getTestDb().prepare('UPDATE "Order" SET paidAt=?,total=?,status=? WHERE id=?').run(paid, amount, status, id);
    }
    const result = await prisma.$transaction(tx => recalculateUserTier(tx, 'user_1', now));
    expect(result).toMatchObject({ action: 'upgrade', spend24m: threshold, newTier: tierFixture[1].name, tierBelowSince: null });
    expect(await prisma.userTierHistory.findFirstOrThrow()).toMatchObject({ reason: 'monthly_upgrade', rollingSpend: threshold });
    expect(await prisma.creditAccount.findUniqueOrThrow({ where: { userId: 'user_1' } })).toMatchObject({ baseLimit: tierFixture[1].creditLimit });
  });

  it('resets a missed month and clears retention on recovery even inside the same month', async () => {
    const now = new Date('2026-06-02T00:00:00.000Z');
    await prisma.user.update({ where: { id: 'user_1' }, data: {
      tier: tierFixture[1].name, tierBelowSince: new Date('2025-07-01'), tierEvaluatedAt: new Date('2026-04-01'),
    } });
    const retained = await prisma.$transaction(tx => recalculateUserTier(tx, 'user_1', now));
    expect(retained).toMatchObject({ action: 'retained', retentionMonthsElapsed: 1 });
    seedOrder('recovered', 'buyer@test.com', tierFixture[1].min);
    await prisma.order.update({ where: { id: 'recovered' }, data: { paidAt: now, status: 'completed' } });
    expect(await prisma.$transaction(tx => recalculateUserTier(tx, 'user_1', now, { force: true })))
      .toMatchObject({ action: 'maintain', tierBelowSince: null, retentionMonthsElapsed: 0 });
  });

  it('initializes credit using the configured matching tier', async () => {
    const account = await prisma.$transaction((tx) => ensureCreditAccount(tx, 'user_1', 'Sample plus'));
    expect(account.baseLimit).toBe(tierFixture[1].creditLimit);
  });

  it('uses the default policy for an unknown tier without changing existing accounts', async () => {
    const account = await prisma.$transaction((tx) => ensureCreditAccount(tx, 'user_1', 'Unknown synthetic tier'));
    expect(account.baseLimit).toBe(tierFixture[0].creditLimit);
    const preserved = await prisma.$transaction((tx) => ensureCreditAccount(tx, 'user_1', 'Sample plus'));
    expect(preserved.baseLimit).toBe(account.baseLimit);
  });

  it('adds temporary credit only before its expiry', () => {
    const base = { baseLimit: 5000, overrideLimit: null, temporaryLimit: 2000 };
    expect(effectiveCreditLimit({ ...base, temporaryUntil: new Date(Date.now() + 1000) })).toBe(7000);
    expect(effectiveCreditLimit({ ...base, temporaryUntil: new Date(Date.now() - 1000) })).toBe(5000);
  });

  it('applies the system-wide 30/60/90 day restriction thresholds', () => {
    const dueAt = new Date('2026-07-01T00:00:00.000Z');
    const now = new Date('2026-08-30T00:00:00.000Z');
    expect(overdueDaysFromDueAt(dueAt, now)).toBe(60);
    expect(creditRestrictionForOverdueDays(CREDIT_REVIEW_POLICY.reminderAfterDays)).toBe('active');
    expect(creditRestrictionForOverdueDays(CREDIT_REVIEW_POLICY.limitedAfterDays)).toBe('credit_limited');
    expect(creditRestrictionForOverdueDays(CREDIT_REVIEW_POLICY.holdAfterDays)).toBe('overdue_hold');
    expect(creditLimitForAccount({ baseLimit: 20000, overrideLimit: null, temporaryLimit: 0, temporaryUntil: null, status: 'credit_limited' })).toBe(5000);
  });

  it('reserves credit on confirmation, starts the term on merchant acceptance and releases it on payment', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    const reserved = await prisma.creditAccount.findUniqueOrThrow({ where: { userId: 'user_1' } });
    expect(reserved.usedAmount).toBe(4000);
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({
      status: 'open',
      amount: 4000,
      termStartedAt: null,
      dueAt: null,
      paymentTermDaysSnapshot: 30,
    });

    await settleViaVerifiedCash('order_1', 'finance_1');
    const settled = await prisma.creditAccount.findUniqueOrThrow({ where: { userId: 'user_1' } });
    expect(settled.usedAmount).toBe(0);
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ status: 'paid' });
    expect(await prisma.user.findUnique({ where: { id: 'user_1' }, select: { points: true } })).toEqual({ points: 4 });

    const startedAt = new Date('2026-07-17T00:00:00.000Z');
    seedOrder('order_accepted', 'buyer@test.com', 1000);
    await prisma.order.update({ where: { id: 'order_accepted' }, data: { status: 'confirmed' } });
    await prisma.orderStatusHistory.create({
      data: {
        orderId: 'order_accepted',
        fromStatus: 'pending',
        toStatus: 'confirmed',
        actorId: 'admin_1',
        createdAt: startedAt,
        metadata: JSON.stringify({ actorType: 'libereal_admin', action: 'accept_order', version: 2 }),
      },
    });
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_accepted', 'admin_1'));
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_accepted' } })).toMatchObject({
      termStartedAt: startedAt,
      dueAt: new Date('2026-08-16T00:00:00.000Z'),
    });
  });

  it('rejects an email-only reserve when multiple active accounts share the normalized email', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'user_2', email: 'Buyer@example.test', tier: 'Sample tier' });
    db.prepare("UPDATE User SET email = 'buyer@example.test' WHERE id = 'user_1'").run();
    seedOrder('order_ambiguous', 'BUYER@EXAMPLE.TEST', 4000, null);

    await prisma.creditAccount.createMany({ data: [
      { userId: 'user_1', baseLimit: 5000, usedAmount: 100 },
      { userId: 'user_2', baseLimit: 5000, usedAmount: 200 },
    ] });
    const error = await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_ambiguous')).catch(err => err);
    expect(error).toBeInstanceOf(AmbiguousCheckoutCustomerError);
    expect(error.response().status).toBe(409);
    expect(await prisma.accountReceivable.count()).toBe(0);
    expect(await prisma.creditTransaction.count()).toBe(0);
    expect(await prisma.creditAccount.findMany({ select: { userId: true, usedAmount: true }, orderBy: { userId: 'asc' } }))
      .toEqual([{ userId: 'user_1', usedAmount: 100 }, { userId: 'user_2', usedAmount: 200 }]);
    expect(await prisma.order.findUnique({ where: { id: 'order_ambiguous' }, select: { customerId: true } }))
      .toEqual({ customerId: null });
  });

  it('uses the explicit customer ID when duplicate normalized emails exist', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'user_2', email: 'Buyer@example.test', tier: 'Sample tier' });
    db.prepare("UPDATE User SET email = 'buyer@example.test' WHERE id = 'user_1'").run();
    seedOrder('order_explicit', 'BUYER@EXAMPLE.TEST', 4000, 'user_1');

    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_explicit'));
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_explicit' } }))
      .toMatchObject({ userId: 'user_1', amount: 4000 });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } }))
      .toMatchObject({ usedAmount: 4000 });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_2' } })).toBeNull();
  });

  it('releases occupied credit when an unshipped post-delivery order is cancelled', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    await prisma.$transaction((tx) => releaseOrderReceivableOnCancellation(tx, 'order_1', 'admin_1'));
    expect(await prisma.creditAccount.findUniqueOrThrow({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 0 });
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ status: 'cancelled' });
  });

  it('cancels only the net reservation proved for this order when the original receivable amount differs', async () => {
    seedOrder('order_1', 'buyer@test.com', 2500);
    seedOrder('order_2', 'buyer@test.com', 900);
    await prisma.$transaction(async tx => {
      await reserveOrderCredit(tx, 'order_1', 'admin_1');
      await reserveOrderCredit(tx, 'order_2', 'admin_1');
      await syncUnsettledReceivableAmount(tx, 'order_1', 2100, 'admin_1');
    });
    await prisma.accountReceivable.update({ where: { orderId: 'order_1' }, data: { amount: 3400 } });

    await prisma.$transaction(tx => releaseOrderReceivableOnCancellation(tx, 'order_1', 'admin_1'));
    await prisma.$transaction(tx => releaseOrderReceivableOnCancellation(tx, 'order_1', 'admin_1'));

    expect(await prisma.creditAccount.findUniqueOrThrow({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 900 });
    expect(await prisma.creditTransaction.findMany({ where: { type: 'release' }, select: { orderId: true, amount: true, balanceAfter: true } }))
      .toEqual([{ orderId: 'order_1', amount: -2100, balanceAfter: 900 }]);
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ status: 'cancelled', amount: 3400 });
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_2' } })).toMatchObject({ status: 'open', amount: 900 });
  });

  it('preserves the other order when an older receivable has no reservation evidence of its own', async () => {
    seedOrder('order_1', 'buyer@test.com', 200);
    seedOrder('order_2', 'buyer@test.com', 900);
    await prisma.$transaction(tx => reserveOrderCredit(tx, 'order_2', 'admin_1'));
    await prisma.accountReceivable.create({ data: { orderId: 'order_1', userId: 'user_1', confirmedAt: new Date(), amount: 200 } });

    await expect(prisma.$transaction(tx => releaseOrderReceivableOnCancellation(tx, 'order_1', 'admin_1')))
      .rejects.toThrow('CREDIT_RESERVATION_REVIEW_REQUIRED');
    expect(await prisma.creditAccount.findUniqueOrThrow({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 900 });
    expect(await prisma.creditTransaction.count({ where: { type: 'release' } })).toBe(0);
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ status: 'open' });
  });

  it('rejects orders above the available credit limit', async () => {
    seedOrder('order_1', 'buyer@test.com', 6000);
    await expect(prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1'))).rejects.toThrow('CREDIT_LIMIT_EXCEEDED');
    expect(await prisma.accountReceivable.count()).toBe(0);
  });

  it('enforces the system limit for an account in the 60-day restricted state', async () => {
    await prisma.creditAccount.create({ data: { userId: 'user_1', baseLimit: 20000, status: 'credit_limited', usedAmount: 4500 } });
    seedOrder('order_1', 'buyer@test.com', 600);
    await expect(prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1'))).rejects.toThrow('CREDIT_LIMIT_EXCEEDED');
    expect(await prisma.accountReceivable.count()).toBe(0);
  });

  it('keeps a manual limit or stop when one order is settled and only clears a system restriction that is no longer warranted', async () => {
    seedOrder('order_old', 'buyer@test.com', 2000);
    seedOrder('order_new', 'buyer@test.com', 1500);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_old', 'admin_1'));
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_new', 'admin_1'));
    const dueOld = new Date(Date.now() - 95 * 86400000);
    const dueNew = new Date(Date.now() - 70 * 86400000);
    await prisma.accountReceivable.update({ where: { orderId: 'order_old' }, data: { dueAt: dueOld, termStartedAt: dueOld } });
    await prisma.accountReceivable.update({ where: { orderId: 'order_new' }, data: { dueAt: dueNew, termStartedAt: dueNew } });
    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { status: 'overdue_hold', statusSource: 'system' } });

    await settleViaVerifiedCash('order_old', 'finance_1');
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({
      status: 'credit_limited',
      statusSource: 'system',
      usedAmount: 1500,
    });

    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { status: 'overdue_hold', statusSource: 'manual' } });
    await settleViaVerifiedCash('order_new', 'finance_1');
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({
      status: 'overdue_hold',
      statusSource: 'manual',
      usedAmount: 0,
    });
  });

  it('restores a system restriction only after no due receivable remains, and leaves a manual pause in place', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    const dueAt = new Date(Date.now() - 90 * 86400000);
    await prisma.accountReceivable.update({ where: { orderId: 'order_1' }, data: { dueAt, termStartedAt: dueAt } });
    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { status: 'credit_limited', statusSource: 'system' } });

    await settleViaVerifiedCash('order_1', 'finance_1');
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({
      status: 'active',
      statusSource: 'system',
      usedAmount: 0,
    });

    seedOrder('order_2', 'buyer@test.com', 1000);
    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { status: 'paused', statusSource: 'manual', usedAmount: 1000 } });
    const manualAr = await prisma.accountReceivable.create({
      data: {
        orderId: 'order_2',
        userId: 'user_1',
        amount: 1000,
        status: 'open',
        confirmedAt: new Date(),
        dueAt: new Date(Date.now() - 10 * 86400000),
        paymentTermDaysSnapshot: 30,
      },
    });
    await prisma.$transaction((tx) => finishCustomerReceivable(tx, manualAr, new Date(), 'finance_1'));
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({
      status: 'paused',
      statusSource: 'manual',
      usedAmount: 1000,
    });
  });

  it('does not treat a manual limit as cleared when overdue days would otherwise allow ordering', () => {
    expect(creditStatusForOverdueReceivables({
      currentStatus: 'credit_limited',
      statusSource: 'manual',
      maxOverdueDays: 10,
      hasEligibleHold: false,
    })).toBe('credit_limited');
    expect(creditStatusForOverdueReceivables({
      currentStatus: 'overdue_hold',
      statusSource: 'manual',
      maxOverdueDays: -1,
      hasEligibleHold: false,
    })).toBe('overdue_hold');
    expect(creditStatusForOverdueReceivables({
      currentStatus: 'paused',
      statusSource: 'system',
      maxOverdueDays: 120,
      hasEligibleHold: true,
    })).toBe('paused');
    expect(creditStatusForOverdueReceivables({
      currentStatus: 'credit_limited',
      statusSource: 'system',
      maxOverdueDays: -1,
      hasEligibleHold: false,
    })).toBe('active');
  });

  it('keeps later settlement on the adjusted receivable instead of the original total', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { usedAmount: 4500 } });

    await prisma.$transaction(async (tx) => {
      await syncUnsettledReceivableAmount(tx, 'order_1', 3000, 'admin_1');
      await tx.order.update({ where: { id: 'order_1' }, data: { total: 3000 } });
    });
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({
      status: 'open',
      amount: 3000,
    });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 3500 });
    expect(await prisma.creditTransaction.findFirst({ where: { orderId: 'order_1', type: 'amount_adjust' } })).toMatchObject({
      amount: -1000,
      balanceAfter: 3500,
      reason: '订单改价同步应收',
      actorId: 'admin_1',
    });

    await settleViaVerifiedCash('order_1', 'finance_1');
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 500 });
    expect(await prisma.creditTransaction.findFirst({
      where: { orderId: 'order_1', type: 'release' },
      orderBy: { createdAt: 'desc' },
    })).toMatchObject({ amount: -3000 });
    expect(await prisma.user.findUnique({ where: { id: 'user_1' }, select: { points: true } })).toEqual({ points: 3 });
  });

  it('rejects a price increase that would exceed available credit and leaves the receivable unchanged', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    await expect(prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_1', 5600, 'admin_1')))
      .rejects.toThrow('CREDIT_LIMIT_EXCEEDED');
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ amount: 4000, status: 'open' });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 4000 });
    expect(await prisma.creditTransaction.count({ where: { type: 'amount_adjust' } })).toBe(0);
  });

  it('syncs an overdue receivable without clearing the overdue status', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    await prisma.accountReceivable.update({ where: { orderId: 'order_1' }, data: { status: 'overdue' } });
    await prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_1', 5000, 'admin_1'));
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({
      status: 'overdue',
      amount: 5000,
    });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 5000 });
  });

  it('refuses to change a paid receivable and releases the adjusted amount on cancellation', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    await prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_1', 2500, 'admin_1'));
    await prisma.$transaction((tx) => releaseOrderReceivableOnCancellation(tx, 'order_1', 'admin_1'));
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 0 });
    expect(await prisma.creditTransaction.findFirst({ where: { orderId: 'order_1', type: 'release' } })).toMatchObject({ amount: -2500 });

    seedOrder('order_2', 'buyer@test.com', 1000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_2', 'admin_1'));
    await settleViaVerifiedCash('order_2', 'finance_1');
    await expect(prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_2', 800, 'admin_1')))
      .rejects.toThrow('ORDER_AMOUNT_LOCKED');
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_2' } })).toMatchObject({ status: 'paid', amount: 1000 });
  });

  it('rejects an increase on a held account and a decrease that would make occupied credit negative', async () => {
    seedOrder('order_1', 'buyer@test.com', 4000);
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'order_1', 'admin_1'));
    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { status: 'overdue_hold' } });
    await expect(prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_1', 4500, 'admin_1')))
      .rejects.toThrow('CREDIT_ACCOUNT_SUSPENDED');
    await prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_1', 3500, 'admin_1'));
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ amount: 3500, status: 'open' });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({
      usedAmount: 3500,
      status: 'overdue_hold',
    });

    await prisma.creditAccount.update({ where: { userId: 'user_1' }, data: { usedAmount: 100, status: 'active' } });
    await expect(prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'order_1', 3000, 'admin_1')))
      .rejects.toThrow('CREDIT_USED_INVALID');
    expect(await prisma.accountReceivable.findUnique({ where: { orderId: 'order_1' } })).toMatchObject({ amount: 3500 });
    expect(await prisma.creditAccount.findUnique({ where: { userId: 'user_1' } })).toMatchObject({ usedAmount: 100 });
  });

  it('credits one point per completed thousand yuan', () => {
    expect(calculateOrderPoints(999)).toBe(0);
    expect(calculateOrderPoints(1000)).toBe(1);
    expect(calculateOrderPoints(9999)).toBe(9);
  });
});
