/**
 * T1-T8 real-time margin tiering, dual-wallet checkout allocation (rebate points
 * vs isolated prepaid cash wallet), and cumulative partial-return reversal engine.
 *
 * Monetary unit invariant:
 *   100 rebate points === 1 CNY === 100 cents
 * Therefore 1 rebate point equals 1 integer cent, keeping all arithmetic in safe integers.
 */

export type PointsTierId =
  | 'DATA_MISSING_COST'
  | 'BELOW_T1_RISK'
  | 'T1'
  | 'T2'
  | 'T3'
  | 'T4'
  | 'T5'
  | 'T6'
  | 'T7'
  | 'T8'
  | 'T8a'
  | 'T8b';

export type PointsBadgeGroup = 'none' | 'basic' | 'value' | 'vip';

export type CostTaxBasis = 'included' | 'excluded';

export interface PointsTierRule {
  id: Exclude<PointsTierId, 'DATA_MISSING_COST' | 'BELOW_T1_RISK'>;
  name: string;
  priority: number;
  marginMinExclusive: number;
  marginMaxInclusive: number;
  rebateRate: number;
  redemptionCapRate: number;
  badgeGroup: PointsBadgeGroup;
  badgeLabel: string;
}

export interface PointsFallbackRule {
  rebateRate: number;
  redemptionCapRate: number;
  badgeGroup: PointsBadgeGroup;
  badgeLabel: string;
}

export interface PointsTierPolicy {
  version: string;
  /** Must be 100 (100 points = 1 CNY = 100 cents). */
  pointsPerYuan: 100;
  /** Whether spending prepaid cash wallet balance accrues rebate points (usually true: prepaid cash is real money). */
  cashWalletEarnsRebate: boolean;
  missingCostFallback: PointsFallbackRule;
  belowMinMarginFallback: PointsFallbackRule & { maxMarginInclusive: number };
  tiers: readonly PointsTierRule[];
}

export const DEFAULT_PUBLIC_POINTS_TIER_POLICY: PointsTierPolicy = {
  version: 'public-default-v1',
  pointsPerYuan: 100,
  cashWalletEarnsRebate: true,
  missingCostFallback: {
    rebateRate: 0,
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
    { id: 'T1', name: 'Tier 1', priority: 1, marginMinExclusive: 0.01, marginMaxInclusive: 0.05, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T2', name: 'Tier 2', priority: 2, marginMinExclusive: 0.05, marginMaxInclusive: 0.10, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T3', name: 'Tier 3', priority: 3, marginMinExclusive: 0.10, marginMaxInclusive: 0.15, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T4', name: 'Tier 4', priority: 4, marginMinExclusive: 0.15, marginMaxInclusive: 0.20, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T5', name: 'Tier 5', priority: 5, marginMinExclusive: 0.20, marginMaxInclusive: 0.28, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T6', name: 'Tier 6', priority: 6, marginMinExclusive: 0.28, marginMaxInclusive: 0.36, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
    { id: 'T7', name: 'Tier 7', priority: 7, marginMinExclusive: 0.36, marginMaxInclusive: 0.45, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
    { id: 'T8', name: 'Tier 8', priority: 8, marginMinExclusive: 0.45, marginMaxInclusive: 1.00, rebateRate: 0, redemptionCapRate: 0, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
  ],
};

export interface SkuCostResolutionInput {
  variantId?: string | null;
  productCostCents?: number | null;
  variantCostCents?: number | null;
  productPriceCents?: number | null;
  variantPriceCents?: number | null;
  variantBaseQuantity?: number | null;
  allowSamePriceParentFallback?: boolean;
  costTaxBasis?: CostTaxBasis | string | null;
  costVatRate?: number | null;
  promoCostOverrideCents?: number | null;
  promoCostOverrideRef?: string | null;
}

export interface CheckoutTierLineInput {
  lineId: string;
  productId?: string | null;
  variantId?: string | null;
  quantity: number;
  /** Post-discount, post-promotion, post-coupon payable amount for the whole line in integer cents. */
  linePayableCents: number;
  /** Non-empty ID linking qualifier + gift/addon items that must be margin-evaluated together. */
  promoGroupId?: string | null;
  /** Explicit pricingMode: inquiry lines without a confirmed unit quote cannot enter high rebate tiers. */
  pricingMode?: 'fixed' | 'inquiry' | string | null;
  inquiryQuoteConfirmed?: boolean;
  costInput: SkuCostResolutionInput;
}

export interface EvaluatedLineTier {
  lineId: string;
  quantity: number;
  linePayableCents: number;
  resolvedUnitCostCents: number | null;
  promoGroupId: string | null;
  tier: PointsTierId;
  priority: number;
  realTimeMarginBps: number | null;
  rebateRate: number;
  redemptionCapRate: number;
  maxRebateRedeemPoints: number;
  badgeGroup: PointsBadgeGroup;
  badgeLabel: string;
}

export type DualWalletSource = 'personal' | 'group';

export interface DualWalletCheckoutInput {
  lines: readonly CheckoutTierLineInput[];
  policy: PointsTierPolicy;
  walletSource?: DualWalletSource;
  personalRebatePoints: number;
  groupRebatePoints?: number;
  requestedRebatePoints: number;
  personalCashWalletCents?: number;
  groupCashWalletCents?: number;
  requestedCashWalletCents?: number;
}

export interface DualWalletLineAllocation extends EvaluatedLineTier {
  redeemedRebatePoints: number;
  cashWalletCentsAllocated: number;
  externalCashPaidCents: number;
  rebateBasisCents: number;
  earnedRebatePoints: number;
}

export interface StorefrontPointsBadge {
  lineId: string;
  badgeGroup: PointsBadgeGroup;
  badgeLabel: string;
  greenTierLabel: string | null;
  maxRedemptionCapPct: number;
  rebatePct: number;
  estimatedRebatePoints: number;
}

export interface DualWalletCheckoutAllocation {
  policyVersion: string;
  walletSource: DualWalletSource;
  lines: DualWalletLineAllocation[];
  storefrontBadges: StorefrontPointsBadge[];
  totals: {
    linePayableCents: number;
    maxOrderRebateRedeemPoints: number;
    redeemedRebatePoints: number;
    personalRebatePointsUsed: number;
    groupRebatePointsUsed: number;
    cashWalletCentsUsed: number;
    personalCashWalletCentsUsed: number;
    groupCashWalletCentsUsed: number;
    externalCashPaidCents: number;
    earnedRebatePoints: number;
  };
}

export interface LinePartialReturnReversalInput {
  lineQuantity: number;
  previouslyReturnedQty: number;
  returnQty: number;
  linePayableCents: number;
  rebatePointsAllocated: number;
  cashWalletCentsAllocated: number;
  lineCashPaidCents: number;
  rebatePointsEarned: number;
  alreadyRefundedRebatePoints: number;
  alreadyRefundedCashWalletCents: number;
  alreadyRefundedExternalCashCents: number;
  alreadyClawedBackRebatePoints: number;
  availablePendingRebatePoints: number;
  availableSpendableRebatePoints: number;
}

export interface LinePartialReturnReversalResult {
  nextReturnedQty: number;
  refundRedeemedRebatePoints: number;
  refundCashWalletCents: number;
  grossExternalCashRefundCents: number;
  clawbackEarnedRebatePoints: number;
  clawbackFromPendingPoints: number;
  clawbackFromSpendablePoints: number;
  clawbackShortfallPoints: number;
  clawbackShortfallCashOffsetCents: number;
  netExternalCashRefundCents: number;
  unrecoveredClawbackPoints: number;
}

function assertSafeNonNegInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`INVALID_${label}`);
  }
  return value;
}

function validRate(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function scaledFloor(cents: number, rate: number): number {
  if (cents <= 0 || rate <= 0) return 0;
  // Convert rate to integer micro-units (1e-6) to avoid binary float boundary underflow (e.g. 88000 * 0.05).
  const microRate = Math.round(rate * 1_000_000);
  return Math.floor((cents * microRate) / 1_000_000);
}

/** Computes estimated Green Point (100 points = 1 CNY = 100 cents) using integer micro-unit flooring. */
export function calculateEstimatedRebatePoints(cents: number, rebateRate: number): number {
  return scaledFloor(cents, rebateRate);
}

/** Validates policy invariants before evaluating prices or orders. */
export function validatePointsTierPolicy(policy: PointsTierPolicy): void {
  if (policy.pointsPerYuan !== 100) {
    throw new Error('INVALID_POINTS_SCALE');
  }
  const fallbacks = [policy.missingCostFallback, policy.belowMinMarginFallback];
  for (const fb of fallbacks) {
    if (!validRate(fb.rebateRate) || !validRate(fb.redemptionCapRate)) {
      throw new Error('INVALID_FALLBACK_RATE');
    }
  }
  if (!Number.isFinite(policy.belowMinMarginFallback.maxMarginInclusive)) {
    throw new Error('INVALID_MIN_MARGIN_BOUND');
  }
  if (!policy.tiers.length) {
    throw new Error('EMPTY_TIER_POLICY');
  }

  let prevMax = policy.belowMinMarginFallback.maxMarginInclusive;
  for (const tier of policy.tiers) {
    if (!validRate(tier.rebateRate) || !validRate(tier.redemptionCapRate)) {
      throw new Error(`INVALID_TIER_RATE:${tier.id}`);
    }
    const combined = tier.redemptionCapRate + (1 - tier.redemptionCapRate) * tier.rebateRate;
    if (combined >= 1) {
      throw new Error(`UNSAFE_COMBINED_CONCESSION:${tier.id}`);
    }
    if (Math.abs(tier.marginMinExclusive - prevMax) > 1e-9 || tier.marginMaxInclusive <= tier.marginMinExclusive) {
      throw new Error(`INVALID_TIER_MARGIN_BAND:${tier.id}`);
    }
    prevMax = tier.marginMaxInclusive;
  }
}

/**
 * Resolves SKU unit cost in tax-inclusive integer cents.
 * Fails closed (`null` -> `DATA_MISSING_COST`) whenever cost or VAT provenance is missing,
 * or when a variant has a different pack size or price without its own `variantCostCents`.
 */
export function resolveTaxInclusiveUnitCostCents(input: SkuCostResolutionInput): number | null {
  let rawCostCents: number | null = null;

  if (
    input.promoCostOverrideCents != null
    && Number.isSafeInteger(input.promoCostOverrideCents)
    && input.promoCostOverrideCents >= 0
    && typeof input.promoCostOverrideRef === 'string'
    && input.promoCostOverrideRef.trim().length > 0
  ) {
    rawCostCents = input.promoCostOverrideCents;
  } else if (input.variantId) {
    if (input.variantCostCents != null && Number.isSafeInteger(input.variantCostCents) && input.variantCostCents > 0) {
      rawCostCents = input.variantCostCents;
    } else if (
      input.allowSamePriceParentFallback
      && (input.variantBaseQuantity ?? 1) === 1
      && input.variantPriceCents != null
      && input.productPriceCents != null
      && input.variantPriceCents === input.productPriceCents
      && input.productCostCents != null
      && Number.isSafeInteger(input.productCostCents)
      && input.productCostCents > 0
    ) {
      rawCostCents = input.productCostCents;
    }
  } else if (input.productCostCents != null && Number.isSafeInteger(input.productCostCents) && input.productCostCents > 0) {
    rawCostCents = input.productCostCents;
  }

  if (rawCostCents === null) return null;

  if (input.costTaxBasis === 'excluded') {
    const vat = input.costVatRate;
    if (typeof vat !== 'number' || !Number.isFinite(vat) || vat < 0 || vat > 1) {
      return null;
    }
    return Math.round(rawCostCents * (1 + vat));
  }

  return rawCostCents;
}

function getTierDescriptor(tierId: PointsTierId, policy: PointsTierPolicy): {
  priority: number;
  rebateRate: number;
  redemptionCapRate: number;
  badgeGroup: PointsBadgeGroup;
  badgeLabel: string;
} {
  if (tierId === 'DATA_MISSING_COST') {
    return { priority: 0, ...policy.missingCostFallback };
  }
  if (tierId === 'BELOW_T1_RISK') {
    return { priority: -1, ...policy.belowMinMarginFallback };
  }
  const found = policy.tiers.find((t) => t.id === tierId);
  if (!found) {
    throw new Error(`UNKNOWN_TIER_ID:${tierId}`);
  }
  return found;
}

/** Classifies a real-time margin ratio (e.g. 0.2308 = 23.08%) into T1-T8 / BELOW_T1_RISK. */
export function classifyRealTimeMargin(marginRatio: number, policy: PointsTierPolicy): PointsTierId {
  if (!Number.isFinite(marginRatio) || marginRatio <= policy.belowMinMarginFallback.maxMarginInclusive + 1e-12) {
    return 'BELOW_T1_RISK';
  }
  for (const tier of policy.tiers) {
    if (marginRatio > tier.marginMinExclusive - 1e-12 && marginRatio <= tier.marginMaxInclusive + 1e-12) {
      return tier.id;
    }
  }
  return policy.tiers[policy.tiers.length - 1].id;
}

function buildEvaluatedLine(
  line: CheckoutTierLineInput,
  resolvedUnitCostCents: number | null,
  tierId: PointsTierId,
  marginBps: number | null,
  policy: PointsTierPolicy,
): EvaluatedLineTier {
  const desc = getTierDescriptor(tierId, policy);
  return {
    lineId: line.lineId,
    quantity: line.quantity,
    linePayableCents: line.linePayableCents,
    resolvedUnitCostCents,
    promoGroupId: line.promoGroupId ?? null,
    tier: tierId,
    priority: desc.priority,
    realTimeMarginBps: marginBps,
    rebateRate: desc.rebateRate,
    redemptionCapRate: desc.redemptionCapRate,
    maxRebateRedeemPoints: scaledFloor(line.linePayableCents, desc.redemptionCapRate),
    badgeGroup: desc.badgeGroup,
    badgeLabel: desc.badgeLabel,
  };
}

/**
 * Evaluates real-time T1-T8 tiers for all cart lines, amortizing promo groups
 * (buy-N-get-M, gift, addon bundles) together so gifts dilute the trigger group margin.
 */
export function evaluateCartMarginTiers(
  lines: readonly CheckoutTierLineInput[],
  policy: PointsTierPolicy,
): EvaluatedLineTier[] {
  validatePointsTierPolicy(policy);

  const seenIds = new Set<string>();
  const resolvedCosts = new Map<string, number | null>();
  const groups = new Map<string, CheckoutTierLineInput[]>();

  for (const line of lines) {
    if (!line.lineId || seenIds.has(line.lineId)) {
      throw new Error(`DUPLICATE_OR_EMPTY_LINE_ID:${line.lineId}`);
    }
    seenIds.add(line.lineId);
    assertSafeNonNegInt(line.quantity, 'LINE_QUANTITY');
    if (line.quantity < 1) throw new Error('INVALID_LINE_QUANTITY');
    assertSafeNonNegInt(line.linePayableCents, 'LINE_PAYABLE_CENTS');

    const unitCost = resolveTaxInclusiveUnitCostCents(line.costInput);
    resolvedCosts.set(line.lineId, unitCost);
    if (line.promoGroupId) {
      const grp = groups.get(line.promoGroupId) ?? [];
      grp.push(line);
      groups.set(line.promoGroupId, grp);
    }
  }

  const groupOutcomes = new Map<string, { tier: PointsTierId; marginBps: number | null }>();
  for (const [gid, grp] of groups) {
    const hasMissingOrUnquoted = grp.some(
      (l) => resolvedCosts.get(l.lineId) === null || (l.pricingMode === 'inquiry' && !l.inquiryQuoteConfirmed),
    );
    if (hasMissingOrUnquoted) {
      groupOutcomes.set(gid, { tier: 'DATA_MISSING_COST', marginBps: null });
      continue;
    }
    const grpPayable = grp.reduce((sum, l) => sum + l.linePayableCents, 0);
    const grpCost = grp.reduce((sum, l) => sum + (resolvedCosts.get(l.lineId) ?? 0) * l.quantity, 0);
    if (grpPayable <= 0) {
      groupOutcomes.set(gid, { tier: 'BELOW_T1_RISK', marginBps: -10000 });
      continue;
    }
    const margin = (grpPayable - grpCost) / grpPayable;
    groupOutcomes.set(gid, {
      tier: classifyRealTimeMargin(margin, policy),
      marginBps: Math.round(margin * 10000),
    });
  }

  return lines.map((line) => {
    const unitCost = resolvedCosts.get(line.lineId) ?? null;
    if (line.promoGroupId) {
      const outcome = groupOutcomes.get(line.promoGroupId)!;
      return buildEvaluatedLine(line, unitCost, outcome.tier, outcome.marginBps, policy);
    }
    if (unitCost === null || (line.pricingMode === 'inquiry' && !line.inquiryQuoteConfirmed)) {
      return buildEvaluatedLine(line, unitCost, 'DATA_MISSING_COST', null, policy);
    }
    if (line.linePayableCents <= 0) {
      return buildEvaluatedLine(line, unitCost, 'BELOW_T1_RISK', -10000, policy);
    }
    const margin = (line.linePayableCents - unitCost * line.quantity) / line.linePayableCents;
    return buildEvaluatedLine(
      line,
      unitCost,
      classifyRealTimeMargin(margin, policy),
      Math.round(margin * 10000),
      policy,
    );
  });
}

/** Maps internal T1–T8b tier IDs to customer-safe Green 1–8 labels (never exposes internal codes). */
export function toCustomerGreenTierLabel(tier: PointsTierId): string | null {
  switch (tier) {
    case 'T1':
    case 'DATA_MISSING_COST':
      return 'Green 1';
    case 'T2':
      return 'Green 2';
    case 'T3':
      return 'Green 3';
    case 'T4':
      return 'Green 4';
    case 'T5':
      return 'Green 5';
    case 'T6':
      return 'Green 6';
    case 'T7':
      return 'Green 7';
    case 'T8':
    case 'T8a':
    case 'T8b':
      return 'Green 8';
    case 'BELOW_T1_RISK':
      return null;
  }
}

/** Public storefront badge projection: strictly strips cost and margin bps. */
export function toStorefrontPointsBadge(
  evaluated: Pick<
    EvaluatedLineTier,
    'lineId' | 'badgeGroup' | 'badgeLabel' | 'redemptionCapRate' | 'rebateRate' | 'linePayableCents'
  > & { tier?: PointsTierId; earnedRebatePoints?: number },
): StorefrontPointsBadge {
  const estimatedRebatePoints =
    evaluated.earnedRebatePoints ?? scaledFloor(evaluated.linePayableCents, evaluated.rebateRate);
  const greenTierLabel =
    evaluated.tier && (evaluated.rebateRate > 0 || estimatedRebatePoints > 0)
      ? toCustomerGreenTierLabel(evaluated.tier)
      : null;
  return {
    lineId: evaluated.lineId,
    badgeGroup: evaluated.badgeGroup,
    badgeLabel: evaluated.badgeLabel,
    greenTierLabel,
    maxRedemptionCapPct: Math.round(evaluated.redemptionCapRate * 10000) / 100,
    rebatePct: Math.round(evaluated.rebateRate * 10000) / 100,
    estimatedRebatePoints,
  };
}

/**
 * Allocates rebate points in T8 -> T1 order (preserving staple invoice prices),
 * then allocates isolated prepaid cash wallet without tier caps, and computes
 * new rebate points strictly on cash-paid amounts.
 */
export function allocateDualWalletCheckout(input: DualWalletCheckoutInput): DualWalletCheckoutAllocation {
  const walletSource: DualWalletSource = input.walletSource ?? 'personal';
  const personalRebateBal = assertSafeNonNegInt(input.personalRebatePoints, 'PERSONAL_REBATE_POINTS');
  const groupRebateBal = assertSafeNonNegInt(input.groupRebatePoints ?? 0, 'GROUP_REBATE_POINTS');
  const requestedRebate = assertSafeNonNegInt(input.requestedRebatePoints, 'REQUESTED_REBATE_POINTS');
  const personalCashBal = assertSafeNonNegInt(input.personalCashWalletCents ?? 0, 'PERSONAL_CASH_WALLET');
  const groupCashBal = assertSafeNonNegInt(input.groupCashWalletCents ?? 0, 'GROUP_CASH_WALLET');
  const requestedCash = assertSafeNonNegInt(input.requestedCashWalletCents ?? 0, 'REQUESTED_CASH_WALLET');

  // Strict single-source rule: an order draws from either personal OR research-group wallets, never mixed.
  const activeRebatePool = walletSource === 'group' ? groupRebateBal : personalRebateBal;
  const activeCashPool = walletSource === 'group' ? groupCashBal : personalCashBal;

  const evaluated = evaluateCartMarginTiers(input.lines, input.policy);
  const byLineId = new Map<string, DualWalletLineAllocation>();
  for (const item of evaluated) {
    byLineId.set(item.lineId, {
      ...item,
      redeemedRebatePoints: 0,
      cashWalletCentsAllocated: 0,
      externalCashPaidCents: item.linePayableCents,
      rebateBasisCents: item.linePayableCents,
      earnedRebatePoints: 0,
    });
  }

  // Phase A: Allocate rebate points strictly in descending T8 -> T1 priority.
  const ordered = [...byLineId.values()].sort(
    (a, b) =>
      b.priority - a.priority
      || (b.realTimeMarginBps ?? -1_000_000) - (a.realTimeMarginBps ?? -1_000_000)
      || b.linePayableCents - a.linePayableCents
      || a.lineId.localeCompare(b.lineId),
  );

  let rebateBudget = Math.min(requestedRebate, activeRebatePool);
  let totalRebateUsed = 0;
  for (const line of ordered) {
    if (rebateBudget <= 0) break;
    const alloc = Math.min(rebateBudget, line.maxRebateRedeemPoints);
    line.redeemedRebatePoints = alloc;
    rebateBudget -= alloc;
    totalRebateUsed += alloc;
  }

  // Phase B: Allocate isolated prepaid cash wallet across remaining payables (no tier cap).
  let cashBudget = Math.min(requestedCash, activeCashPool);
  let totalCashWalletUsed = 0;
  for (const line of ordered) {
    const afterRebate = line.linePayableCents - line.redeemedRebatePoints;
    const cashAlloc = Math.min(cashBudget, afterRebate);
    line.cashWalletCentsAllocated = cashAlloc;
    cashBudget -= cashAlloc;
    totalCashWalletUsed += cashAlloc;
  }

  // Phase C: Compute cash-paid amount and newly earned rebate points per line.
  let totalPayable = 0;
  let maxOrderRebateRedeemPoints = 0;
  let totalExternalCash = 0;
  let totalEarnedRebate = 0;
  const finalLines: DualWalletLineAllocation[] = evaluated.map((orig) => {
    const line = byLineId.get(orig.lineId)!;
    const afterRebate = line.linePayableCents - line.redeemedRebatePoints;
    line.externalCashPaidCents = afterRebate - line.cashWalletCentsAllocated;
    line.rebateBasisCents = input.policy.cashWalletEarnsRebate ? afterRebate : line.externalCashPaidCents;
    line.earnedRebatePoints = scaledFloor(line.rebateBasisCents, line.rebateRate);

    totalPayable += line.linePayableCents;
    maxOrderRebateRedeemPoints += line.maxRebateRedeemPoints;
    totalExternalCash += line.externalCashPaidCents;
    totalEarnedRebate += line.earnedRebatePoints;
    return line;
  });

  const personalRebatePointsUsed = walletSource === 'personal' ? totalRebateUsed : 0;
  const groupRebatePointsUsed = walletSource === 'group' ? totalRebateUsed : 0;
  const personalCashWalletCentsUsed = walletSource === 'personal' ? totalCashWalletUsed : 0;
  const groupCashWalletCentsUsed = walletSource === 'group' ? totalCashWalletUsed : 0;

  return {
    policyVersion: input.policy.version,
    walletSource,
    lines: finalLines,
    storefrontBadges: finalLines.map(toStorefrontPointsBadge),
    totals: {
      linePayableCents: totalPayable,
      maxOrderRebateRedeemPoints,
      redeemedRebatePoints: totalRebateUsed,
      personalRebatePointsUsed,
      groupRebatePointsUsed,
      cashWalletCentsUsed: totalCashWalletUsed,
      personalCashWalletCentsUsed,
      groupCashWalletCentsUsed,
      externalCashPaidCents: totalExternalCash,
      earnedRebatePoints: totalEarnedRebate,
    },
  };
}

function cumulativeRatioShare(total: number, returnedQty: number, lineQty: number, alreadyProcessed: number): number {
  if (total <= 0) return 0;
  const target = returnedQty >= lineQty ? total : Math.floor((total * returnedQty) / lineQty);
  return Math.max(0, target - alreadyProcessed);
}

/**
 * Computes exact cumulative refund and earned-rebate clawback for a partial or full line return.
 * Claws back from pendingRebatePoints -> spendable rebatePoints -> cash refund offset.
 */
export function calculateLinePartialReturnReversal(
  input: LinePartialReturnReversalInput,
): LinePartialReturnReversalResult {
  const lineQty = assertSafeNonNegInt(input.lineQuantity, 'LINE_QUANTITY');
  const prevReturned = assertSafeNonNegInt(input.previouslyReturnedQty, 'PREV_RETURNED_QTY');
  const returnQty = assertSafeNonNegInt(input.returnQty, 'RETURN_QTY');
  if (lineQty < 1 || returnQty < 1 || prevReturned + returnQty > lineQty) {
    throw new Error('INVALID_RETURN_QUANTITY');
  }

  assertSafeNonNegInt(input.linePayableCents, 'LINE_PAYABLE_CENTS');
  assertSafeNonNegInt(input.rebatePointsAllocated, 'REBATE_POINTS_ALLOCATED');
  assertSafeNonNegInt(input.cashWalletCentsAllocated, 'CASH_WALLET_ALLOCATED');
  assertSafeNonNegInt(input.lineCashPaidCents, 'LINE_CASH_PAID_CENTS');
  assertSafeNonNegInt(input.rebatePointsEarned, 'REBATE_POINTS_EARNED');
  assertSafeNonNegInt(input.alreadyRefundedRebatePoints, 'ALREADY_REFUNDED_REBATE');
  assertSafeNonNegInt(input.alreadyRefundedCashWalletCents, 'ALREADY_REFUNDED_CASH_WALLET');
  assertSafeNonNegInt(input.alreadyRefundedExternalCashCents, 'ALREADY_REFUNDED_EXT_CASH');
  assertSafeNonNegInt(input.alreadyClawedBackRebatePoints, 'ALREADY_CLAWED_BACK');

  const nextReturnedQty = prevReturned + returnQty;
  const refundRedeemedRebatePoints = cumulativeRatioShare(
    input.rebatePointsAllocated,
    nextReturnedQty,
    lineQty,
    input.alreadyRefundedRebatePoints,
  );
  const refundCashWalletCents = cumulativeRatioShare(
    input.cashWalletCentsAllocated,
    nextReturnedQty,
    lineQty,
    input.alreadyRefundedCashWalletCents,
  );
  const grossExternalCashRefundCents = cumulativeRatioShare(
    input.lineCashPaidCents,
    nextReturnedQty,
    lineQty,
    input.alreadyRefundedExternalCashCents,
  );
  const clawbackEarnedRebatePoints = cumulativeRatioShare(
    input.rebatePointsEarned,
    nextReturnedQty,
    lineQty,
    input.alreadyClawedBackRebatePoints,
  );

  // Clawback waterfall: pending rebate first, then spendable rebate, then cash offset (1 pt = 1 cent).
  let remClawback = clawbackEarnedRebatePoints;
  const pendingAvail = assertSafeNonNegInt(input.availablePendingRebatePoints, 'PENDING_REBATE');
  const spendableAvail = assertSafeNonNegInt(input.availableSpendableRebatePoints, 'SPENDABLE_REBATE');

  const clawbackFromPendingPoints = Math.min(remClawback, pendingAvail);
  remClawback -= clawbackFromPendingPoints;
  const clawbackFromSpendablePoints = Math.min(remClawback, spendableAvail);
  remClawback -= clawbackFromSpendablePoints;

  const clawbackShortfallPoints = remClawback;
  const clawbackShortfallCashOffsetCents = Math.min(clawbackShortfallPoints, grossExternalCashRefundCents);
  const netExternalCashRefundCents = grossExternalCashRefundCents - clawbackShortfallCashOffsetCents;
  const unrecoveredClawbackPoints = clawbackShortfallPoints - clawbackShortfallCashOffsetCents;

  return {
    nextReturnedQty,
    refundRedeemedRebatePoints,
    refundCashWalletCents,
    grossExternalCashRefundCents,
    clawbackEarnedRebatePoints,
    clawbackFromPendingPoints,
    clawbackFromSpendablePoints,
    clawbackShortfallPoints,
    clawbackShortfallCashOffsetCents,
    netExternalCashRefundCents,
    unrecoveredClawbackPoints,
  };
}
