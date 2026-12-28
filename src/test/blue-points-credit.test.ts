import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  computeBluePointsTemporaryCredit,
  creditSummaryFromUser,
  previewEffectiveCreditLimit,
} from '@/lib/credit-summary';
import {
  computeMemberCollateralCents,
  resolveBatchUsersBluePointsCredit,
  resolveGroupBluePointsLock,
  resolveUserBluePointsCredit,
} from '@/lib/blue-points-credit';
import {
  creditLimitForAccount,
  effectiveCreditLimit,
  evaluatePostDeliveryCredit,
  releaseOrderReceivableOnCancellation,
  reserveOrderCredit,
  syncUnsettledReceivableAmount,
} from '@/lib/customer-credit';
import {
  commitOrderDualWalletAllocation,
  getDualWalletBalance,
  previewDualWalletCheckout,
  reverseCashWalletPoints,
} from '@/lib/points-dual-wallet-service';
import { assertQuoteAcceptanceCredit } from '@/lib/quote-acceptance-guards';
import type { PointsTierPolicy } from '@/lib/points-tier-engine';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const TEST_POLICY: PointsTierPolicy = {
  version: 'test-bp-policy-v1',
  pointsPerYuan: 100,
  cashWalletEarnsRebate: true,
  missingCostFallback: {
    rebateRate: 0.01,
    redemptionCapRate: 0,
    badgeGroup: 'basic',
    badgeLabel: '基础积分回馈',
  },
  belowMinMarginFallback: {
    maxMarginInclusive: 0.01,
    rebateRate: 0,
    redemptionCapRate: 0,
    badgeGroup: 'none',
    badgeLabel: '不参与高返利',
  },
  tiers: [
    { id: 'T1', name: 'Tier 1', priority: 1, marginMinExclusive: 0.01, marginMaxInclusive: 0.05, rebateRate: 0.01, redemptionCapRate: 0, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T2', name: 'Tier 2', priority: 2, marginMinExclusive: 0.05, marginMaxInclusive: 0.10, rebateRate: 0.02, redemptionCapRate: 0.02, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T3', name: 'Tier 3', priority: 3, marginMinExclusive: 0.10, marginMaxInclusive: 0.15, rebateRate: 0.03, redemptionCapRate: 0.04, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T4', name: 'Tier 4', priority: 4, marginMinExclusive: 0.15, marginMaxInclusive: 0.20, rebateRate: 0.04, redemptionCapRate: 0.06, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T5', name: 'Tier 5', priority: 5, marginMinExclusive: 0.20, marginMaxInclusive: 0.28, rebateRate: 0.06, redemptionCapRate: 0.10, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T6', name: 'Tier 6', priority: 6, marginMinExclusive: 0.28, marginMaxInclusive: 0.36, rebateRate: 0.08, redemptionCapRate: 0.15, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
    { id: 'T7', name: 'Tier 7', priority: 7, marginMinExclusive: 0.36, marginMaxInclusive: 0.45, rebateRate: 0.10, redemptionCapRate: 0.20, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
    { id: 'T8', name: 'Tier 8', priority: 8, marginMinExclusive: 0.45, marginMaxInclusive: 1.0, rebateRate: 0.12, redemptionCapRate: 0.30, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
  ],
};

function seedOrder(id: string, email: string, total: number, customerId: string) {
  getTestDb().prepare(`
    INSERT INTO "Order" (id, email, customerId, subtotal, total, status, paymentMethod, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, 'pending', 'bank_transfer', 'logistics', '[]', datetime('now'), datetime('now'))
  `).run(id, email, customerId, total, total);
}

function seedProduct(id: string, price: number, costPrice: number) {
  getTestDb().prepare(`
    INSERT INTO Product (id, name, brand, catalogNumber, price, costPrice, pricingMode, stockQuantity, category, createdAt, updatedAt)
    VALUES (?, ?, 'TestBrand', ?, ?, ?, 'fixed', 100, 'Reagent', datetime('now'), datetime('now'))
  `).run(id, `Product ${id}`, `CAT-${id}`, price, costPrice);
}

function seedOrderItem(id: string, orderId: string, productId: string, unitPrice: number, quantity = 1) {
  getTestDb().prepare(`
    INSERT INTO OrderItem (id, orderId, productId, name, unitPrice, quantity, position, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))
  `).run(id, orderId, productId, `Item ${id}`, unitPrice, quantity);
}

describe('blue-points default temporary credit & collateral lock', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    clearAllTables(getTestDb());
  });

  it('computes max(personal, active group pool) and ignores pending/archived groups', () => {
    expect(computeBluePointsTemporaryCredit({ personalCashWalletCents: 0, groupCashWalletCents: 0, groupStatus: 'active' }))
      .toMatchObject({ bluePointsTemporaryLimit: 0, bluePointsCreditSource: 'none' });

    expect(computeBluePointsTemporaryCredit({ personalCashWalletCents: 12345, groupCashWalletCents: 0, groupStatus: null }))
      .toMatchObject({ bluePointsTemporaryLimit: 123.45, bluePointsCreditSource: 'personal' });

    expect(computeBluePointsTemporaryCredit({ personalCashWalletCents: 50000, groupCashWalletCents: 120000, groupStatus: 'pending' }))
      .toMatchObject({ bluePointsTemporaryLimit: 500, bluePointsCreditSource: 'personal' });

    expect(computeBluePointsTemporaryCredit({ personalCashWalletCents: 50000, groupCashWalletCents: 120000, groupStatus: 'archived' }))
      .toMatchObject({ bluePointsTemporaryLimit: 500, bluePointsCreditSource: 'personal' });

    expect(computeBluePointsTemporaryCredit({ personalCashWalletCents: 50000, groupCashWalletCents: 120000, groupStatus: 'active' }))
      .toMatchObject({ bluePointsTemporaryLimit: 1200, bluePointsCreditSource: 'group' });

    // Group pool reduced by other members' locked collateral
    expect(computeBluePointsTemporaryCredit({
      personalCashWalletCents: 50000,
      groupCashWalletCents: 120000,
      groupStatus: 'active',
      otherMembersGroupLockedCents: 90000,
    })).toMatchObject({ bluePointsTemporaryLimit: 500, bluePointsCreditSource: 'personal', groupBluePointsLimit: 300 });
  });

  it('stacks blue points independently and respects manual expiry, credit_limited ¥5,000 cap, and holds', () => {
    const now = new Date('2026-12-28T00:00:00.000Z');
    const expiredManual = {
      baseLimit: 2000,
      overrideLimit: null,
      temporaryLimit: 3000,
      temporaryUntil: new Date(now.getTime() - 1000),
      bluePointsTemporaryLimit: 10000,
      status: 'active',
    };
    expect(effectiveCreditLimit(expiredManual, now)).toBe(12000);
    expect(creditLimitForAccount(expiredManual, now)).toBe(12000);

    const limited = {
      baseLimit: 2000,
      overrideLimit: null,
      temporaryLimit: 0,
      temporaryUntil: null,
      bluePointsTemporaryLimit: 10000,
      status: 'credit_limited',
    };
    expect(creditLimitForAccount(limited, now)).toBe(5000);

    expect(previewEffectiveCreditLimit(2000, {
      creditOverride: '',
      temporaryLimit: '1000',
      temporaryUntil: '2027-01-31',
      creditStatus: 'active',
      bluePointsTemporaryLimit: 10000,
    }, now)).toBe(13000);

    expect(previewEffectiveCreditLimit(2000, {
      creditOverride: '',
      temporaryLimit: '1000',
      temporaryUntil: '2027-01-31',
      creditStatus: 'credit_limited',
      bluePointsTemporaryLimit: 10000,
    }, now)).toBe(5000);

    const summary = creditSummaryFromUser({
      tier: 'standard',
      creditAccount: {
        baseLimit: 2000,
        overrideLimit: null,
        temporaryLimit: 0,
        temporaryUntil: null,
        usedAmount: 1000,
        status: 'active',
        paymentTermDays: 30,
      },
      bluePointsTemporaryLimit: 4000,
      bluePointsCreditSource: 'personal',
    }, now);
    expect(summary).toMatchObject({
      effectiveLimit: 6000,
      availableAmount: 5000,
      bluePointsTemporaryLimit: 4000,
      bluePointsCreditSource: 'personal',
    });
  });

  it('prevents multi-member leverage amplification on a shared active research group pool', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'u-a', email: 'a@test.com', tier: 'standard' });
    seedUser(db, { id: 'u-b', email: 'b@test.com', tier: 'standard' });
    await prisma.creditAccount.create({ data: { userId: 'u-a', baseLimit: 5000 } });
    await prisma.creditAccount.create({ data: { userId: 'u-b', baseLimit: 5000 } });
    await prisma.researchGroup.create({
      data: {
        id: 'grp-1',
        name: '共享课题组',
        status: 'active',
        locked: true,
        cashWalletCents: 1_000_000, // ¥10,000
        members: {
          create: [
            { userId: 'u-a', role: 'owner' },
            { userId: 'u-b', role: 'member' },
          ],
        },
      },
    });

    // Member A reserves ¥12,000 (uses ¥5,000 permanent + ¥7,000 group pool)
    seedOrder('ord-a1', 'a@test.com', 12000, 'u-a');
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-a1', 'admin-1'));

    // Member B should only see ¥3,000 remaining group pool (¥5,000 perm + ¥3,000 group = ¥8,000 total)
    const bpB = await resolveUserBluePointsCredit(prisma, 'u-b');
    expect(bpB.bluePointsTemporaryLimit).toBe(3000);
    expect(bpB.bluePointsCreditSource).toBe('group');
    expect(bpB.otherMembersGroupLockedCents).toBe(700000);

    const evalBOver = await evaluatePostDeliveryCredit(prisma, {
      userId: 'u-b',
      email: 'b@test.com',
      paymentMethod: 'bank_transfer',
      total: 8001,
    });
    expect(evalBOver.applicable && evalBOver.exceedsLimit).toBe(true);
    expect(evalBOver.applicable && evalBOver.shortfall).toBe(1);

    // Member B can reserve ¥8,000 (uses ¥5,000 perm + remaining ¥3,000 group = full ¥10,000 group pool locked)
    seedOrder('ord-b1', 'b@test.com', 8000, 'u-b');
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-b1', 'admin-1'));

    const batch = await resolveBatchUsersBluePointsCredit(prisma, ['u-a', 'u-b']);
    expect(batch.get('u-a')?.groupLockedCents).toBe(1_000_000);
    expect(batch.get('u-b')?.spendableGroupCashWalletCents).toBe(0);

    // Even a ¥1 order by B now fails
    seedOrder('ord-b2', 'b@test.com', 1, 'u-b');
    await expect(prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-b2', 'admin-1')))
      .rejects.toThrow('CREDIT_LIMIT_EXCEEDED');
  });

  it('locks personal/group blue points used as collateral against spend and reverse, and releases on cancel', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'u-lock', email: 'lock@test.com', tier: 'standard' });
    await prisma.user.update({ where: { id: 'u-lock' }, data: { cashWalletCents: 1_000_000 } }); // ¥10,000
    await prisma.creditAccount.create({ data: { userId: 'u-lock', baseLimit: 5000 } });

    seedOrder('ord-credit', 'lock@test.com', 12000, 'u-lock');
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-credit', 'admin-1'));

    // ¥7,000 locked, ¥3,000 spendable
    const bal = await getDualWalletBalance(prisma, 'u-lock');
    expect(bal?.personal.lockedCashWalletCents).toBe(700_000);
    expect(bal?.personal.spendableCashWalletCents).toBe(300_000);

    // Reversing ¥3,001 must fail
    const revFail = await prisma.$transaction((tx) => reverseCashWalletPoints(tx, {
      targetType: 'personal',
      userId: 'u-lock',
      amountCents: 300_100,
      reason: '测试冲红超限',
    }));
    expect(revFail.ok).toBe(false);
    if (!revFail.ok) expect(revFail.error).toContain('3,000.00');

    // Checkout preview caps blue points at spendable ¥3,000
    seedProduct('p-1', 5000, 3000);
    const preview = await previewDualWalletCheckout(prisma, {
      userId: 'u-lock',
      policy: TEST_POLICY,
      lines: [{ lineId: 'L0', productId: 'p-1', quantity: 1, linePayableCents: 500_000 }],
      requestedRebatePoints: 0,
      requestedCashWalletCents: 500_000,
      walletSource: 'personal',
    });
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.allocation.totals.cashWalletCentsUsed).toBe(300_000);
    }

    // Direct commit trying to deduct ¥4,000 (> ¥3,000 spendable) must be rejected
    seedOrder('ord-spend', 'lock@test.com', 5000, 'u-lock');
    seedOrderItem('oi-spend', 'ord-spend', 'p-1', 5000);
    const commitBlocked = await prisma.$transaction((tx) => commitOrderDualWalletAllocation(tx, {
      orderId: 'ord-spend',
      userId: 'u-lock',
      allocation: {
        policyVersion: 'v-test',
        walletSource: 'personal',
        lines: [],
        storefrontBadges: [],
        totals: {
          linePayableCents: 500_000,
          maxOrderRebateRedeemPoints: 0,
          redeemedRebatePoints: 0,
          personalRebatePointsUsed: 0,
          groupRebatePointsUsed: 0,
          cashWalletCentsUsed: 400_000,
          personalCashWalletCentsUsed: 400_000,
          groupCashWalletCentsUsed: 0,
          externalCashPaidCents: 100_000,
          earnedRebatePoints: 0,
        },
      },
      lineIdToOrderItemId: new Map([['L0', 'oi-spend']]),
    }));
    expect(commitBlocked.ok).toBe(false);

    // Cancelling the credit order releases collateral back to full ¥10,000 spendable
    await prisma.$transaction((tx) => releaseOrderReceivableOnCancellation(tx, 'ord-credit', 'admin-1'));
    const balAfter = await getDualWalletBalance(prisma, 'u-lock');
    expect(balAfter?.personal.lockedCashWalletCents).toBe(0);
    expect(balAfter?.personal.spendableCashWalletCents).toBe(1_000_000);

    // Reversing ¥3,001 now succeeds
    const revOk = await prisma.$transaction((tx) => reverseCashWalletPoints(tx, {
      targetType: 'personal',
      userId: 'u-lock',
      amountCents: 300_100,
      reason: '结清后正常冲红',
    }));
    expect(revOk).toEqual({ ok: true, oldBalanceCents: 1_000_000, newBalanceCents: 699_900 });
  });

  it('prevents double-counting pending blue points deduction in quote acceptance & receivable sync, and handles uncreated accounts', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'u-new', email: 'new@test.com', tier: 'standard' });
    await prisma.user.update({ where: { id: 'u-new' }, data: { cashWalletCents: 1_000_000 } }); // ¥10,000, no CreditAccount row

    // Without pending deduction: ¥10,000 passes (tier 0 + ¥10,000 blue)
    await expect(prisma.$transaction((tx) => assertQuoteAcceptanceCredit(tx, {
      userId: 'u-new',
      email: 'new@test.com',
      paymentMethod: 'bank_transfer',
      total: 10000,
    }))).resolves.toBeUndefined();

    // With ¥4,000 pending blue deduction on same order, remaining blue limit is ¥6,000 -> ¥6,001 rejected
    await expect(prisma.$transaction((tx) => assertQuoteAcceptanceCredit(tx, {
      userId: 'u-new',
      email: 'new@test.com',
      paymentMethod: 'bank_transfer',
      total: 6001,
      pendingCashWalletDeduction: { personalCents: 400_000 },
    }))).rejects.toThrow('CREDIT_LIMIT_EXCEEDED');

    // Receivable increase sync honors blue points limit
    seedOrder('ord-sync', 'new@test.com', 5000, 'u-new');
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-sync', 'admin-1'));
    await prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'ord-sync', 9000, 'admin-1'));
    await expect(prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'ord-sync', 9000, 'admin-1', {
      pendingCashWalletDeduction: { personalCents: 200_000 },
    }))).resolves.toMatchObject({ adjusted: false });
    await expect(prisma.$transaction((tx) => syncUnsettledReceivableAmount(tx, 'ord-sync', 9500, 'admin-1', {
      pendingCashWalletDeduction: { personalCents: 200_000 },
    }))).rejects.toThrow('CREDIT_LIMIT_EXCEEDED');
  });

  it('tracks backing shift cleanly when member has both personal and group blue points and checks group lock helper', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'u-dual', email: 'dual@test.com', tier: 'standard' });
    await prisma.user.update({ where: { id: 'u-dual' }, data: { cashWalletCents: 1_000_000 } });
    await prisma.creditAccount.create({ data: { userId: 'u-dual', baseLimit: 0, usedAmount: 8000 } });
    await prisma.researchGroup.create({
      data: {
        id: 'grp-dual',
        name: '双池课题组',
        status: 'active',
        locked: true,
        cashWalletCents: 1_000_000,
        members: { create: [{ userId: 'u-dual', role: 'owner' }] },
      },
    });

    // Personal covers ¥8,000, so groupBackedCents = 0 and group pool covers fallback -> personalLocked = 0
    expect(computeMemberCollateralCents({
      usedCents: 800_000,
      permanentAndManualCents: 0,
      personalCashWalletCents: 1_000_000,
    })).toEqual({ blueBackedCents: 800_000, groupBackedCents: 0 });
    const state1 = await resolveUserBluePointsCredit(prisma, 'u-dual');
    expect(state1.personalLockedCents).toBe(0);
    expect(state1.groupLockedCents).toBe(0);

    // After spending personal ¥5,000 down to ¥5,000, backing shifts to group pool and locks ¥8,000 of group
    await prisma.user.update({ where: { id: 'u-dual' }, data: { cashWalletCents: 500_000 } });
    const groupLock = await resolveGroupBluePointsLock(prisma, 'grp-dual');
    expect(groupLock?.totalLockedCents).toBe(800_000);
    expect(groupLock?.spendableCents).toBe(200_000);
  });

  it('blocks paused/overdue_hold accounts even with ample blue points', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'u-hold', email: 'hold@test.com', tier: 'standard' });
    await prisma.user.update({ where: { id: 'u-hold' }, data: { cashWalletCents: 5_000_000 } });
    await prisma.creditAccount.create({ data: { userId: 'u-hold', baseLimit: 5000, status: 'overdue_hold' } });

    seedOrder('ord-hold', 'hold@test.com', 100, 'u-hold');
    await expect(prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-hold', 'admin-1')))
      .rejects.toThrow('CREDIT_ACCOUNT_SUSPENDED');
  });

  it('guards group blue-points reverse and tracks purchase creditLimitTerms compatibility', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'u-ga', email: 'ga@test.com', tier: 'standard' });
    await prisma.creditAccount.create({ data: { userId: 'u-ga', baseLimit: 5000 } });
    await prisma.researchGroup.create({
      data: {
        id: 'grp-rev',
        name: '冲红拦截组',
        status: 'active',
        locked: true,
        cashWalletCents: 1_000_000,
        members: { create: [{ userId: 'u-ga', role: 'owner' }] },
      },
    });
    seedOrder('ord-ga', 'ga@test.com', 11000, 'u-ga');
    await prisma.$transaction((tx) => reserveOrderCredit(tx, 'ord-ga', 'admin-1'));

    // ¥6,000 locked by u-ga, only ¥4,000 reversible
    const blockedRev = await prisma.$transaction((tx) => reverseCashWalletPoints(tx, {
      targetType: 'group',
      groupId: 'grp-rev',
      amountCents: 400_100,
      reason: '超锁冲红',
    }));
    expect(blockedRev.ok).toBe(false);
    if (!blockedRev.ok) expect(blockedRev.error).toContain('4,000.00');

    const okRev = await prisma.$transaction((tx) => reverseCashWalletPoints(tx, {
      targetType: 'group',
      groupId: 'grp-rev',
      amountCents: 400_000,
      reason: '允许部分冲红',
    }));
    expect(okRev).toEqual({ ok: true, oldBalanceCents: 1_000_000, newBalanceCents: 600_000 });

    const { creditLimitTerms } = await import('@/lib/purchase-credit-history');
    expect(creditLimitTerms({
      baseLimit: 5000,
      overrideLimit: null,
      temporaryLimit: 0,
      temporaryUntil: null,
      status: 'active',
    })).not.toHaveProperty('bluePointsTemporaryLimit');
    expect(creditLimitTerms({
      baseLimit: 5000,
      overrideLimit: null,
      temporaryLimit: 0,
      temporaryUntil: null,
      status: 'active',
      bluePointsTemporaryLimit: 6000,
    })).toMatchObject({ baseLimit: 5000, bluePointsTemporaryLimit: 6000 });
  });
});
