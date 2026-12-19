import { isThirdPartyPaymentMethod } from '@/data/payment-methods';
import type { CartLine, CouponRuleConfig, RuleEvaluation } from '@/lib/cart-promotions/types';
import { isEligibleMainProduct } from '@/lib/cart-promotions/detect';
import { couponLineIsInScope, type CouponScopeLine } from '@/lib/coupon-scope';
import {
  toCustomerGreenTierLabel,
  type DualWalletCheckoutAllocation,
  type DualWalletSource,
  type PointsBadgeGroup,
} from '@/lib/points-tier-engine';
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
    greenTierLabel: string | null;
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

/** Sums negative merchandise-level manual/discount adjustments in CNY (excludes shipping/tax/fees/coupons/points). */
export function sumOrderMerchandiseDiscountYuan(
  adjustments: ReadonlyArray<{ type: string; amount: number }>,
): number {
  let cents = 0;
  for (const adj of adjustments) {
    if ((adj.type === 'discount' || adj.type === 'manual') && Number.isFinite(adj.amount) && adj.amount < 0) {
      cents += Math.round(-adj.amount * 100);
    }
  }
  return cents / 100;
}

/** Resolves per-line coupon eligibility flags matching coupon-scope and promotion-policy rules. */
export function resolveCouponInScopeFlags(
  lines: ReadonlyArray<CouponScopeLine>,
  ruleConfig?: Pick<CouponRuleConfig, 'couponType' | 'scope' | 'promotionPolicy'> | null,
): boolean[] | undefined {
  if (!ruleConfig) return undefined;
  const scope = ruleConfig.scope ?? { type: 'all' as const };
  const policy = ruleConfig.promotionPolicy;
  return lines.map((line) => {
    if (line.isQuickOrder || line.promoMark) return false;
    if (!couponLineIsInScope(line, scope)) return false;
    if (
      ruleConfig.couponType === 'threshold'
      && policy?.state === 'restricted'
      && line.product.promotionIdentity?.state === 'restricted'
      && policy.promotionIds.includes(line.product.promotionIdentity.promotionId)
    ) {
      return false;
    }
    return true;
  });
}

function allocateCentsLargestRemainder(
  targetCents: number,
  amountsCents: ReadonlyArray<number>,
  eligibleMask?: ReadonlyArray<boolean>,
): number[] {
  const shares = new Array<number>(amountsCents.length).fill(0);
  const eligibleIndices: number[] = [];
  let eligibleSum = 0;
  for (let i = 0; i < amountsCents.length; i += 1) {
    if ((!eligibleMask || eligibleMask[i] !== false) && amountsCents[i] > 0) {
      eligibleIndices.push(i);
      eligibleSum += amountsCents[i];
    }
  }
  const cappedTarget = Math.min(Math.max(0, targetCents), eligibleSum);
  if (cappedTarget <= 0 || eligibleSum <= 0) return shares;

  let allocated = 0;
  const remainders: Array<{ index: number; remainder: number; cap: number }> = [];
  for (const idx of eligibleIndices) {
    const exactNumerator = cappedTarget * amountsCents[idx];
    const base = Math.min(amountsCents[idx], Math.floor(exactNumerator / eligibleSum));
    shares[idx] = base;
    allocated += base;
    remainders.push({
      index: idx,
      remainder: exactNumerator % eligibleSum,
      cap: amountsCents[idx] - base,
    });
  }

  let left = cappedTarget - allocated;
  remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  while (left > 0) {
    let progressed = false;
    for (const entry of remainders) {
      if (left <= 0) break;
      if (entry.cap <= 0) continue;
      shares[entry.index] += 1;
      entry.cap -= 1;
      left -= 1;
      progressed = true;
    }
    if (!progressed) break;
  }
  return shares;
}

export function buildDualWalletPreviewLines(args: {
  items: ReadonlyArray<{ productId?: string | null; variantId?: string | null; quantity: number; lineTotal: number }>;
  lineDiscounts?: Record<string, number>;
  promoGroupIds?: ReadonlyArray<string | null | undefined>;
  couponDiscountYuan?: number;
  couponInScope?: ReadonlyArray<boolean>;
  orderDiscountYuan?: number;
  inquiryQuoteConfirmed?: boolean;
}): PreviewDualWalletLineArg[] {
  const postPromoCents = args.items.map((item, idx) =>
    Math.max(
      0,
      Math.round(item.lineTotal * 100) - Math.round((args.lineDiscounts?.[String(idx)] ?? 0) * 100),
    ),
  );

  const rawCouponCents = Math.max(0, Math.round((args.couponDiscountYuan ?? 0) * 100));
  const couponShares = allocateCentsLargestRemainder(rawCouponCents, postPromoCents, args.couponInScope);
  const postCouponCents = postPromoCents.map((cents, idx) => Math.max(0, cents - couponShares[idx]));

  const rawOrderDiscountCents = Math.max(0, Math.round((args.orderDiscountYuan ?? 0) * 100));
  const orderDiscountShares = allocateCentsLargestRemainder(rawOrderDiscountCents, postCouponCents);

  return args.items.map((item, idx) => ({
    lineId: `L${idx}`,
    productId: item.productId ?? null,
    variantId: item.variantId ?? null,
    quantity: item.quantity,
    linePayableCents: Math.max(0, postCouponCents[idx] - orderDiscountShares[idx]),
    promoGroupId: args.promoGroupIds?.[idx] ?? null,
    ...(args.inquiryQuoteConfirmed !== undefined ? { inquiryQuoteConfirmed: args.inquiryQuoteConfirmed } : {}),
  }));
}

/**
 * Resolves promoGroupIds under the unified promotion runtime so qualifier + gift/addon/bundle
 * lines share a group and dilute margin together without merging unrelated single-item discounts.
 */
export function resolveUnifiedPromoGroupIds(
  verifiedItems: ReadonlyArray<{ selectedPromotionId?: string | null; unifiedOccupiedPromotionId?: string | null }>,
  promoLines: ReadonlyArray<Pick<CartLine, 'promoMark'>>,
  multiLinePromotionIds?: ReadonlySet<string>,
): Array<string | null> {
  const byOccupied = new Map<string, number[]>();
  verifiedItems.forEach((item, idx) => {
    const occupiedId = item.unifiedOccupiedPromotionId ?? null;
    if (!occupiedId) return;
    const indices = byOccupied.get(occupiedId) ?? [];
    indices.push(idx);
    byOccupied.set(occupiedId, indices);
  });

  const groupedOccupiedIds = new Set<string>();
  for (const [occupiedId, indices] of byOccupied) {
    const hasBenefit = indices.some((idx) => verifiedItems[idx].selectedPromotionId === occupiedId);
    const hasNonBenefit = indices.some((idx) => verifiedItems[idx].selectedPromotionId !== occupiedId);
    const hasPromoMark = indices.some((idx) => Boolean(promoLines[idx]?.promoMark));
    if ((hasBenefit && hasNonBenefit) || hasPromoMark || multiLinePromotionIds?.has(occupiedId)) {
      groupedOccupiedIds.add(occupiedId);
    }
  }

  return verifiedItems.map((item, idx) => {
    const occupiedId = item.unifiedOccupiedPromotionId ?? null;
    if (occupiedId && groupedOccupiedIds.has(occupiedId)) return occupiedId;
    return promoLines[idx]?.promoMark?.ruleId ?? null;
  });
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
      greenTierLabel:
        line.rebateRate > 0 || line.earnedRebatePoints > 0
          ? toCustomerGreenTierLabel(line.tier)
          : null,
      maxRedemptionCapPct: Math.round(line.redemptionCapRate * 10000) / 100,
      rebatePct: Math.round(line.rebateRate * 10000) / 100,
    })),
  };
}
