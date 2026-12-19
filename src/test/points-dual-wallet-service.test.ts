import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { PointsTierPolicy } from '@/lib/points-tier-engine';
import {
  commitOrderDualWalletAllocation,
  creditOrderPendingRebatePoints,
  getDualWalletBalance,
  previewDualWalletCheckout,
  reverseOrderLineDualWalletOnReturn,
  settlePendingRebatePoints,
  topupCashWallet,
} from '@/lib/points-dual-wallet-service';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

/**
 * Purely synthetic policy for DB integration testing of dual-wallet ledger & T1-T8 snapshots.
 */
const TEST_POLICY: PointsTierPolicy = {
  version: 'test-service-policy-v1',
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

describe('points-dual-wallet-service (SQLite integration)', () => {
  beforeAll(() => {
    getTestDb();
  });

  beforeEach(() => {
    clearAllTables(getTestDb());
    seedUser(getTestDb(), { id: 'u1', email: 'buyer@synthetic.test', name: 'Test Buyer' });
  });

  afterAll(() => {
    closeTestDb();
  });

  async function seedActiveGroup(args: {
    groupId: string;
    userId?: string;
    status?: string;
    rebatePoints?: number;
    cashWalletCents?: number;
  }) {
    await prisma.researchGroup.create({
      data: {
        id: args.groupId,
        name: `Synthetic Group ${args.groupId}`,
        status: args.status ?? 'active',
        rebatePoints: args.rebatePoints ?? 0,
        cashWalletCents: args.cashWalletCents ?? 0,
      },
    });
    if (args.userId) {
      await prisma.researchGroupMember.create({
        data: {
          groupId: args.groupId,
          userId: args.userId,
          role: 'pi',
        },
      });
    }
  }

  it('credits personal and active group prepaid cash wallets with walletType=cash_wallet and expiresAt=null', async () => {
    await seedActiveGroup({ groupId: 'g-active', userId: 'u1' });
    await seedActiveGroup({ groupId: 'g-pending', status: 'pending' });

    const res = await prisma.$transaction(async (tx) => {
      const invalid = await topupCashWallet(tx, {
        userId: 'u1',
        targetType: 'personal',
        amountCents: 0,
      });
      const inactiveGroup = await topupCashWallet(tx, {
        userId: 'u1',
        targetType: 'group',
        groupId: 'g-pending',
        amountCents: 1000,
      });
      const personal = await topupCashWallet(tx, {
        userId: 'u1',
        targetType: 'personal',
        amountCents: 50000,
        relatedId: 'topup-1',
      });
      const group = await topupCashWallet(tx, {
        userId: 'u1',
        targetType: 'group',
        groupId: 'g-active',
        amountCents: 80000,
        relatedId: 'topup-2',
      });
      const balance = await getDualWalletBalance(tx, 'u1');
      return { invalid, inactiveGroup, personal, group, balance };
    });

    expect(res.invalid.ok).toBe(false);
    expect(res.inactiveGroup.ok).toBe(false);
    expect(res.personal).toEqual({ ok: true, balanceCents: 50000 });
    expect(res.group).toEqual({ ok: true, balanceCents: 80000 });
    expect(res.balance?.personal.cashWalletCents).toBe(50000);
    expect(res.balance?.group).toMatchObject({ id: 'g-active', cashWalletCents: 80000, usable: true });

    const pLog = await prisma.pointsLog.findFirstOrThrow({ where: { relatedId: 'topup-1' } });
    expect(pLog.walletType).toBe('cash_wallet');
    expect(pLog.expiresAt).toBeNull();
    expect(pLog.delta).toBe(50000);

    const gLog = await prisma.groupPointsLog.findFirstOrThrow({ where: { relatedId: 'topup-2' } });
    expect(gLog.walletType).toBe('cash_wallet');
    expect(gLog.expiresAt).toBeNull();
    expect(gLog.delta).toBe(80000);
  });

  it('resolves DB Product/Variant VAT-excluded cost, enforces variant checks, and supports same-price fallback', async () => {
    const pVatExcluded = await prisma.product.create({
      data: {
        id: 'prod-vat',
        name: 'Synthetic Reagent VAT Excluded',
        catalogNumber: 'SYN-VAT-1',
        brand: 'Synthetic Brand',
        price: 100,
        costPrice: 50,
        costTaxBasis: 'excluded',
        costVatRate: 0.13,
      },
    });
    const pParent = await prisma.product.create({
      data: {
        id: 'prod-parent',
        name: 'Synthetic Kit Parent',
        catalogNumber: 'SYN-PARENT-1',
        brand: 'Synthetic Brand',
        price: 200,
        costPrice: 100,
        costTaxBasis: 'included',
      },
    });
    const vNoCost = await prisma.productVariant.create({
      data: {
        id: 'var-no-cost',
        productId: pParent.id,
        catalogNumber: 'SYN-VAR-SAME',
        spec: '100 tests',
        price: 200,
        baseQuantity: 1,
        costPrice: null,
      },
    });
    const vForeign = await prisma.productVariant.create({
      data: {
        id: 'var-foreign',
        productId: pVatExcluded.id,
        catalogNumber: 'SYN-VAR-FOREIGN',
        spec: '50 ml',
        price: 100,
        costPrice: 50,
      },
    });

    const strictPreview = await prisma.$transaction((tx) =>
      previewDualWalletCheckout(tx, {
        userId: 'u1',
        policy: TEST_POLICY,
        lines: [
          { lineId: 'L_VAT', productId: pVatExcluded.id, quantity: 1, linePayableCents: 10000 },
          { lineId: 'L_VAR', productId: pParent.id, variantId: vNoCost.id, quantity: 1, linePayableCents: 20000 },
        ],
        requestedRebatePoints: 0,
        allowSamePriceParentFallback: false,
      }),
    );

    expect(strictPreview.ok).toBe(true);
    if (strictPreview.ok) {
      // 5000 * 1.13 = 5650 cents -> margin (10000 - 5650)/10000 = 43.50% -> T7
      expect(strictPreview.allocation.lines[0].resolvedUnitCostCents).toBe(5650);
      expect(strictPreview.allocation.lines[0].tier).toBe('T7');
      // Missing variant cost fails closed unless allowSamePriceParentFallback is enabled
      expect(strictPreview.allocation.lines[1].resolvedUnitCostCents).toBeNull();
      expect(strictPreview.allocation.lines[1].tier).toBe('DATA_MISSING_COST');
    }

    const fallbackPreview = await prisma.$transaction((tx) =>
      previewDualWalletCheckout(tx, {
        userId: 'u1',
        policy: TEST_POLICY,
        lines: [{ lineId: 'L_VAR', productId: pParent.id, variantId: vNoCost.id, quantity: 1, linePayableCents: 20000 }],
        requestedRebatePoints: 0,
        allowSamePriceParentFallback: true,
      }),
    );
    expect(fallbackPreview.ok).toBe(true);
    if (fallbackPreview.ok) {
      expect(fallbackPreview.allocation.lines[0].resolvedUnitCostCents).toBe(10000);
      expect(fallbackPreview.allocation.lines[0].tier).toBe('T8'); // 50% margin
    }

    await expect(
      prisma.$transaction((tx) =>
        previewDualWalletCheckout(tx, {
          userId: 'u1',
          policy: TEST_POLICY,
          lines: [{ lineId: 'L_BAD', productId: pParent.id, variantId: vForeign.id, quantity: 1, linePayableCents: 10000 }],
          requestedRebatePoints: 0,
        }),
      ),
    ).rejects.toThrow('VARIANT_PRODUCT_MISMATCH:L_BAD');
  });

  it('commits dual-wallet checkout, prevents duplicate commit, credits pending rebate, and settles after clawbacks', async () => {
    await prisma.user.update({
      where: { id: 'u1' },
      data: { rebatePoints: 15000, cashWalletCents: 50000 },
    });
    await seedActiveGroup({
      groupId: 'g-1',
      userId: 'u1',
      rebatePoints: 30000,
      cashWalletCents: 30000,
    });

    const pT2 = await prisma.product.create({
      data: { id: 'p-t2', name: 'Synthetic Staple T2', catalogNumber: 'SYN-T2', brand: 'Synthetic', price: 1000, costPrice: 920 },
    });
    const pT7 = await prisma.product.create({
      data: { id: 'p-t7', name: 'Synthetic High T7', catalogNumber: 'SYN-T7', brand: 'Synthetic', price: 1000, costPrice: 600 },
    });

    const personalPreview = await prisma.$transaction((tx) =>
      previewDualWalletCheckout(tx, {
        userId: 'u1',
        policy: TEST_POLICY,
        walletSource: 'personal',
        lines: [
          { lineId: 'L_T2', productId: pT2.id, quantity: 1, linePayableCents: 100000 }, // 8% T2, cap 2000
          { lineId: 'L_T7', productId: pT7.id, quantity: 1, linePayableCents: 100000 }, // 40% T7, cap 20000
        ],
        requestedRebatePoints: 25000, // caps at personal 15000 (never draws group)
        requestedCashWalletCents: 60000, // caps at personal 50000 (never draws group)
      }),
    );
    expect(personalPreview.ok).toBe(true);
    if (personalPreview.ok) {
      expect(personalPreview.groupId).toBeNull();
      expect(personalPreview.allocation.totals).toEqual({
        linePayableCents: 200000,
        maxOrderRebateRedeemPoints: 22000,
        redeemedRebatePoints: 15000,
        personalRebatePointsUsed: 15000,
        groupRebatePointsUsed: 0,
        cashWalletCentsUsed: 50000,
        personalCashWalletCentsUsed: 50000,
        groupCashWalletCentsUsed: 0,
        externalCashPaidCents: 135000,
        earnedRebatePoints: 10500,
      });
    }

    const preview = await prisma.$transaction((tx) =>
      previewDualWalletCheckout(tx, {
        userId: 'u1',
        policy: TEST_POLICY,
        walletSource: 'group',
        lines: [
          { lineId: 'L_T2', productId: pT2.id, quantity: 1, linePayableCents: 100000 }, // 8% T2, cap 2000
          { lineId: 'L_T7', productId: pT7.id, quantity: 1, linePayableCents: 100000 }, // 40% T7, cap 20000
        ],
        requestedRebatePoints: 25000, // caps at order max 22000 from group
        requestedCashWalletCents: 60000, // caps at group balance 30000
      }),
    );
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    expect(preview.allocation.totals).toEqual({
      linePayableCents: 200000,
      maxOrderRebateRedeemPoints: 22000,
      redeemedRebatePoints: 22000,
      personalRebatePointsUsed: 0,
      groupRebatePointsUsed: 22000,
      cashWalletCentsUsed: 30000,
      personalCashWalletCentsUsed: 0,
      groupCashWalletCentsUsed: 30000,
      externalCashPaidCents: 148000,
      earnedRebatePoints: 9960, // L_T7: (100000-20000)*10% = 8000; L_T2: (100000-2000)*2% = 1960
    });

    const order = await prisma.order.create({
      data: {
        id: 'ord-1',
        customerId: 'u1',
        email: 'buyer@synthetic.test',
        subtotal: 2000,
        total: 1480,
        status: 'confirmed',
        orderItems: {
          create: [
            { id: 'oi-t2', productId: pT2.id, catalogNumber: 'SYN-T2', name: 'Synthetic Staple T2', position: 0, quantity: 1, unitPrice: 1000 },
            { id: 'oi-t7', productId: pT7.id, catalogNumber: 'SYN-T7', name: 'Synthetic High T7', position: 1, quantity: 1, unitPrice: 1000 },
          ],
        },
      },
    });
    const mapping = new Map([
      ['L_T2', 'oi-t2'],
      ['L_T7', 'oi-t7'],
    ]);

    const commit1 = await prisma.$transaction((tx) =>
      commitOrderDualWalletAllocation(tx, {
        orderId: order.id,
        userId: 'u1',
        groupId: preview.groupId,
        allocation: preview.allocation,
        lineIdToOrderItemId: mapping,
      }),
    );
    expect(commit1).toEqual({ ok: true });

    // Duplicate commit must fail idempotently without deducting twice
    const commit2 = await prisma.$transaction((tx) =>
      commitOrderDualWalletAllocation(tx, {
        orderId: order.id,
        userId: 'u1',
        groupId: preview.groupId,
        allocation: preview.allocation,
        lineIdToOrderItemId: mapping,
      }),
    );
    expect(commit2.ok).toBe(false);

    const credit1 = await prisma.$transaction((tx) => creditOrderPendingRebatePoints(tx, { orderId: order.id, userId: 'u1' }));
    const credit2 = await prisma.$transaction((tx) => creditOrderPendingRebatePoints(tx, { orderId: order.id, userId: 'u1' }));
    expect(credit1).toEqual({ creditedPoints: 9960 });
    expect(credit2).toEqual({ creditedPoints: 0 });

    // Partial return of L_T2 before settlement claws back 1960 pending rebate and refunds 2000 redeemed rebate (to group)
    const retT2 = await prisma.$transaction((tx) =>
      reverseOrderLineDualWalletOnReturn(tx, { orderId: order.id, orderItemId: 'oi-t2', returnQuantity: 1 }),
    );
    expect(retT2.ok).toBe(true);
    if (retT2.ok) {
      expect(retT2.reversal.clawbackEarnedRebatePoints).toBe(1960);
      expect(retT2.reversal.clawbackFromPendingPoints).toBe(1960);
      expect(retT2.reversal.refundRedeemedRebatePoints).toBe(2000);
    }

    const expiry = new Date('2027-12-31T15:59:59.000Z');
    const settle1 = await prisma.$transaction((tx) =>
      settlePendingRebatePoints(tx, { orderId: order.id, userId: 'u1', expiresAt: expiry }),
    );
    const settle2 = await prisma.$transaction((tx) =>
      settlePendingRebatePoints(tx, { orderId: order.id, userId: 'u1', expiresAt: expiry }),
    );
    expect(settle1).toEqual({ settledPoints: 8000 }); // 9960 earned - 1960 clawed back
    expect(settle2).toEqual({ settledPoints: 0 });

    const settledLog = await prisma.pointsLog.findFirstOrThrow({
      where: { relatedId: order.id, type: 'order_rebate_settled' },
    });
    expect(settledLog.delta).toBe(8000);
    expect(settledLog.expiresAt?.toISOString()).toBe(expiry.toISOString());

    const retT7 = await prisma.$transaction((tx) =>
      reverseOrderLineDualWalletOnReturn(tx, { orderId: order.id, orderItemId: 'oi-t7', returnQuantity: 1 }),
    );
    expect(retT7.ok).toBe(true);
    if (retT7.ok) {
      expect(retT7.reversal.refundRedeemedRebatePoints).toBe(20000);
      expect(retT7.reversal.refundCashWalletCents).toBe(30000);
    }

    // Returning both lines must conserve original personal & group totals exactly without cross-wallet leakage
    const finalOrder = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(finalOrder.rebatePointsRefunded).toBe(22000);
    expect(finalOrder.cashWalletCentsRefunded).toBe(30000);
    expect(finalOrder.rebatePointsClawedBack).toBe(9960);

    const finalBal = await prisma.$transaction((tx) => getDualWalletBalance(tx, 'u1'));
    expect(finalBal?.personal.rebatePoints).toBe(15000);
    expect(finalBal?.personal.pendingRebatePoints).toBe(0);
    expect(finalBal?.personal.cashWalletCents).toBe(50000);
    expect(finalBal?.group?.rebatePoints).toBe(30000);
    expect(finalBal?.group?.cashWalletCents).toBe(30000);
  });

  it('rejects mixed personal + group allocation on commit and conserves group balances across multi-line returns', async () => {
    await prisma.user.update({
      where: { id: 'u1' },
      data: { rebatePoints: 100, cashWalletCents: 100 },
    });
    await seedActiveGroup({
      groupId: 'g-split',
      userId: 'u1',
      rebatePoints: 2,
      cashWalletCents: 2,
    });

    const order = await prisma.order.create({
      data: {
        id: 'ord-split',
        customerId: 'u1',
        email: 'buyer@synthetic.test',
        subtotal: 600,
        total: 599.96,
        status: 'confirmed',
        orderItems: {
          create: [
            { id: 'oi-s1', catalogNumber: 'SYN-S1', name: 'Line 1', position: 0, quantity: 3, unitPrice: 100 },
            { id: 'oi-s2', catalogNumber: 'SYN-S2', name: 'Line 2', position: 1, quantity: 1, unitPrice: 300 },
          ],
        },
      },
    });

    const makeLine = (lineId: string, quantity: number, earnedRebatePoints: number) => ({
      lineId,
      quantity,
      linePayableCents: 30000,
      resolvedUnitCostCents: 18000,
      promoGroupId: null,
      tier: 'T7' as const,
      priority: 7,
      realTimeMarginBps: 4000,
      rebateRate: 0.1,
      redemptionCapRate: 0.2,
      maxRebateRedeemPoints: 6000,
      badgeGroup: 'vip' as const,
      badgeLabel: '尊享高返 / 积分畅抵',
      redeemedRebatePoints: 1,
      cashWalletCentsAllocated: 1,
      externalCashPaidCents: 29998,
      rebateBasisCents: 29999,
      earnedRebatePoints,
    });

    const mixedAlloc = {
      policyVersion: TEST_POLICY.version,
      walletSource: 'personal' as const,
      lines: [makeLine('S1', 3, 2999), makeLine('S2', 1, 3000)],
      storefrontBadges: [],
      totals: {
        linePayableCents: 60000,
        maxOrderRebateRedeemPoints: 12000,
        redeemedRebatePoints: 2,
        personalRebatePointsUsed: 1,
        groupRebatePointsUsed: 1,
        cashWalletCentsUsed: 2,
        personalCashWalletCentsUsed: 1,
        groupCashWalletCentsUsed: 1,
        externalCashPaidCents: 59996,
        earnedRebatePoints: 5999,
      },
    };

    const rejectedMixed = await prisma.$transaction((tx) =>
      commitOrderDualWalletAllocation(tx, {
        orderId: order.id,
        userId: 'u1',
        groupId: 'g-split',
        allocation: mixedAlloc,
        lineIdToOrderItemId: new Map([
          ['S1', 'oi-s1'],
          ['S2', 'oi-s2'],
        ]),
      }),
    );
    expect(rejectedMixed).toEqual({ ok: false, error: '个人积分与课题组积分不可混用' });

    const groupAlloc = {
      policyVersion: TEST_POLICY.version,
      walletSource: 'group' as const,
      lines: [makeLine('S1', 3, 2999), makeLine('S2', 1, 3000)],
      storefrontBadges: [],
      totals: {
        linePayableCents: 60000,
        maxOrderRebateRedeemPoints: 12000,
        redeemedRebatePoints: 2,
        personalRebatePointsUsed: 0,
        groupRebatePointsUsed: 2,
        cashWalletCentsUsed: 2,
        personalCashWalletCentsUsed: 0,
        groupCashWalletCentsUsed: 2,
        externalCashPaidCents: 59996,
        earnedRebatePoints: 5999,
      },
    };

    const commit = await prisma.$transaction((tx) =>
      commitOrderDualWalletAllocation(tx, {
        orderId: order.id,
        userId: 'u1',
        groupId: 'g-split',
        allocation: groupAlloc,
        lineIdToOrderItemId: new Map([
          ['S1', 'oi-s1'],
          ['S2', 'oi-s2'],
        ]),
      }),
    );
    expect(commit).toEqual({ ok: true });

    await prisma.$transaction((tx) => creditOrderPendingRebatePoints(tx, { orderId: order.id, userId: 'u1' }));
    await prisma.$transaction((tx) =>
      settlePendingRebatePoints(tx, {
        orderId: order.id,
        userId: 'u1',
        expiresAt: new Date('2027-12-31T15:59:59.000Z'),
      }),
    );

    // 3-step cumulative return of oi-s1 (qty = 3 -> 1 + 1 + 1), then verify over-return rejected
    for (let step = 0; step < 3; step += 1) {
      const r = await prisma.$transaction((tx) =>
        reverseOrderLineDualWalletOnReturn(tx, { orderId: order.id, orderItemId: 'oi-s1', returnQuantity: 1 }),
      );
      expect(r.ok).toBe(true);
    }
    const overReturn = await prisma.$transaction((tx) =>
      reverseOrderLineDualWalletOnReturn(tx, { orderId: order.id, orderItemId: 'oi-s1', returnQuantity: 1 }),
    );
    expect(overReturn.ok).toBe(false);

    // Simulate user having spent most spendable rebate points before returning oi-s2:
    // leaving 500 spendable pts -> remaining 2500 clawback offsets external cash refund.
    await prisma.user.update({ where: { id: 'u1' }, data: { rebatePoints: 500 } });

    const rS2 = await prisma.$transaction((tx) =>
      reverseOrderLineDualWalletOnReturn(tx, { orderId: order.id, orderItemId: 'oi-s2', returnQuantity: 1 }),
    );
    expect(rS2.ok).toBe(true);
    if (rS2.ok) {
      expect(rS2.reversal.clawbackEarnedRebatePoints).toBe(3000);
      expect(rS2.reversal.clawbackFromSpendablePoints).toBe(500);
      expect(rS2.reversal.clawbackShortfallPoints).toBe(2500);
      expect(rS2.reversal.clawbackShortfallCashOffsetCents).toBe(2500);
      expect(rS2.reversal.netExternalCashRefundCents).toBe(29998 - 2500);
    }

    // Group must receive back its exact 2 rebate points and 2 cash wallet cents; personal stays untouched
    const grp = await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'g-split' } });
    expect(grp.rebatePoints).toBe(2);
    expect(grp.cashWalletCents).toBe(2);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: 'u1' } });
    expect(user.cashWalletCents).toBe(100);
  });
});
