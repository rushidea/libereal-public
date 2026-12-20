import {
  evaluateCartMarginTiers,
  toStorefrontPointsBadge,
  type PointsBadgeGroup,
  type PointsTierPolicy,
} from '@/lib/points-tier-engine';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';

/** Customer-safe storefront points badge view (never includes cost, tier ID, or margin bps). */
export interface StorefrontPointsBadgeView {
  badgeGroup: PointsBadgeGroup;
  badgeLabel: string;
  greenTierLabel: string | null;
  maxRedemptionCapPct: number;
  rebatePct: number;
  estimatedRebatePoints: number;
}

export const POINTS_BADGE_TONE_CLASSES: Record<PointsBadgeGroup, string> = {
  none: 'border-slate-300/70 bg-slate-100/75 text-slate-600 dark:border-slate-600/60 dark:bg-slate-800/70 dark:text-slate-300',
  basic: 'border-slate-300/80 bg-slate-100/85 text-slate-700 dark:border-slate-600/70 dark:bg-slate-800/80 dark:text-slate-200',
  value: 'border-brand-300/70 bg-brand-50/85 text-brand-700 dark:border-brand-700/60 dark:bg-brand-950/60 dark:text-brand-300',
  vip: 'border-amber-300/80 bg-amber-50/85 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300',
};

function toPositiveCents(yuan?: number | null): number | null {
  if (yuan == null || !Number.isFinite(yuan) || yuan <= 0) return null;
  const cents = Math.round(yuan * 100);
  return cents > 0 ? cents : null;
}

/**
 * Computes a customer-safe points value badge from authoritative server pricing & cost data.
 * Returns `null` when price is missing/non-positive or active policy grants 0% cap & 0% rebate.
 */
export function computeStorefrontPointsBadge(args: {
  salePriceYuan?: number | null;
  costPriceYuan?: number | null;
  productCostYuan?: number | null;
  variantCostYuan?: number | null;
  variantId?: string | null;
  productPriceYuan?: number | null;
  variantBaseQuantity?: number | null;
  costTaxBasis?: string | null;
  costVatRate?: number | null;
  pricingMode?: string | null;
  policy?: PointsTierPolicy;
}): StorefrontPointsBadgeView | null {
  const saleCents = toPositiveCents(args.salePriceYuan);
  if (saleCents == null) return null;

  const policy = args.policy ?? getActivePointsTierPolicy();
  const variantCostCents = args.variantId ? toPositiveCents(args.variantCostYuan ?? args.costPriceYuan) : null;
  const productCostCents = toPositiveCents(args.productCostYuan ?? (args.variantId ? null : args.costPriceYuan));

  const [evaluated] = evaluateCartMarginTiers(
    [
      {
        lineId: 'preview',
        quantity: 1,
        linePayableCents: saleCents,
        pricingMode: args.pricingMode ?? 'fixed',
        inquiryQuoteConfirmed: false,
        costInput: {
          variantId: args.variantId ?? null,
          productCostCents,
          variantCostCents,
          productPriceCents: toPositiveCents(args.productPriceYuan ?? args.salePriceYuan),
          variantPriceCents: args.variantId ? saleCents : null,
          variantBaseQuantity: args.variantBaseQuantity ?? 1,
          costTaxBasis: args.costTaxBasis ?? null,
          costVatRate: args.costVatRate ?? null,
        },
      },
    ],
    policy,
  );

  if (!evaluated) return null;
  const badge = toStorefrontPointsBadge(evaluated);
  if (badge.badgeGroup === 'none' || !badge.greenTierLabel || badge.estimatedRebatePoints <= 0) {
    return null;
  }

  return {
    badgeGroup: badge.badgeGroup,
    badgeLabel: badge.badgeLabel,
    greenTierLabel: badge.greenTierLabel,
    maxRedemptionCapPct: badge.maxRedemptionCapPct,
    rebatePct: badge.rebatePct,
    estimatedRebatePoints: badge.estimatedRebatePoints,
  };
}
