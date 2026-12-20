import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PUBLIC_POINTS_TIER_POLICY,
  allocateDualWalletCheckout,
  calculateEstimatedRebatePoints,
  calculateLinePartialReturnReversal,
  classifyRealTimeMargin,
  evaluateCartMarginTiers,
  resolveTaxInclusiveUnitCostCents,
  toCustomerGreenTierLabel,
  toStorefrontPointsBadge,
  validatePointsTierPolicy,
  type CheckoutTierLineInput,
  type PointsTierPolicy,
} from '@/lib/points-tier-engine';

/**
 * Purely synthetic test policy (non-commercial rates) used in Public CI
 * to exercise tier boundaries, fallbacks, cash wallet modes, and T8 split logic.
 */
const SYNTHETIC_POLICY: PointsTierPolicy = {
  version: 'synthetic-test-v1',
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
    {
      id: 'T1',
      name: 'Tier 1',
      priority: 1,
      marginMinExclusive: 0.01,
      marginMaxInclusive: 0.05,
      rebateRate: 0.01,
      redemptionCapRate: 0,
      badgeGroup: 'basic',
      badgeLabel: '基础积分回馈',
    },
    {
      id: 'T2',
      name: 'Tier 2',
      priority: 2,
      marginMinExclusive: 0.05,
      marginMaxInclusive: 0.10,
      rebateRate: 0.02,
      redemptionCapRate: 0.02,
      badgeGroup: 'basic',
      badgeLabel: '基础积分回馈',
    },
    {
      id: 'T3',
      name: 'Tier 3',
      priority: 3,
      marginMinExclusive: 0.10,
      marginMaxInclusive: 0.15,
      rebateRate: 0.03,
      redemptionCapRate: 0.04,
      badgeGroup: 'basic',
      badgeLabel: '基础积分回馈',
    },
    {
      id: 'T4',
      name: 'Tier 4',
      priority: 4,
      marginMinExclusive: 0.15,
      marginMaxInclusive: 0.20,
      rebateRate: 0.04,
      redemptionCapRate: 0.06,
      badgeGroup: 'value',
      badgeLabel: '超值积分',
    },
    {
      id: 'T5',
      name: 'Tier 5',
      priority: 5,
      marginMinExclusive: 0.20,
      marginMaxInclusive: 0.28,
      rebateRate: 0.06,
      redemptionCapRate: 0.10,
      badgeGroup: 'value',
      badgeLabel: '超值积分',
    },
    {
      id: 'T6',
      name: 'Tier 6',
      priority: 6,
      marginMinExclusive: 0.28,
      marginMaxInclusive: 0.36,
      rebateRate: 0.08,
      redemptionCapRate: 0.15,
      badgeGroup: 'vip',
      badgeLabel: '尊享高返 / 积分畅抵',
    },
    {
      id: 'T7',
      name: 'Tier 7',
      priority: 7,
      marginMinExclusive: 0.36,
      marginMaxInclusive: 0.45,
      rebateRate: 0.10,
      redemptionCapRate: 0.20,
      badgeGroup: 'vip',
      badgeLabel: '尊享高返 / 积分畅抵',
    },
    {
      id: 'T8a',
      name: 'Tier 8a',
      priority: 8,
      marginMinExclusive: 0.45,
      marginMaxInclusive: 0.58,
      rebateRate: 0.12,
      redemptionCapRate: 0.30,
      badgeGroup: 'vip',
      badgeLabel: '尊享高返 / 积分畅抵',
    },
    {
      id: 'T8b',
      name: 'Tier 8b',
      priority: 9,
      marginMinExclusive: 0.58,
      marginMaxInclusive: 1.0,
      rebateRate: 0.14,
      redemptionCapRate: 0.40,
      badgeGroup: 'vip',
      badgeLabel: '尊享高返 / 积分畅抵',
    },
  ],
};

function makeLine(
  lineId: string,
  linePayableCents: number,
  unitCostCents: number | null,
  overrides: Partial<CheckoutTierLineInput> = {},
): CheckoutTierLineInput {
  return {
    lineId,
    productId: `prod-${lineId}`,
    quantity: 1,
    linePayableCents,
    costInput: {
      productCostCents: unitCostCents,
      costTaxBasis: 'included',
    },
    ...overrides,
  };
}

describe('points-tier-engine', () => {
  describe('validatePointsTierPolicy', () => {
    it('accepts default public policy and synthetic T8-split policy', () => {
      expect(() => validatePointsTierPolicy(DEFAULT_PUBLIC_POINTS_TIER_POLICY)).not.toThrow();
      expect(() => validatePointsTierPolicy(SYNTHETIC_POLICY)).not.toThrow();
    });

    it('rejects non-100 point scales, gaps, unsafe combined concessions, and negative rates', () => {
      expect(() =>
        validatePointsTierPolicy({
          ...SYNTHETIC_POLICY,
          pointsPerYuan: 10 as unknown as 100,
        }),
      ).toThrow('INVALID_POINTS_SCALE');

      expect(() =>
        validatePointsTierPolicy({
          ...SYNTHETIC_POLICY,
          tiers: [],
        }),
      ).toThrow('EMPTY_TIER_POLICY');

      expect(() =>
        validatePointsTierPolicy({
          ...SYNTHETIC_POLICY,
          tiers: SYNTHETIC_POLICY.tiers.map((t) =>
            t.id === 'T2' ? { ...t, marginMinExclusive: 0.06 } : t,
          ),
        }),
      ).toThrow('INVALID_TIER_MARGIN_BAND:T2');

      expect(() =>
        validatePointsTierPolicy({
          ...SYNTHETIC_POLICY,
          tiers: SYNTHETIC_POLICY.tiers.map((t) =>
            t.id === 'T8b' ? { ...t, rebateRate: 0.2, redemptionCapRate: 1 } : t,
          ),
        }),
      ).toThrow('UNSAFE_COMBINED_CONCESSION:T8b');

      expect(() =>
        validatePointsTierPolicy({
          ...SYNTHETIC_POLICY,
          missingCostFallback: { ...SYNTHETIC_POLICY.missingCostFallback, rebateRate: -0.01 },
        }),
      ).toThrow('INVALID_FALLBACK_RATE');
    });
  });

  describe('resolveTaxInclusiveUnitCostCents', () => {
    it('returns included cost directly and normalizes VAT-excluded costs', () => {
      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 7500,
          costTaxBasis: 'included',
        }),
      ).toBe(7500);

      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 10000,
          costTaxBasis: 'excluded',
          costVatRate: 0.13,
        }),
      ).toBe(11300);

      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 10000,
          costTaxBasis: 'excluded',
          costVatRate: 0.06,
        }),
      ).toBe(10600);
    });

    it('fails closed when VAT provenance is missing or variant cost is missing on multi-pack variants', () => {
      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 10000,
          costTaxBasis: 'excluded',
          costVatRate: null,
        }),
      ).toBeNull();

      expect(
        resolveTaxInclusiveUnitCostCents({
          variantId: 'var-1',
          variantCostCents: null,
          productCostCents: 10000,
          variantPriceCents: 20000,
          productPriceCents: 20000,
          allowSamePriceParentFallback: false,
        }),
      ).toBeNull();

      expect(
        resolveTaxInclusiveUnitCostCents({
          variantId: 'var-pack-5',
          variantCostCents: null,
          productCostCents: 10000,
          variantPriceCents: 20000,
          productPriceCents: 20000,
          variantBaseQuantity: 5,
          allowSamePriceParentFallback: true,
        }),
      ).toBeNull();

      expect(
        resolveTaxInclusiveUnitCostCents({
          variantId: 'var-same',
          variantCostCents: null,
          productCostCents: 10000,
          variantPriceCents: 20000,
          productPriceCents: 20000,
          variantBaseQuantity: 1,
          allowSamePriceParentFallback: true,
        }),
      ).toBe(10000);
    });

    it('accepts zero cost only when explicitly documented with promoCostOverrideRef', () => {
      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 0,
        }),
      ).toBeNull();

      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 5000,
          promoCostOverrideCents: 0,
          promoCostOverrideRef: '',
        }),
      ).toBe(5000);

      expect(
        resolveTaxInclusiveUnitCostCents({
          productCostCents: 5000,
          promoCostOverrideCents: 0,
          promoCostOverrideRef: 'SUPPLIER-SUBSIDY-2026-01',
        }),
      ).toBe(0);
    });
  });

  describe('real-time tier classification and promo dilution', () => {
    it('classifies T1..T8a/T8b boundaries and fallbacks accurately', () => {
      expect(classifyRealTimeMargin(0.01, SYNTHETIC_POLICY)).toBe('BELOW_T1_RISK');
      expect(classifyRealTimeMargin(-0.15, SYNTHETIC_POLICY)).toBe('BELOW_T1_RISK');
      expect(classifyRealTimeMargin(0.04, SYNTHETIC_POLICY)).toBe('T1');
      expect(classifyRealTimeMargin(0.45, SYNTHETIC_POLICY)).toBe('T7');
      expect(classifyRealTimeMargin(0.48, SYNTHETIC_POLICY)).toBe('T8a');
      expect(classifyRealTimeMargin(0.58, SYNTHETIC_POLICY)).toBe('T8a');
      expect(classifyRealTimeMargin(0.62, SYNTHETIC_POLICY)).toBe('T8b');
    });

    it('dynamically downgrades tier after coupon/member discount', () => {
      // Original list 1000.00, cost 680.00 (32% = T6). After 85% coupon -> 850.00 => 20.00% = T4.
      const res = allocateDualWalletCheckout({
        lines: [makeLine('L1', 85000, 68000)],
        policy: SYNTHETIC_POLICY,
        personalRebatePoints: 50000,
        requestedRebatePoints: 50000,
      });

      expect(res.lines[0].tier).toBe('T4');
      expect(res.lines[0].realTimeMarginBps).toBe(2000);
      expect(res.lines[0].redeemedRebatePoints).toBe(5100); // 6% of 85000
      expect(res.lines[0].externalCashPaidCents).toBe(79900);
      expect(res.lines[0].earnedRebatePoints).toBe(3196); // floor(79900 * 0.04)
    });

    it('amortizes unsubsidized buy-1-get-1 gift cost across promoGroupId and protects margin', () => {
      const unsubsidized = evaluateCartMarginTiers(
        [
          makeLine('L1', 100000, 75000, { promoGroupId: 'BOGO-UNSUB' }),
          makeLine('L2', 0, 75000, { promoGroupId: 'BOGO-UNSUB' }),
        ],
        SYNTHETIC_POLICY,
      );
      expect(unsubsidized.map((l) => l.tier)).toEqual(['BELOW_T1_RISK', 'BELOW_T1_RISK']);
      expect(unsubsidized[0].realTimeMarginBps).toBe(-5000);

      const subsidized = evaluateCartMarginTiers(
        [
          makeLine('L1', 100000, 75000, { promoGroupId: 'BOGO-SUB' }),
          makeLine('L2', 0, 75000, {
            promoGroupId: 'BOGO-SUB',
            costInput: {
              productCostCents: 75000,
              promoCostOverrideCents: 0,
              promoCostOverrideRef: 'DOC-GIFT-FREE',
              costTaxBasis: 'included',
            },
          }),
        ],
        SYNTHETIC_POLICY,
      );
      expect(subsidized.map((l) => l.tier)).toEqual(['T5', 'T5']);
      expect(subsidized[0].realTimeMarginBps).toBe(2500);
    });

    it('propagates DATA_MISSING_COST across promo groups and unconfirmed inquiry lines', () => {
      const evaluated = evaluateCartMarginTiers(
        [
          makeLine('L1', 100000, null, { promoGroupId: 'ADDON-1' }),
          makeLine('L2', 1000, 7500, { promoGroupId: 'ADDON-1' }),
          makeLine('L3', 50000, 20000, { pricingMode: 'inquiry', inquiryQuoteConfirmed: false }),
          makeLine('L4', 50000, 20000, { pricingMode: 'inquiry', inquiryQuoteConfirmed: true }),
        ],
        SYNTHETIC_POLICY,
      );

      expect(evaluated[0].tier).toBe('DATA_MISSING_COST');
      expect(evaluated[1].tier).toBe('DATA_MISSING_COST');
      expect(evaluated[2].tier).toBe('DATA_MISSING_COST');
      expect(evaluated[3].tier).toBe('T8b');
    });

    it('strips cost and margin fields in storefront badge projection', () => {
      const [evalLine] = evaluateCartMarginTiers([makeLine('L1', 100000, 60000)], SYNTHETIC_POLICY);
      const badge = toStorefrontPointsBadge(evalLine);

      expect(badge).toEqual({
        lineId: 'L1',
        badgeGroup: 'vip',
        badgeLabel: '尊享高返 / 积分畅抵',
        greenTierLabel: 'Green 7',
        maxRedemptionCapPct: 20,
        rebatePct: 10,
        estimatedRebatePoints: 10000,
      });
      expect(calculateEstimatedRebatePoints(135500, 0.035)).toBe(4742);
      expect(Object.keys(badge)).not.toContain('resolvedUnitCostCents');
      expect(Object.keys(badge)).not.toContain('realTimeMarginBps');
      expect(Object.keys(badge)).not.toContain('tier');
    });
  });

  describe('dual-wallet mixed-cart allocation', () => {
    it('prioritizes highest margin tier (T8 -> T1) for partial points and preserves lower-tier invoice price', () => {
      const allocation = allocateDualWalletCheckout({
        lines: [
          makeLine('L_T2', 100000, 92000), // 8% T2, cap 2% (2000)
          makeLine('L_T5', 100000, 76000), // 24% T5, cap 10% (10000)
          makeLine('L_T7', 100000, 60000), // 40% T7, cap 20% (20000)
        ],
        policy: SYNTHETIC_POLICY,
        personalRebatePoints: 500,
        requestedRebatePoints: 500,
      });

      const byId = Object.fromEntries(allocation.lines.map((l) => [l.lineId, l]));
      expect(byId.L_T7.redeemedRebatePoints).toBe(500);
      expect(byId.L_T5.redeemedRebatePoints).toBe(0);
      expect(byId.L_T2.redeemedRebatePoints).toBe(0);
      expect(byId.L_T7.externalCashPaidCents).toBe(99500);
      expect(byId.L_T7.earnedRebatePoints).toBe(9950);
      expect(byId.L_T2.earnedRebatePoints).toBe(2000);
      const badgeById = Object.fromEntries(allocation.storefrontBadges.map((b) => [b.lineId, b]));
      expect(badgeById.L_T7.estimatedRebatePoints).toBe(9950);
      expect(badgeById.L_T2.estimatedRebatePoints).toBe(2000);
    });

    it('spills excess points down the tier ladder without mixing personal and group wallets', () => {
      const personalAlloc = allocateDualWalletCheckout({
        lines: [
          makeLine('L_T2', 100000, 92000), // max 2000
          makeLine('L_T5', 100000, 76000), // max 10000
          makeLine('L_T7', 100000, 60000), // max 20000
        ],
        policy: SYNTHETIC_POLICY,
        walletSource: 'personal',
        personalRebatePoints: 15000,
        groupRebatePoints: 30000,
        requestedRebatePoints: 40000, // order cap = 32000, personal bal = 15000
      });

      expect(personalAlloc.walletSource).toBe('personal');
      expect(personalAlloc.totals.maxOrderRebateRedeemPoints).toBe(32000);
      expect(personalAlloc.totals.redeemedRebatePoints).toBe(15000);
      expect(personalAlloc.totals.personalRebatePointsUsed).toBe(15000);
      expect(personalAlloc.totals.groupRebatePointsUsed).toBe(0);
      expect(personalAlloc.totals.externalCashPaidCents).toBe(285000);

      const groupAlloc = allocateDualWalletCheckout({
        lines: [
          makeLine('L_T2', 100000, 92000),
          makeLine('L_T5', 100000, 76000),
          makeLine('L_T7', 100000, 60000),
        ],
        policy: SYNTHETIC_POLICY,
        walletSource: 'group',
        personalRebatePoints: 15000,
        groupRebatePoints: 30000,
        requestedRebatePoints: 40000,
      });

      expect(groupAlloc.walletSource).toBe('group');
      expect(groupAlloc.totals.maxOrderRebateRedeemPoints).toBe(32000);
      expect(groupAlloc.totals.redeemedRebatePoints).toBe(30000);
      expect(groupAlloc.totals.personalRebatePointsUsed).toBe(0);
      expect(groupAlloc.totals.groupRebatePointsUsed).toBe(30000);
      expect(groupAlloc.totals.externalCashPaidCents).toBe(270000);
    });

    it('isolates prepaid cash wallet from T1-T8 redemption caps and honors cashWalletEarnsRebate flag', () => {
      // T1 item (4% margin): rebate points cap = 0, cash wallet can still pay 100% from selected source only.
      const earns = allocateDualWalletCheckout({
        lines: [makeLine('L_T1', 100000, 96000)],
        policy: SYNTHETIC_POLICY, // cashWalletEarnsRebate: true
        walletSource: 'personal',
        personalRebatePoints: 50000,
        requestedRebatePoints: 50000,
        personalCashWalletCents: 100000,
        groupCashWalletCents: 50000,
        requestedCashWalletCents: 100000,
      });

      expect(earns.totals.redeemedRebatePoints).toBe(0);
      expect(earns.totals.cashWalletCentsUsed).toBe(100000);
      expect(earns.totals.personalCashWalletCentsUsed).toBe(100000);
      expect(earns.totals.groupCashWalletCentsUsed).toBe(0);
      expect(earns.totals.externalCashPaidCents).toBe(0);
      expect(earns.totals.earnedRebatePoints).toBe(1000); // 1% on 100000 prepaid cash

      const groupOnly = allocateDualWalletCheckout({
        lines: [makeLine('L_T1', 100000, 96000)],
        policy: SYNTHETIC_POLICY,
        walletSource: 'group',
        personalRebatePoints: 0,
        requestedRebatePoints: 0,
        personalCashWalletCents: 100000,
        groupCashWalletCents: 40000,
        requestedCashWalletCents: 100000,
      });
      expect(groupOnly.totals.cashWalletCentsUsed).toBe(40000);
      expect(groupOnly.totals.personalCashWalletCentsUsed).toBe(0);
      expect(groupOnly.totals.groupCashWalletCentsUsed).toBe(40000);

      const noEarn = allocateDualWalletCheckout({
        lines: [makeLine('L_T1', 100000, 96000)],
        policy: { ...SYNTHETIC_POLICY, cashWalletEarnsRebate: false },
        personalRebatePoints: 0,
        requestedRebatePoints: 0,
        personalCashWalletCents: 100000,
        requestedCashWalletCents: 100000,
      });
      expect(noEarn.totals.earnedRebatePoints).toBe(0);
    });
  });

  describe('calculateLinePartialReturnReversal', () => {
    it('computes 3-step cumulative partial returns with zero cent/point drift', () => {
      const totalQty = 3;
      const payable = 10000;
      const redeemed = 1000;
      const cashWallet = 2000;
      const extCash = 7000;
      const earned = 350;

      let returnedQty = 0;
      let refundedRebate = 0;
      let refundedCashWallet = 0;
      let refundedExtCash = 0;
      let clawedBack = 0;
      let availPending = 350;

      for (let step = 0; step < 3; step += 1) {
        const res = calculateLinePartialReturnReversal({
          lineQuantity: totalQty,
          previouslyReturnedQty: returnedQty,
          returnQty: 1,
          linePayableCents: payable,
          rebatePointsAllocated: redeemed,
          cashWalletCentsAllocated: cashWallet,
          lineCashPaidCents: extCash,
          rebatePointsEarned: earned,
          alreadyRefundedRebatePoints: refundedRebate,
          alreadyRefundedCashWalletCents: refundedCashWallet,
          alreadyRefundedExternalCashCents: refundedExtCash,
          alreadyClawedBackRebatePoints: clawedBack,
          availablePendingRebatePoints: availPending,
          availableSpendableRebatePoints: 0,
        });

        returnedQty = res.nextReturnedQty;
        refundedRebate += res.refundRedeemedRebatePoints;
        refundedCashWallet += res.refundCashWalletCents;
        refundedExtCash += res.grossExternalCashRefundCents;
        clawedBack += res.clawbackEarnedRebatePoints;
        availPending -= res.clawbackFromPendingPoints;
      }

      expect(returnedQty).toBe(3);
      expect(refundedRebate).toBe(redeemed);
      expect(refundedCashWallet).toBe(cashWallet);
      expect(refundedExtCash).toBe(extCash);
      expect(clawedBack).toBe(earned);
      expect(availPending).toBe(0);
    });

    it('offsets clawback shortfall against external cash refund when points were already spent', () => {
      const res = calculateLinePartialReturnReversal({
        lineQuantity: 1,
        previouslyReturnedQty: 0,
        returnQty: 1,
        linePayableCents: 100000,
        rebatePointsAllocated: 0,
        cashWalletCentsAllocated: 0,
        lineCashPaidCents: 100000,
        rebatePointsEarned: 10000,
        alreadyRefundedRebatePoints: 0,
        alreadyRefundedCashWalletCents: 0,
        alreadyRefundedExternalCashCents: 0,
        alreadyClawedBackRebatePoints: 0,
        availablePendingRebatePoints: 2000,
        availableSpendableRebatePoints: 3000,
      });

      expect(res.clawbackFromPendingPoints).toBe(2000);
      expect(res.clawbackFromSpendablePoints).toBe(3000);
      expect(res.clawbackShortfallPoints).toBe(5000);
      expect(res.clawbackShortfallCashOffsetCents).toBe(5000);
      expect(res.netExternalCashRefundCents).toBe(95000);
      expect(res.unrecoveredClawbackPoints).toBe(0);
    });

    it('rejects out-of-range return quantities', () => {
      expect(() =>
        calculateLinePartialReturnReversal({
          lineQuantity: 2,
          previouslyReturnedQty: 2,
          returnQty: 1,
          linePayableCents: 1000,
          rebatePointsAllocated: 0,
          cashWalletCentsAllocated: 0,
          lineCashPaidCents: 1000,
          rebatePointsEarned: 10,
          alreadyRefundedRebatePoints: 0,
          alreadyRefundedCashWalletCents: 0,
          alreadyRefundedExternalCashCents: 0,
          alreadyClawedBackRebatePoints: 0,
          availablePendingRebatePoints: 0,
          availableSpendableRebatePoints: 0,
        }),
      ).toThrow('INVALID_RETURN_QUANTITY');
    });
  });

  describe('customer Green 1-8 label projection', () => {
    it('maps T1-T8b to Green 1-8, DATA_MISSING_COST to Green 1, and BELOW_T1_RISK to null', () => {
      expect(toCustomerGreenTierLabel('T1')).toBe('Green 1');
      expect(toCustomerGreenTierLabel('T2')).toBe('Green 2');
      expect(toCustomerGreenTierLabel('T3')).toBe('Green 3');
      expect(toCustomerGreenTierLabel('T4')).toBe('Green 4');
      expect(toCustomerGreenTierLabel('T5')).toBe('Green 5');
      expect(toCustomerGreenTierLabel('T6')).toBe('Green 6');
      expect(toCustomerGreenTierLabel('T7')).toBe('Green 7');
      expect(toCustomerGreenTierLabel('T8')).toBe('Green 8');
      expect(toCustomerGreenTierLabel('T8a')).toBe('Green 8');
      expect(toCustomerGreenTierLabel('T8b')).toBe('Green 8');
      expect(toCustomerGreenTierLabel('DATA_MISSING_COST')).toBe('Green 1');
      expect(toCustomerGreenTierLabel('BELOW_T1_RISK')).toBeNull();
    });

    it('includes greenTierLabel in toStorefrontPointsBadge and strips internal codes', () => {
      const badge = toStorefrontPointsBadge({
        lineId: 'L1',
        tier: 'T6',
        badgeGroup: 'vip',
        badgeLabel: '尊享高返 / 积分畅抵',
        redemptionCapRate: 0.18,
        rebateRate: 0.07,
        linePayableCents: 100000,
      });
      expect(badge.greenTierLabel).toBe('Green 6');
      expect(badge.estimatedRebatePoints).toBe(7000);
      expect(badge).not.toHaveProperty('tier');

      const zeroBadge = toStorefrontPointsBadge({
        lineId: 'L2',
        tier: 'BELOW_T1_RISK',
        badgeGroup: 'none',
        badgeLabel: '不参与高返利',
        redemptionCapRate: 0,
        rebateRate: 0,
        linePayableCents: 100000,
      });
      expect(zeroBadge.greenTierLabel).toBeNull();
      expect(zeroBadge.estimatedRebatePoints).toBe(0);
    });
  });
});
