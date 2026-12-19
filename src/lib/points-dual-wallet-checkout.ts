import { isThirdPartyPaymentMethod } from '@/data/payment-methods';
import type { CartLine, RuleEvaluation } from '@/lib/cart-promotions/types';
import { isEligibleMainProduct } from '@/lib/cart-promotions/detect';
import type { DualWalletCheckoutAllocation, DualWalletSource, PointsBadgeGroup } from '@/lib/points-tier-engine';
import type { PreviewDualWalletLineArg } from '@/lib/points-dual-wallet-service';

export type DualWalletCheckoutIntent =
  | { ok: true; mode: 'legacy' }
  | {
      ok: true;
      mode: 'dual_wallet';
      requestedRebatePoints: number;
      requestedCashWalletCents: number;
      walletSource: DualWalletSource;
      useGroupWallets: boolean;
    }
  | { ok: false; error: string };

export interface CustomerSafeDualWalletSummary {
  policyVersion: string;
  pointsPerYuan: 100;
  walletSource: DualWalletSource;
  totals: DualWalletCheckoutAllocation['totals'];
  badges: DualWalletCheckoutAllocation['storefrontBadges'];
  lines: Array<{
    lineId: string;
    linePayableCents: number;
    maxRebateRedeemPoints: number;
    redeemedRebatePoints: number;
    cashWalletCentsAllocated: number;
    externalCashPaidCents: number;
    earnedRebatePoints: number;
    badgeGroup: PointsBadgeGroup;
    badgeLabel: string;
    maxRedemptionCapPct: number;
    rebatePct: number;
  }>;
}

export function validateDualWalletPaymentCompatibility(
  paymentMethod: unknown,
  requestedCashWalletCents: number,
): { ok: true } | { ok: false; code: 'BLUE_POINTS_THIRD_PARTY_FORBIDDEN'; error: string } {
  if (
    requestedCashWalletCents > 0
    && typeof paymentMethod === 'string'
    && isThirdPartyPaymentMethod(paymentMethod)
  ) {
    return {
      ok: false,
      code: 'BLUE_POINTS_THIRD_PARTY_FORBIDDEN',
      error: '蓝色积分暂不支持与第三方平台（锐竞、喀斯玛）混合支付，请改选对公转账或支付宝',
    };
  }
  return { ok: true };
}

export function parseDualWalletCheckoutIntent(body: {
  pointsMode?: unknown;
  requestedRebatePoints?: unknown;
  requestedCashWalletCents?: unknown;
  walletSource?: unknown;
  useGroupWallets?: unknown;
  personalPoints?: unknown;
  groupPoints?: unknown;
}): DualWalletCheckoutIntent {
  const isDualWallet =
    body.pointsMode === 'dual_wallet'
    || body.requestedRebatePoints !== undefined
    || body.requestedCashWalletCents !== undefined
    || body.walletSource !== undefined;
  if (!isDualWallet) {
    return { ok: true, mode: 'legacy' };
  }

  if (Number(body.personalPoints ?? 0) > 0 || Number(body.groupPoints ?? 0) > 0) {
    return { ok: false, error: '不能同时混用旧积分参数与双钱包参数' };
  }

  let walletSource: DualWalletSource;
  if (body.walletSource !== undefined) {
    if (body.walletSource !== 'personal' && body.walletSource !== 'group') {
      return { ok: false, error: '积分账户来源参数无效' };
    }
    walletSource = body.walletSource;
  } else {
    walletSource = body.useGroupWallets === true ? 'group' : 'personal';
  }

  const requestedRebatePoints =
    body.requestedRebatePoints === undefined ? 0 : Number(body.requestedRebatePoints);
  const requestedCashWalletCents =
    body.requestedCashWalletCents === undefined ? 0 : Number(body.requestedCashWalletCents);

  if (
    !Number.isSafeInteger(requestedRebatePoints)
    || requestedRebatePoints < 0
    || !Number.isSafeInteger(requestedCashWalletCents)
    || requestedCashWalletCents < 0
  ) {
    return { ok: false, error: '双钱包抵扣参数无效' };
  }

  return {
    ok: true,
    mode: 'dual_wallet',
    requestedRebatePoints,
    requestedCashWalletCents,
    walletSource,
    useGroupWallets: walletSource === 'group',
  };
}

export function buildDualWalletPreviewLines(args: {
  items: ReadonlyArray<{ productId?: string | null; variantId?: string | null; quantity: number; lineTotal: number }>;
  lineDiscounts?: Record<string, number>;
  promoGroupIds?: ReadonlyArray<string | null | undefined>;
  couponDiscountYuan?: number;
  couponInScope?: ReadonlyArray<boolean>;
  inquiryQuoteConfirmed?: boolean;
}): PreviewDualWalletLineArg[] {
  const postPromoCents = args.items.map((item, idx) =>
    Math.max(
      0,
      Math.round(item.lineTotal * 100) - Math.round((args.lineDiscounts?.[String(idx)] ?? 0) * 100),
    ),
  );

  const eligibleIndices: number[] = [];
  let eligibleSum = 0;
  for (let i = 0; i < postPromoCents.length; i += 1) {
    if (args.couponInScope?.[i] !== false && postPromoCents[i] > 0) {
      eligibleIndices.push(i);
      eligibleSum += postPromoCents[i];
    }
  }

  const couponShares = new Array<number>(postPromoCents.length).fill(0);
  const rawCouponCents = Math.max(0, Math.round((args.couponDiscountYuan ?? 0) * 100));
  const targetCouponCents = Math.min(rawCouponCents, eligibleSum);

  if (targetCouponCents > 0 && eligibleSum > 0) {
    let allocated = 0;
    const remainders: Array<{ index: number; remainder: number; cap: number }> = [];
    for (const idx of eligibleIndices) {
      const exactNumerator = targetCouponCents * postPromoCents[idx];
      const base = Math.min(postPromoCents[idx], Math.floor(exactNumerator / eligibleSum));
      couponShares[idx] = base;
      allocated += base;
      remainders.push({
        index: idx,
        remainder: exactNumerator % eligibleSum,
        cap: postPromoCents[idx] - base,
      });
    }

    let left = targetCouponCents - allocated;
    remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    while (left > 0) {
      let progressed = false;
      for (const entry of remainders) {
        if (left <= 0) break;
        if (entry.cap <= 0) continue;
        couponShares[entry.index] += 1;
        entry.cap -= 1;
        left -= 1;
        progressed = true;
      }
      if (!progressed) break;
    }
  }

  return args.items.map((item, idx) => ({
    lineId: `L${idx}`,
    productId: item.productId ?? null,
    variantId: item.variantId ?? null,
    quantity: item.quantity,
    linePayableCents: Math.max(0, postPromoCents[idx] - couponShares[idx]),
    promoGroupId: args.promoGroupIds?.[idx] ?? null,
    ...(args.inquiryQuoteConfirmed !== undefined ? { inquiryQuoteConfirmed: args.inquiryQuoteConfirmed } : {}),
  }));
}

/**
 * Links trigger main lines and benefit gift/addon/bundle lines into shared promoGroupIds
 * so promo dilution is evaluated across the whole campaign group.
 */
export function resolveCartPromoGroupIds(
  promoLines: ReadonlyArray<CartLine>,
  evals: ReadonlyArray<RuleEvaluation>,
): Array<string | null> {
  const groupIds: Array<string | null> = promoLines.map((line) => line.promoMark?.ruleId ?? null);
  for (const ev of evals) {
    if (!ev.triggered) continue;
    const { rule } = ev;
    if (rule.type === 'gift') {
      const hasMarkedBenefit = promoLines.some((line) => line.promoMark?.ruleId === rule.id);
      if (!hasMarkedBenefit) continue;
      promoLines.forEach((line, idx) => {
        if (groupIds[idx]) return;
        const matchesMain =
          !line.isQuickOrder
          && !line.promoMark
          && (!rule.eligibleBrand || line.product.brand === rule.eligibleBrand)
          && (!rule.eligibleTerms?.length || rule.eligibleTerms.some((term) => line.product.catalogNumber.startsWith(term)));
        if (matchesMain) groupIds[idx] = rule.id;
      });
    } else if (rule.type === 'addon') {
      const hasMarkedBenefit = promoLines.some((line) => line.promoMark?.ruleId === rule.id);
      if (!hasMarkedBenefit) continue;
      promoLines.forEach((line, idx) => {
        if (groupIds[idx]) return;
        if (!line.isQuickOrder && !line.promoMark && isEligibleMainProduct(rule, line.product)) {
          groupIds[idx] = rule.id;
        }
      });
    }
  }
  return groupIds;
}

export function buildDualWalletRevisionPoints(allocation: DualWalletCheckoutAllocation): {
  personalPoints: number;
  groupPoints: number;
  pointsDiscount: number;
} {
  return {
    personalPoints: allocation.totals.personalRebatePointsUsed,
    groupPoints: allocation.totals.groupRebatePointsUsed,
    pointsDiscount: Math.round(
      allocation.totals.redeemedRebatePoints + allocation.totals.cashWalletCentsUsed,
    ) / 100,
  };
}

export function buildDualWalletAdjustments(
  allocation: DualWalletCheckoutAllocation,
): Array<{ type: 'rebate_points_redeem' | 'cash_wallet_redeem'; label: string; amount: number; reason: string | null }> {
  const result: Array<{
    type: 'rebate_points_redeem' | 'cash_wallet_redeem';
    label: string;
    amount: number;
    reason: string | null;
  }> = [];

  const { totals } = allocation;
  if (totals.redeemedRebatePoints > 0) {
    result.push({
      type: 'rebate_points_redeem',
      label: '返利积分抵扣',
      amount: -Math.round(totals.redeemedRebatePoints) / 100,
      reason: [
        totals.personalRebatePointsUsed > 0 ? `个人 ${totals.personalRebatePointsUsed} 分` : null,
        totals.groupRebatePointsUsed > 0 ? `课题组 ${totals.groupRebatePointsUsed} 分` : null,
      ].filter(Boolean).join(' + ') || null,
    });
  }

  if (totals.cashWalletCentsUsed > 0) {
    result.push({
      type: 'cash_wallet_redeem',
      label: '现金钱包支付',
      amount: -Math.round(totals.cashWalletCentsUsed) / 100,
      reason: [
        totals.personalCashWalletCentsUsed > 0
          ? `个人 ¥${(totals.personalCashWalletCentsUsed / 100).toFixed(2)}`
          : null,
        totals.groupCashWalletCentsUsed > 0
          ? `课题组 ¥${(totals.groupCashWalletCentsUsed / 100).toFixed(2)}`
          : null,
      ].filter(Boolean).join(' + ') || null,
    });
  }

  return result;
}

/**
 * Customer-facing checkout projection: strictly omits unit costs,
 * margin basis points, and internal T1-T8 tier codes.
 */
export function toCustomerSafeDualWalletSummary(
  allocation: DualWalletCheckoutAllocation,
): CustomerSafeDualWalletSummary {
  return {
    policyVersion: allocation.policyVersion,
    pointsPerYuan: 100,
    walletSource: allocation.walletSource,
    totals: allocation.totals,
    badges: allocation.storefrontBadges,
    lines: allocation.lines.map((line) => ({
      lineId: line.lineId,
      linePayableCents: line.linePayableCents,
      maxRebateRedeemPoints: line.maxRebateRedeemPoints,
      redeemedRebatePoints: line.redeemedRebatePoints,
      cashWalletCentsAllocated: line.cashWalletCentsAllocated,
      externalCashPaidCents: line.externalCashPaidCents,
      earnedRebatePoints: line.earnedRebatePoints,
      badgeGroup: line.badgeGroup,
      badgeLabel: line.badgeLabel,
      maxRedemptionCapPct: Math.round(line.redemptionCapRate * 10000) / 100,
      rebatePct: Math.round(line.rebateRate * 10000) / 100,
    })),
  };
}
