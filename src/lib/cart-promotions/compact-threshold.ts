import { promotionSkuKey } from '@/data/promotion-foundation';
import type { QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';
import type { UnifiedLegacySourceLine } from './service';
import type { AddonRuleConfig, GiftRuleConfig } from './types';
import { isEligibleMainProduct } from './detect';
import { isAddonProduct, isGiftProduct } from './matching';

type Rule = AddonRuleConfig | GiftRuleConfig;
type Claims = QualifiedPlanCandidate['lines'];
type Bands = NonNullable<Claims[number]['priceBands']>;
type Selections = NonNullable<QualifiedPlanCandidate['addonSelection']>['selections'];
type State = { mask: bigint; units: number; savings: bigint; claims: Claims; selections: Selections };
type Charge = (units: number) => void;
const empty: State = { mask: BigInt(0), units: 0, savings: BigInt(0), claims: [], selections: [] };
const bySku = (left: Claims[number], right: Claims[number]) => {
  const a = promotionSkuKey(left);
  const b = promotionSkuKey(right);
  return a < b ? -1 : a > b ? 1 : 0;
};

export function thresholdRulePotential(line: UnifiedLegacySourceLine, rule: Rule) {
  const unmarked = !line.isQuickOrder && !line.promoMark;
  const main = unmarked && (rule.type === 'addon' ? isEligibleMainProduct(rule, line.product)
    : (!rule.eligibleBrand || line.product.brand === rule.eligibleBrand)
      && (!rule.eligibleTerms?.length || rule.eligibleTerms.some((term) => line.product.catalogNumber.startsWith(term))));
  const eligible = !line.isQuickOrder && (!line.promoMark || line.promoMark.ruleId === rule.id)
    && (rule.type === 'addon' ? isAddonProduct(rule, line.product) : isGiftProduct(rule, line.product));
  const auto = rule.type === 'gift' || (rule.sharedQuotaMode !== 'selection' && !rule.addonOptions?.length);
  const benefit = eligible && (Boolean(line.promoMark) || (auto && line.product.serverVerified !== false && Number.isFinite(line.product.price)
    && (line.product.price ?? 0) > 0 && (line.product.price ?? 0) >= (rule.type === 'gift' ? 0 : rule.addonPrice)));
  return { main, benefit };
}

export function compareLegacyPartialClaims(left: Claims, right: Claims) {
  // Model the original allocation's escaping and order. Every completed
  // candidate has at least one claim. Its next item starts with a comma if
  // we have a common prefix, and that comma sorts before the closing bracket.
  // Treat even an empty partial list as an end marker, since the same future
  // claims may later be merged into both lists in SKU order.
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] === right[index]) continue;
    const a = JSON.stringify(JSON.stringify(left[index]));
    const b = JSON.stringify(JSON.stringify(right[index]));
    if (a !== b) return a < b ? -1 : 1;
  }
  return right.length - left.length;
}

function dominates(left: State, right: State) {
  if (left.savings !== right.savings) return left.savings > right.savings;
  const claims = compareLegacyPartialClaims(left.claims, right.claims);
  if (claims) return claims < 0;
  return JSON.stringify(JSON.stringify(left.selections)) < JSON.stringify(JSON.stringify(right.selections));
}

function insert(frontier: Map<string, State>, state: State) {
  const key = JSON.stringify([state.units, String(state.mask)]);
  const other = frontier.get(key);
  if (!other || dominates(state, other)) frontier.set(key, state);
}

function minimumDecimal(first: number, last: number) {
  let best = String(first);
  for (let power = 1; power <= last; power *= 10) {
    const value = Math.max(first, power);
    if (value <= last && value < power * 10 && String(value) < best) best = String(value);
  }
  return Number(best);
}

function giftContribution(line: UnifiedLegacySourceLine, rule: GiftRuleConfig) {
  if (!rule.specGifts?.length) return line.quantity;
  const specification = (line.product.spec ?? line.product.catalogNumber).toLowerCase().replace(/\s/g, '');
  const match = rule.specGifts.find((item) => item.spec.toLowerCase().replace(/\s/g, '') === specification)
    ?? rule.specGifts.find((item) => specification.includes(item.spec.toLowerCase().replace(/\s/g, '')));
  return match ? Math.floor(line.quantity / match.minQuantity) * match.giftQuantity : 0;
}

/**
 * Exact DP for separate qualifying and benefit rows. States retain occupied
 * external SKU keys, so a local dominance comparison cannot remove a choice
 * needed by a different rule. The legacy fallback handles overlapping roles,
 * source splitting, per-product gift limits and selection-witness interactions.
 */
export function compactLegacyThreshold(lines: UnifiedLegacySourceLine[], rule: Rule, externallyContended: ReadonlySet<string>,
  charge: Charge, allocateBands: (quantity: number, subtotal: number, source: 'ordinary' | 'promotion', sourceId?: string) => Bands)
  : QualifiedPlanCandidate[] | undefined {
  if (rule.type === 'addon' ? rule.sharedQuotaGroup || rule.fixedPriceQualifierRuleId : rule.sameProduct) return;
  if (!Number.isSafeInteger(rule.minQuantity) || rule.minQuantity <= 0
    || (rule.type === 'gift' && (rule.specGifts ?? []).some((item) => !Number.isSafeInteger(item.minQuantity)
      || item.minQuantity <= 0 || !Number.isSafeInteger(item.giftQuantity) || item.giftQuantity < 0))) throw new Error('UNIFIED_STATIC_RULE_INVALID');

  const counts = new Map<string, number>();
  for (const line of lines) {
    const key = promotionSkuKey(line);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const main: UnifiedLegacySourceLine[] = [];
  const benefits: UnifiedLegacySourceLine[] = [];
  for (const line of lines) {
    const potential = thresholdRulePotential(line, rule);
    if (!potential.main && !potential.benefit) continue;
    if (line.unitPriceCents === null || (potential.main && potential.benefit) || counts.get(promotionSkuKey(line)) !== 1) return;
    if (!line.id || !Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0
      || !Number.isSafeInteger(line.unitPriceCents * line.quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
    (potential.main ? main : benefits).push(line);
  }
  if (!main.length || !benefits.length) return [];

  // Different product identifiers decide the claim comparison before price
  // fields. Verify that SKU order agrees with that comparison even for IDs
  // containing quotes or backslashes. Otherwise use the exact fallback.
  const inOrder = [...main, ...benefits].sort(bySku);
  const ids = inOrder.map((line) => JSON.stringify(JSON.stringify({ productId: line.productId, variantId: line.variantId })));
  if (ids.some((id, index) => index > 0 && id <= ids[index - 1])) return;
  const position = new Map(inOrder.filter((line) => externallyContended.has(promotionSkuKey(line)))
    .map((line, index) => [promotionSkuKey(line), BigInt(1) << BigInt(index)]));
  const maskFor = (line: UnifiedLegacySourceLine) => position.get(promotionSkuKey(line)) ?? BigInt(0);
  const selection = rule.type === 'addon' && (rule.sharedQuotaMode === 'selection' || Boolean(rule.addonOptions?.length));
  const uses = benefits.map((line) => {
    const option = rule.type === 'addon' ? rule.addonOptions?.find((item) => item.catalogNumber === line.product.catalogNumber
      && (!line.promoMark?.choice || line.promoMark.choice === item.catalogNumber)) : undefined;
    if (rule.type === 'addon' && rule.addonOptions?.length && (!option || line.promoMark?.choice !== option.catalogNumber)) throw new Error('ADDON_PRODUCT_INVALID');
    const perSelection = option?.quantity ?? (rule.type === 'addon' ? rule.addonQuantityPerTrigger ?? 1 : 1);
    if (!Number.isSafeInteger(perSelection) || perSelection <= 0 || (selection && line.quantity % perSelection !== 0)) throw new Error('ADDON_QUOTA_EXCEEDED');
    return { line, option, perSelection, demand: selection ? line.quantity / perSelection : line.quantity };
  });
  const maximumDemand = uses.reduce((sum, row) => sum + row.demand, 0);
  const multiplier = rule.type === 'gift' ? rule.maxGiftsPerTrigger ?? 1 : selection ? 1 : rule.maxAddonsPerTrigger ?? 1;
  if (!Number.isSafeInteger(maximumDemand)) throw new Error('INVALID_PROMOTION_AMOUNT');
  if (!Number.isSafeInteger(multiplier) || multiplier < 1) return;
  const specGift = rule.type === 'gift' && Boolean(rule.specGifts?.length);
  const thresholdCap = specGift ? maximumDemand : Math.ceil(maximumDemand / multiplier) * rule.minQuantity;
  if (!Number.isSafeInteger(thresholdCap)) return;
  const promotionId = 'legacy-cart:' + rule.id;
  const mainKeys = new Set(main.map(promotionSkuKey));
  const candidateFor = (state: State): QualifiedPlanCandidate => {
    const addonSelection = rule.type === 'addon' ? { ruleId: promotionId, selections: state.selections } : undefined;
    const qualifierSourceLineIds = state.claims.flatMap((claim) =>
      mainKeys.has(promotionSkuKey(claim)) ? [claim.priceBands![0].sourceLineId!] : []);
    return { promotionId, qualified: true, lines: state.claims, allocationId: JSON.stringify(addonSelection
      ? [state.claims, null, addonSelection] : state.claims), qualifierSourceLineIds, ...(addonSelection ? { addonSelection } : {}) };
  };
  const claim = (line: UnifiedLegacySourceLine, paid: number, role: 'benefit' | 'qualifier', priceBands: Bands) =>
    ({ productId: line.productId, variantId: line.variantId, quantity: line.quantity, totalAfterCents: paid, role, priceBands });

  let qualifiers = new Map<string, State>([['0', empty]]);
  for (const line of main) {
    const contribution = rule.type === 'gift' ? giftContribution(line, rule) : line.quantity;
    const unit = line.unitPriceCents!;
    const qualifier = claim(line, unit * line.quantity, 'qualifier',
      [{ unitCents: unit, quantity: line.quantity, source: 'ordinary', sourceLineId: line.id }]);
    const next = new Map<string, State>();
    for (const state of qualifiers.values()) {
      charge(2 + state.claims.length);
      insert(next, state);
      insert(next, { ...state, mask: state.mask | maskFor(line),
        units: Math.min(thresholdCap, state.units + contribution), claims: [...state.claims, qualifier].sort(bySku) });
    }
    qualifiers = next;
  }

  function benefitPlans(quota: number) {
    let frontier = new Map<string, State>([['0', empty]]);
    for (const { line, option, perSelection, demand } of uses) {
      const next = new Map<string, State>();
      const unit = line.unitPriceCents!;
      const original = unit * line.quantity;
      for (const state of frontier.values()) {
        charge(1);
        insert(next, state);
        const available = quota - state.units;
        if (selection && demand > available) continue;
        const maximum = Math.min(line.quantity, available);
        const include = (marked: number) => {
          charge(1 + state.claims.length + state.selections.length);
          const benefit = selection ? line.quantity : Math.min(marked, available);
          const saved = rule.type === 'gift' ? unit * benefit
            : Math.round((option ? Math.max(0, unit / 100 * benefit - option.price * Math.ceil(benefit / perSelection))
              : Math.max(0, unit / 100 - rule.addonPrice) * benefit) * 100);
          if (!Number.isSafeInteger(saved) || saved < 0 || saved > original) throw new Error('INVALID_PROMOTION_AMOUNT');
          const ordinary: Bands = line.quantity > benefit ? [{ unitCents: unit, quantity: line.quantity - benefit,
            source: 'ordinary', sourceLineId: line.id }] : [];
          const priceBands: Bands = rule.type === 'gift' ? [...ordinary, ...(benefit ? [{
            unitCents: 0, quantity: benefit, source: 'promotion' as const, sourceLineId: line.id,
          }] : [])] : [...(benefit ? allocateBands(benefit, unit * benefit - saved, saved ? 'promotion' : 'ordinary', line.id) : []), ...ordinary];
          const selections = rule.type === 'gift' ? state.selections : [...state.selections, { sourceLineId: line.id!,
            productId: line.productId, variantId: line.variantId, quantity: marked, perSelection }];
          const claims = [...state.claims, claim(line, original - saved, saved ? 'benefit' : 'qualifier', priceBands)].sort(bySku);
          insert(next, { mask: state.mask | maskFor(line), units: state.units + (selection ? demand : benefit),
            savings: state.savings + BigInt(saved), claims, selections });
        };
        if (line.promoMark) include(line.quantity);
        else {
          for (let marked = 1; marked <= maximum; marked++) include(marked);
          if (maximum < line.quantity) include(minimumDecimal(maximum + 1, line.quantity));
        }
      }
      frontier = next;
    }
    return frontier;
  }

  const byQuota = new Map<number, Map<string, State>>();
  const best = new Map<bigint, State>();
  for (const qualifier of qualifiers.values()) {
    const quota = Math.min(maximumDemand, specGift ? qualifier.units : Math.floor(qualifier.units / rule.minQuantity) * multiplier);
    if (!quota) continue;
    let offer = byQuota.get(quota);
    if (!offer) {
      offer = benefitPlans(quota);
      byQuota.set(quota, offer);
    }
    for (const benefit of offer.values()) {
      charge(1 + qualifier.claims.length + benefit.claims.length);
      if (!benefit.savings) continue;
      const mask = qualifier.mask | benefit.mask;
      const candidate = { ...benefit, mask, claims: [...qualifier.claims, ...benefit.claims].sort(bySku) };
      const incumbent = best.get(mask);
      if (!incumbent || dominates(candidate, incumbent)) best.set(mask, candidate);
    }
  }
  return [...best.values()].map(candidateFor);
}
