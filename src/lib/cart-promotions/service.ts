/**
 * 购物车促销服务端辅助（下单 API / 定价预览 API 共用）。
 *
 * 统一入口：给定购物车行（CartLine[]，含 promoMark），
 * 评估全部活动 → 校验用评估结果 + 生成订单级负调整 + 汇总优惠总额。
 * 保证 /api/orders 与 /api/orders/pricing-preview 的优惠计算、平台费基准一致。
 */
import { PROMOTION_RULES } from './rules';
import { promotionEngine } from './engine';
import type { AddonRuleConfig, CartLine, CatalogRuleFilter, GiftRuleConfig, PriceAdjustment, RuleConfig, RuleEvaluation } from './types';
import type { PriceLookupItem, VerifiedItem } from '@/lib/pricing';
import { hasValidPromoPrice, isAddonProduct, isEligibleMainProduct, isGiftProduct, matchesAddonMainScope, matchesCatalogRule, matchesCatalogRuleFilter, normalizePromoSpec } from './matching';
import { assignAutomaticPromotions } from './automatic';
import { buyNGetMMainLines, getBuyNGetMFreeQuantities } from './strategies/buy-n-get-m';
import { promotionSkuKey } from '@/data/promotion-foundation';
import type { QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';
import { prepareUnifiedPromotionPricing } from '@/lib/unified-promotion-pricing';
import { lookupFixedPrice } from './strategies/fixed-price';
import { stackDiscountCents } from './strategies/stack-discount';
import { optionalCatalogReferenceCents } from '@/lib/promotion-catalog-pricing';
import { compactLegacyThreshold, compareLegacyPartialClaims, thresholdRulePotential } from './compact-threshold';

export type UnifiedLegacySourceLine = CartLine & { productId: string; variantId: string | null; unitPriceCents: number | null;
  legacyOverrides?: Record<string, number> };
export type UnifiedLegacyRuleEvidence = { id: string; name: string; type: RuleConfig['type']; canonicalConfig: string; exclusive: boolean; stackable: boolean; promoCode?: string };

function moneyCents(value: number): number {
  const cents = Math.round((value + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('INVALID_PROMOTION_AMOUNT');
  return cents;
}

function allocateUnitBands(quantity: number, totalCents: number, source: 'ordinary' | 'promotion', sourceLineId?: string) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(totalCents) || totalCents < 0) throw new Error('INVALID_PROMOTION_AMOUNT');
  const unit = Math.floor(totalCents / quantity); const remainder = totalCents % quantity;
  return [
    ...(remainder ? [{ unitCents: unit + 1, quantity: remainder, source, ...(sourceLineId ? { sourceLineId } : {}) }] : []),
    ...(quantity > remainder ? [{ unitCents: unit, quantity: quantity - remainder, source, ...(sourceLineId ? { sourceLineId } : {}) }] : []),
  ];
}

function legacyRuleId(rule: RuleConfig): string { return `legacy-cart:${rule.id}`; }

function hasOrdinaryPrice(line: UnifiedLegacySourceLine): boolean {
  return Number.isSafeInteger(line.unitPriceCents) && (line.unitPriceCents ?? 0) > 0 && hasValidPromoPrice(line.product.price);
}

// A legacy discount claims a complete SKU. An unpriced ordinary row of that SKU
// cannot be left as a partial claim. Explicit, verified free gifts have their own coverage path.
function withoutUnpricedPurchases(lines: UnifiedLegacySourceLine[]) {
  const unpriced = new Set(lines.filter((line) => !line.promoMark && !hasOrdinaryPrice(line)).map(promotionSkuKey));
  return unpriced.size ? lines.filter((line) => !unpriced.has(promotionSkuKey(line))) : lines;
}

function quotaCatalogFilter(rule: AddonRuleConfig): CatalogRuleFilter {
  const fields = ['matchAllInBrand', 'allowedCategories', 'allowedSubcategories', 'excludeCategories', 'excludeSubcategories',
    'allowedSpecs', 'excludeSpecs', 'nameIncludes', 'nameIncludesAny', 'excludeNameIncludes', 'excludeExactTerms', 'excludeTermPrefixes', 'excludeProductPromotionalPrice'] as const;
  return Object.fromEntries(fields.filter((key) => rule[key] !== undefined).map((key) => [key, rule[key]]));
}

function quotaCatalogFields(rule: AddonRuleConfig, product: CartLine['product']) {
  return {
    ...(rule.allowedCategories?.length || rule.excludeCategories?.length ? { category: product.category } : {}),
    ...(rule.allowedSubcategories?.length || rule.excludeSubcategories?.length ? { subcategory: product.subcategory } : {}),
    ...(rule.allowedSpecs?.length || rule.excludeSpecs?.length ? { spec: product.spec } : {}),
    ...(rule.excludeProductPromotionalPrice ? { hasProductPromotionalPrice: product.hasProductPromotionalPrice === true } : {}),
  };
}

function enumerationBudget(maxWork: number, parent?: (units: number) => void) {
  let work = 0;
  return (units = 1) => {
    work += units;
    if (!Number.isSafeInteger(work) || work > maxWork) throw new Error('PROMOTION_ENUMERATION_LIMIT');
    parent?.(units);
  };
}

function indexLegacySources(input: UnifiedLegacySourceLine[]) {
  const bySku = new Map<string, UnifiedLegacySourceLine[]>();
  for (const line of input) {
    const key = promotionSkuKey(line);
    const rows = bySku.get(key) ?? [];
    rows.push(line);
    bySku.set(key, rows);
  }
  return bySku;
}

function independentLegacyCandidates(rule: RuleConfig, lines: QualifiedPlanCandidate['lines'], budget: number): QualifiedPlanCandidate[] {
  if (lines.length > budget) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  return lines.map((line, order) => ({ promotionId: legacyRuleId(rule), qualified: true,
    allocationId: JSON.stringify([line]), independent: { order }, lines: [line] }));
}

function legacyRuleCanClaim(line: UnifiedLegacySourceLine, rule: RuleConfig) {
  if (rule.type === 'addon' || rule.type === 'gift') {
    const { main, benefit } = thresholdRulePotential(line, rule);
    return main || benefit;
  }
  if (line.isQuickOrder || line.promoMark || !hasOrdinaryPrice(line)) return false;
  if (rule.type === 'bundle') return matchesCatalogRuleFilter(line.product, rule) && rule.items.some((group) => (!group.brand || group.brand === line.product.brand)
    && group.terms.some((term) => line.product.catalogNumber.startsWith(term)));
  return rule.type !== 'coupon' && matchesCatalogRule(line.product, rule);
}

function legacyRuleCanTrigger(lines: UnifiedLegacySourceLine[], rule: RuleConfig) {
  if (rule.type !== 'addon' && rule.type !== 'gift') return true;
  let mainQuantity = 0;
  let hasBenefit = false;
  for (const line of lines) {
    const { main, benefit } = thresholdRulePotential(line, rule);
    if (main) mainQuantity += line.quantity;
    if (benefit) hasBenefit = true;
  }
  return hasBenefit && mainQuantity >= (rule.type === 'gift' && rule.specGifts?.length ? 1 : rule.minQuantity);
}

/** Add unqualified source rows as ordinary-price bands while claiming the full SKU. */
function remainingStaticSkuRows(input: UnifiedLegacySourceLine[], key: string, included: UnifiedLegacySourceLine[]): UnifiedLegacySourceLine[] {
  const all = input.filter((line) => promotionSkuKey(line) === key);
  if (new Set(all.map((line) => line.id)).size !== all.length || all.some((line) => !line.id)) throw new Error('INVALID_PROMOTION_CANDIDATE');
  const rest = all.filter((line) => !included.includes(line));
  for (const line of rest) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.unitPriceCents === null) throw new Error('PROMOTION_PRICE_COVERAGE_REQUIRED');
    if (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0) throw new Error('INVALID_PROMOTION_AMOUNT');
  }
  return rest;
}

export function canonicalLegacyRule(rule: RuleConfig): string {
  const canonical = JSON.stringify(rule, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  });
  return canonical;
}

/** Enumerate complete SKU subsets for an individual legacy stack-discount rule.
 * The rule discounts the already verified member/brand price, with the legacy
 * per-source-row rounding. A SKU is claimed in full, preventing another
 * promotion from using any of its units. Exhaustion fails, never truncates.
 */
function legacyStackOptions(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'stack-discount' }>): QualifiedPlanCandidate['lines'] {
  if (!(rule.discountRate > 0 && rule.discountRate < 1)) return [];
  lines = withoutUnpricedPurchases(lines);
  const bySku = new Map<string, UnifiedLegacySourceLine[]>();
  for (const line of lines) {
    if (line.isQuickOrder || line.promoMark || !hasOrdinaryPrice(line) || !matchesCatalogRule(line.product, rule)) continue;
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (line.unitPriceCents === null) continue;
    if (line.product.price == null || moneyCents(line.product.price) !== line.unitPriceCents) throw new Error('PROMOTION_SKU_PRICE_MISMATCH');
    if (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0) throw new Error('INVALID_PROMOTION_AMOUNT');
    const key = promotionSkuKey(line); const group = bySku.get(key) ?? [];
    group.push(line); bySku.set(key, group);
  }
  const skus = [...bySku.entries()].sort(([a], [b]) => a.localeCompare(b));
  const options: QualifiedPlanCandidate['lines'] = [];
  const originalRows = indexLegacySources(lines);
  for (const [key, rows] of skus) {
    let quantity = 0; let total = 0; let discountTotal = 0;
    const bands: NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']> = [];
    for (const row of rows) {
      const base = row.unitPriceCents! * row.quantity;
      const discount = stackDiscountCents(rule, row);
      if (!Number.isSafeInteger(base) || !Number.isSafeInteger(discount) || discount < 0 || discount > base) throw new Error('INVALID_PROMOTION_AMOUNT');
      quantity += row.quantity; total += base - discount; discountTotal += discount;
      bands.push(...allocateUnitBands(row.quantity, base - discount, discount ? 'promotion' : 'ordinary', row.id));
    }
    for (const row of remainingStaticSkuRows(originalRows.get(key)!, key, rows)) {
      quantity += row.quantity; total += row.unitPriceCents! * row.quantity;
      bands.push({ unitCents: row.unitPriceCents!, quantity: row.quantity, source: 'ordinary', sourceLineId: row.id });
    }
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(total)) throw new Error('INVALID_PROMOTION_AMOUNT');
    if (discountTotal) options.push({ productId: rows[0].productId, variantId: rows[0].variantId, quantity, totalAfterCents: total, priceBands: bands });
  }
  return options;
}

export function enumerateLegacyStackCandidates(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'stack-discount' }>, maxWork = 100000): QualifiedPlanCandidate[] {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  return independentLegacyCandidates(rule, legacyStackOptions(lines, rule), maxWork);
}

/** Preserve fixed-price lookup precedence and legacy per-source-row rounding. */
function legacyFixedOptions(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'fixed-price' }>): QualifiedPlanCandidate['lines'] {
  lines = withoutUnpricedPurchases(lines);
  const groups = new Map<string, UnifiedLegacySourceLine[]>();
  for (const line of lines) {
    if (line.isQuickOrder || line.promoMark || !hasOrdinaryPrice(line) || !matchesCatalogRule(line.product, rule)) continue;
    const price = lookupFixedPrice(rule, line);
    if (!hasValidPromoPrice(price) || line.unitPriceCents === null || line.product.price == null || price >= line.product.price) continue;
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || !Number.isSafeInteger(line.unitPriceCents)
      || line.unitPriceCents <= 0 || moneyCents(line.product.price) !== line.unitPriceCents) throw new Error('PROMOTION_SKU_PRICE_MISMATCH');
    const key = promotionSkuKey(line); const rows = groups.get(key) ?? [];
    rows.push(line); groups.set(key, rows);
  }
  const options: QualifiedPlanCandidate['lines'] = [];
  const originalRows = indexLegacySources(lines);
  for (const [key, rows] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    let quantity = 0; let total = 0; const bands: NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']> = [];
    for (const row of rows) {
      const fixed = lookupFixedPrice(rule, row)!;
      const original = row.unitPriceCents! * row.quantity;
      const discount = Math.round((row.product.price! - fixed) * row.quantity * 100);
      if (!Number.isSafeInteger(original) || !Number.isSafeInteger(discount) || discount < 0 || discount > original) throw new Error('INVALID_PROMOTION_AMOUNT');
      quantity += row.quantity; total += original - discount;
      bands.push(...allocateUnitBands(row.quantity, original - discount, discount ? 'promotion' : 'ordinary', row.id));
    }
    for (const row of remainingStaticSkuRows(originalRows.get(key)!, key, rows)) {
      quantity += row.quantity; total += row.unitPriceCents! * row.quantity;
      bands.push({ unitCents: row.unitPriceCents!, quantity: row.quantity, source: 'ordinary', sourceLineId: row.id });
    }
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
    options.push({ productId: rows[0].productId, variantId: rows[0].variantId, quantity, totalAfterCents: total, priceBands: bands });
  }
  return options;
}

export function enumerateLegacyFixedCandidates(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'fixed-price' }>, maxWork = 100000): QualifiedPlanCandidate[] {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  return independentLegacyCandidates(rule, legacyFixedOptions(lines, rule), maxWork);
}

function compactLegacyBuyN(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'buy-n-get-m' }>,
  contested: ReadonlySet<string>, charge: (units?: number) => void): QualifiedPlanCandidate[] | undefined {
  const groups = indexLegacySources(lines);
  const eligible = (buyNGetMMainLines(lines, rule) as UnifiedLegacySourceLine[]).filter(hasOrdinaryPrice);
  const orderedKeys = eligible.map(promotionSkuKey).sort();
  const encodedIds = [...eligible].sort((left, right) => {
    const a = promotionSkuKey(left); const b = promotionSkuKey(right);
    return a < b ? -1 : a > b ? 1 : 0;
  }).map((line) => JSON.stringify(JSON.stringify({ productId: line.productId, variantId: line.variantId })));
  if (eligible.some((line) => groups.get(promotionSkuKey(line))!.length !== 1)
    || encodedIds.some((id, index) => index > 0 && id <= encodedIds[index - 1])) return;
  const size = Math.max(1, rule.groupSize);
  if (!Number.isSafeInteger(size)) throw new Error('UNIFIED_STATIC_RULE_INVALID');
  for (const line of eligible) {
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents! <= 0 || line.product.price == null
      || moneyCents(line.product.price) !== line.unitPriceCents) throw new Error('PROMOTION_SKU_PRICE_MISMATCH');
    if (!Number.isSafeInteger(line.quantity * line.unitPriceCents!)) throw new Error('INVALID_PROMOTION_AMOUNT');
  }
  const bits = new Map(orderedKeys.filter((key) => contested.has(key)).map((key, index) => [key, BigInt(1) << BigInt(index)]));
  type Claim = QualifiedPlanCandidate['lines'][number];
  type State = { remainder: number; mask: bigint; savings: bigint; claims: Claim[] };
  const empty: State = { remainder: 0, mask: BigInt(0), savings: BigInt(0), claims: [] };
  let frontier = new Map<string, State>([['0/0', empty]]);
  const better = (left: State, right: State) => left.savings > right.savings || (left.savings === right.savings
    && compareLegacyPartialClaims(left.claims, right.claims) < 0);
  const ordered = [...eligible].sort((a, b) => b.product.price! - a.product.price!);
  for (const row of ordered) {
    const key = promotionSkuKey(row);
    const next = new Map(frontier);
    for (const state of frontier.values()) {
      charge(1 + state.claims.length);
      const end = BigInt(state.remainder) + BigInt(row.quantity);
      const free = Number(end / BigInt(size));
      const remainder = Number(end % BigInt(size));
      const ordinary = row.quantity - free;
      const unit = row.unitPriceCents!;
      const mask = state.mask | (bits.get(key) ?? BigInt(0));
      const priceBands: NonNullable<Claim['priceBands']> = [
        ...(ordinary ? [{ unitCents: unit, quantity: ordinary, source: 'ordinary' as const, sourceLineId: row.id }] : []),
        ...(free ? [{ unitCents: 0, quantity: free, source: 'promotion' as const, sourceLineId: row.id }] : []),
      ];
      const claim: Claim = { productId: row.productId, variantId: row.variantId, quantity: row.quantity,
        totalAfterCents: ordinary * unit, role: free ? 'benefit' : 'qualifier', priceBands };
      const claims = [...state.claims, claim].sort((a, b) => {
        const left = promotionSkuKey(a); const right = promotionSkuKey(b);
        return left < right ? -1 : left > right ? 1 : 0;
      });
      const option = { remainder, mask, savings: state.savings + BigInt(unit) * BigInt(free), claims };
      const token = String(remainder) + '/' + String(mask);
      const previous = next.get(token);
      if (!previous || better(option, previous)) next.set(token, option);
    }
    frontier = next;
  }
  const best = new Map<bigint, State>();
  for (const state of frontier.values()) {
    const existing = best.get(state.mask);
    if (state.savings > 0 && (!existing || better(state, existing))) best.set(state.mask, state);
  }
  return [...best.values()].map((state) => ({ promotionId: legacyRuleId(rule), qualified: true,
    allocationId: JSON.stringify(state.claims), lines: state.claims,
    qualifierSourceLineIds: state.claims.flatMap((claim) => claim.priceBands?.map((band) => band.sourceLineId!) ?? []) }));
}

/** Enumerate legacy buy-N alternatives before selecting any other promotion.
 * Preserve the historical positions groupSize, 2*groupSize, ... even when
 * freeCount is greater than one; changing that would rewrite existing rules.
 */
export function enumerateLegacyBuyNCandidates(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'buy-n-get-m' }>, maxWork = 100000, parentCharge?: (units: number) => void): QualifiedPlanCandidate[] {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  lines = withoutUnpricedPurchases(lines);
  const eligible = (buyNGetMMainLines(lines, rule) as UnifiedLegacySourceLine[]).filter(hasOrdinaryPrice);
  const bySku = new Map<string, UnifiedLegacySourceLine[]>();
  let quantity = 0;
  for (const line of eligible) {
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (line.unitPriceCents === null) continue;
    if (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0 || line.product.price == null
      || moneyCents(line.product.price) !== line.unitPriceCents) throw new Error('PROMOTION_SKU_PRICE_MISMATCH');
    quantity += line.quantity;
    if (!Number.isSafeInteger(quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
    const key = promotionSkuKey(line); const group = bySku.get(key) ?? [];
    group.push(line); bySku.set(key, group);
  }
  const keys = [...bySku.keys()].sort(); const selected = new Set<string>();
  const candidates: QualifiedPlanCandidate[] = []; const chargeWork = enumerationBudget(maxWork, parentCharge);
  const visit = (index: number) => {
    chargeWork(1);
    if (index < keys.length) {
      visit(index + 1); selected.add(keys[index]); visit(index + 1); selected.delete(keys[index]); return;
    }
    if (!selected.size) return;
    // Preserve original row ordering for equal-price units.
    const subset = eligible.filter((line) => selected.has(promotionSkuKey(line)) && line.unitPriceCents !== null);
    chargeWork(subset.length);
    const free = getBuyNGetMFreeQuantities(subset, rule);
    if (![...free.values()].some((value) => value > 0)) return;
    const claims: QualifiedPlanCandidate['lines'] = [];
    for (const key of keys.filter((item) => selected.has(item))) {
      const rows = bySku.get(key)!; const first = rows[0]; let total = 0; let count = 0; let freeCount = 0;
      const bands: NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']> = [];
      for (const row of rows) {
        const n = free.get(row) ?? 0; freeCount += n; count += row.quantity;
        const ordinary = row.quantity - n; total += ordinary * row.unitPriceCents!;
        if (ordinary) bands.push({ unitCents: row.unitPriceCents!, quantity: ordinary, source: 'ordinary', sourceLineId: row.id });
        if (n) bands.push({ unitCents: 0, quantity: n, source: 'promotion', sourceLineId: row.id });
      }
      for (const row of remainingStaticSkuRows(lines, key, rows)) {
        count += row.quantity; total += row.unitPriceCents! * row.quantity;
        bands.push({ unitCents: row.unitPriceCents!, quantity: row.quantity, source: 'ordinary', sourceLineId: row.id });
      }
      if (!Number.isSafeInteger(total) || !Number.isSafeInteger(count)) throw new Error('INVALID_PROMOTION_AMOUNT');
      claims.push({ productId: first.productId, variantId: first.variantId, quantity: count, totalAfterCents: total,
        ...(freeCount ? { role: 'benefit' as const, priceBands: bands } : { role: 'qualifier' as const, priceBands: bands }) });
    }
    const allocationId = JSON.stringify(claims);
    candidates.push({ promotionId: legacyRuleId(rule), allocationId, qualified: true, lines: claims,
      qualifierSourceLineIds: subset.map((row) => row.id!) });
  };
  visit(0); return candidates;
}

/** Legacy bundle: enumerate SKU subsets and compute the configured discount
 * directly from each qualified subset. Groups count independently, matching the
 * original strategy, while each source row enters the subtotal only once.
 */
export function enumerateLegacyBundleCandidates(lines: UnifiedLegacySourceLine[], rule: Extract<RuleConfig, { type: 'bundle' }>,
  maxWork = 100000, parentCharge?: (units: number) => void, contested?: ReadonlySet<string>): QualifiedPlanCandidate[] {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  if (!rule.items.length || rule.items.some((group) => !Number.isSafeInteger(group.quantity) || group.quantity <= 0)
    || !Number.isFinite(rule.discountValue) || rule.discountValue < 0
    || (rule.discountKind === 'percent' && rule.discountValue > 1)) throw new Error('UNIFIED_STATIC_RULE_INVALID');
  const matches = (line: UnifiedLegacySourceLine, group: typeof rule.items[number]) => !line.isQuickOrder && !line.promoMark
    && hasOrdinaryPrice(line) && matchesCatalogRuleFilter(line.product, rule)
    && (!group.brand || group.brand === line.product.brand) && group.terms.some((term) => line.product.catalogNumber.startsWith(term));
  const bySku = new Map<string, UnifiedLegacySourceLine[]>();
  for (const line of lines) {
    if (!rule.items.some((group) => matches(line, group))) continue;
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (line.unitPriceCents === null) continue;
    if (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0 || line.product.price == null
      || moneyCents(line.product.price) !== line.unitPriceCents) throw new Error('PROMOTION_SKU_PRICE_MISMATCH');
    const key = promotionSkuKey(line); const group = bySku.get(key) ?? [];
    group.push(line); bySku.set(key, group);
  }
  const keys = [...bySku.keys()].sort(); const selected = new Set<string>();
  const candidates: QualifiedPlanCandidate[] = []; const chargeWork = enumerationBudget(maxWork, parentCharge);
  const allSources = indexLegacySources(lines);
  const quantities = keys.map((key) => {
    const rows = bySku.get(key)!;
    chargeWork(rows.length * rule.items.length);
    return rule.items.map((group) => rows.reduce((sum, line) => sum + (matches(line, group) ? line.quantity : 0), 0));
  });
  const possible = new Array<number[]>(keys.length + 1);
  possible[keys.length] = rule.items.map(() => 0);
  for (let i = keys.length - 1; i >= 0; i--) {
    possible[i] = possible[i + 1].map((quantity, group) => quantity + quantities[i][group]);
  }
  const saved = (subtotal: number) => rule.discountKind === 'fixed' ? Math.min(moneyCents(rule.discountValue), subtotal)
    : Math.round((subtotal / 100) * (1 - rule.discountValue) * 100);
  const materialize = () => {
    if (!selected.size) return;
    const rows = keys.filter((key) => selected.has(key)).flatMap((key) => bySku.get(key)!);
    chargeWork(rows.length * 2);
    const subtotal = rows.reduce((sum, line) => sum + line.unitPriceCents! * line.quantity, 0);
    if (!Number.isSafeInteger(subtotal) || subtotal <= 0) throw new Error('INVALID_PROMOTION_AMOUNT');
    const discount = saved(subtotal);
    if (!Number.isSafeInteger(discount) || discount < 0 || discount > subtotal) throw new Error('INVALID_PROMOTION_AMOUNT');
    if (!discount) return;
    const shares = rows.map((line) => {
      const base = line.unitPriceCents! * line.quantity;
      if (!Number.isSafeInteger(base)) throw new Error('INVALID_PROMOTION_AMOUNT');
      const numerator = BigInt(discount) * BigInt(base);
      return { line, base, discount: Number(numerator / BigInt(subtotal)), remainder: numerator % BigInt(subtotal) };
    });
    let left = discount - shares.reduce((sum, share) => sum + share.discount, 0);
    const ordered = [...shares].sort((a, b) => a.remainder === b.remainder ? a.line.id!.localeCompare(b.line.id!) : a.remainder > b.remainder ? -1 : 1);
    for (const share of ordered) { if (!left) break; share.discount++; left--; }
    if (left) throw new Error('INVALID_PROMOTION_AMOUNT');
    const sharesBySku = new Map<string, typeof shares>();
    for (const share of shares) {
      const key = promotionSkuKey(share.line);
      const group = sharesBySku.get(key) ?? [];
      group.push(share);
      sharesBySku.set(key, group);
    }
    const claims: QualifiedPlanCandidate['lines'] = [];
    for (const key of keys.filter((item) => selected.has(item))) {
      const parts = sharesBySku.get(key)!;
      const first = parts[0].line; let count = parts.reduce((sum, part) => sum + part.line.quantity, 0);
      let total = parts.reduce((sum, part) => sum + part.base - part.discount, 0);
      const bands = parts.flatMap((part) => allocateUnitBands(part.line.quantity, part.base - part.discount,
        part.discount ? 'promotion' : 'ordinary', part.line.id));
      for (const row of remainingStaticSkuRows(allSources.get(key)!, key, bySku.get(key)!)) {
        count += row.quantity; total += row.unitPriceCents! * row.quantity;
        bands.push({ unitCents: row.unitPriceCents!, quantity: row.quantity, source: 'ordinary', sourceLineId: row.id });
      }
      if (!Number.isSafeInteger(count) || !Number.isSafeInteger(total)) throw new Error('INVALID_PROMOTION_AMOUNT');
      claims.push({ productId: first.productId, variantId: first.variantId, quantity: count, totalAfterCents: total, priceBands: bands });
    }
    const allocationId = JSON.stringify(claims);
    candidates.push({ promotionId: legacyRuleId(rule), allocationId, qualified: true, lines: claims,
      qualifierSourceLineIds: rows.map((row) => row.id!) });
  };
  if (rule.items.some((group, index) => possible[0][index] < group.quantity)) return [];
  if (contested && keys.every((key) => !contested.has(key))) {
    const subtotals = keys.map((key) => bySku.get(key)!.reduce((sum, row) => sum + row.unitPriceCents! * row.quantity, 0));
    const total = subtotals.reduce((sum, subtotal) => sum + subtotal, 0);
    if (!Number.isSafeInteger(total)) throw new Error('INVALID_PROMOTION_AMOUNT');
    const maximum = saved(total);
    if (!maximum) return [];
    // Each removal either prevents a required group or reduces the saving.
    // Monotonicity then proves that the entire footprint is the unique winner.
    if (subtotals.every((subtotal, sku) => saved(total - subtotal) < maximum
      || rule.items.some((group, index) => possible[0][index] - quantities[sku][index] < group.quantity))) {
      keys.forEach((key) => selected.add(key));
      materialize();
      return candidates;
    }
  }
  const claimed = rule.items.map(() => 0);
  const visit = (index: number) => {
    chargeWork(1 + rule.items.length);
    if (rule.items.some((group, i) => claimed[i] + possible[index][i] < group.quantity)) return;
    if (index === keys.length) { materialize(); return; }
    visit(index + 1);
    selected.add(keys[index]);
    quantities[index].forEach((quantity, group) => { claimed[group] += quantity; });
    visit(index + 1);
    quantities[index].forEach((quantity, group) => { claimed[group] -= quantity; });
    selected.delete(keys[index]);
  };
  visit(0); return candidates;
}

/** Enumerate all automatic quantities, preserving each original source row.
 * Selectable options remain explicit, matching the legacy selection contract.
 */
function forEachAutomaticAssignment(lines: UnifiedLegacySourceLine[], rule: AddonRuleConfig | GiftRuleConfig, now: Date,
  charge: () => void, visit: (assignment: ReturnType<typeof assignAutomaticPromotions>) => void): void {
  const allowAuto = promotionEngine.activeRules([rule], now).length > 0
    && (rule.type === 'gift' || (rule.sharedQuotaMode !== 'selection' && !rule.addonOptions?.length));
  const target = rule.type === 'gift' ? 0 : rule.addonPrice;
  const current: Array<CartLine & { id: string }> = []; const originals = new Map<string, string>();
  const walk = (index: number) => {
    charge();
    if (index === lines.length) { visit({ lines: [...current], originalIds: new Map(originals) }); return; }
    const line = lines[index]; if (!line.id) throw new Error('INVALID_PROMOTION_CANDIDATE');
    const eligible = allowAuto && !line.isQuickOrder && !line.promoMark && line.product.serverVerified !== false && Number.isFinite(line.product.price)
      && (line.product.price ?? 0) > 0 && (line.product.price ?? 0) >= target
      && (rule.type === 'gift' ? isGiftProduct(rule, line.product) : isAddonProduct(rule, line.product));
    const max = eligible ? line.quantity : 0;
    for (let marked = 0; marked <= max; marked++) {
      charge();
      if (line.quantity > marked) { current.push({ ...line, id: line.id, quantity: line.quantity - marked }); originals.set(line.id, line.id); }
      if (marked) {
        const id = `${line.id}:auto:${rule.id}`;
        current.push({ ...line, id, quantity: marked, promoMark: { ruleId: rule.id, price: target } }); originals.set(id, line.id);
      }
      walk(index + 1);
      if (marked) { current.pop(); originals.delete(`${line.id}:auto:${rule.id}`); }
      if (line.quantity > marked) { current.pop(); originals.delete(line.id); }
    }
  };
  walk(0);
}

/** Enumerate add-on alternatives, including multiple explicitly selected option packs. */
export function enumerateLegacyAddonCandidates(lines: UnifiedLegacySourceLine[], rule: AddonRuleConfig, now: Date, maxWork = 100000, allowShared = false, parentCharge?: (units: number) => void): QualifiedPlanCandidate[] {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  if (!Number.isSafeInteger(rule.minQuantity) || rule.minQuantity < 1) throw new Error('UNIFIED_STATIC_RULE_INVALID');
  if (rule.sharedQuotaGroup && !allowShared) throw new Error('UNIFIED_STATIC_SHARED_ADDON_UNSUPPORTED');
  const mainMatch = (line: CartLine) => !line.isQuickOrder && !line.promoMark && hasValidPromoPrice(line.product.price) && isEligibleMainProduct(rule, line.product);
  const groups = new Map<string, UnifiedLegacySourceLine[]>();
  for (const line of lines) {
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (!mainMatch(line) && (line.isQuickOrder || (line.promoMark && line.promoMark.ruleId !== rule.id) || !isAddonProduct(rule, line.product))) continue;
    const key = promotionSkuKey(line); const rows = groups.get(key) ?? []; rows.push(line); groups.set(key, rows);
  }
  const keys = [...groups.keys()].sort(); const selected = new Set<string>(); const candidates: QualifiedPlanCandidate[] = []; const chargeWork = enumerationBudget(maxWork, parentCharge);
  const visit = (index: number) => {
    chargeWork(1);
    if (index < keys.length) { visit(index + 1); selected.add(keys[index]); visit(index + 1); selected.delete(keys[index]); return; }
    if (!selected.size) return;
    const subset = lines.filter((line) => selected.has(promotionSkuKey(line)));
    chargeWork(subset.length);
    const charge = () => chargeWork(1);
    forEachAutomaticAssignment(subset, rule, now, charge, (assignment) => {
    const main = assignment.lines.filter(mainMatch);
    const selection = rule.sharedQuotaMode === 'selection' || Boolean(rule.addonOptions?.length);
    const mainCount = main.reduce((sum, line) => sum + line.quantity, 0);
    const quota = Math.floor(mainCount / rule.minQuantity) * (selection ? 1 : (rule.maxAddonsPerTrigger ?? 1));
    if (!Number.isSafeInteger(quota) || quota <= 0) return;
    const qualifiers = main.map((line) => {
      const sourceLineId = assignment.originalIds.get(line.id ?? '') ?? line.id;
      if (!sourceLineId) throw new Error('INVALID_PROMOTION_CANDIDATE');
      return { sourceLineId, productId: line.product.id, variantId: line.product.variantId ?? null,
        ...quotaCatalogFields(rule, line.product),
        brand: line.product.brand, catalogNumber: line.product.catalogNumber, name: line.product.name ?? '', quantity: line.quantity };
    });
    const selections: Array<{ sourceLineId: string; productId: string; variantId: string | null; quantity: number; perSelection: number }> = [];
    let used = 0; let available = quota; const benefitBySource = new Map<string, Array<{ quantity: number; amount: number }>>();
    for (const line of assignment.lines) {
      if (line.isQuickOrder || line.promoMark?.ruleId !== rule.id || !isAddonProduct(rule, line.product)) continue;
      const option = rule.addonOptions?.find((item) => item.catalogNumber === line.product.catalogNumber && (!line.promoMark?.choice || line.promoMark.choice === item.catalogNumber));
      if (rule.addonOptions?.length && (!option || line.promoMark.choice !== option.catalogNumber)) throw new Error('ADDON_PRODUCT_INVALID');
      const expectedPrice = option?.price ?? rule.addonPrice;
      if (line.promoMark.price != null && Math.abs(line.promoMark.price - expectedPrice) > 0.005) throw new Error('ADDON_PRICE_INVALID');
      const per = option?.quantity ?? rule.addonQuantityPerTrigger ?? 1;
      if (!Number.isSafeInteger(per) || per <= 0 || (selection && line.quantity % per !== 0)) throw new Error('ADDON_QUOTA_EXCEEDED');
      used += selection ? Math.ceil(line.quantity / per) : line.quantity;
      const selectedSourceId = assignment.originalIds.get(line.id ?? '') ?? line.id;
      if (!selectedSourceId) throw new Error('INVALID_PROMOTION_CANDIDATE');
      selections.push({ sourceLineId: selectedSourceId, productId: line.product.id, variantId: line.product.variantId ?? null,
        quantity: line.quantity, perSelection: per });
      const eligibleQuantity = selection ? line.quantity : Math.min(line.quantity, available);
      if (!selection) available -= eligibleQuantity;
      if (!eligibleQuantity) continue;
      const originalId = assignment.originalIds.get(line.id ?? '') ?? line.id;
      const source = subset.find((row) => row.id === originalId); if (!source || source.unitPriceCents === null) throw new Error('PROMOTION_PRICE_COVERAGE_REQUIRED');
      const base = source.unitPriceCents * eligibleQuantity;
      const originalPrice = source.unitPriceCents / 100;
      const rawDiscount = option
        ? Math.max(0, originalPrice * eligibleQuantity - option.price * Math.ceil(eligibleQuantity / per))
        : Math.max(0, originalPrice - rule.addonPrice) * eligibleQuantity;
      const discount = Math.round(rawDiscount * 100);
      if (!Number.isSafeInteger(base) || !Number.isSafeInteger(discount) || discount < 0 || discount > base) throw new Error('INVALID_PROMOTION_AMOUNT');
      const parts = benefitBySource.get(source.id!) ?? [];
      parts.push({ quantity: eligibleQuantity, amount: base - discount }); benefitBySource.set(source.id!, parts);
    }
    if ((selection && used > quota) || !benefitBySource.size) return;
    const mainIds = new Set(main.map((line) => assignment.originalIds.get(line.id ?? '') ?? line.id));
    const selectedIds = new Set(selections.map((entry) => entry.sourceLineId));
    const claimKeys = new Set(subset.filter((line) => mainIds.has(line.id!) || selectedIds.has(line.id!) || benefitBySource.has(line.id!)).map(promotionSkuKey));
    const claims: QualifiedPlanCandidate['lines'] = []; let savings = 0;
    for (const key of [...claimKeys].sort()) {
      const rows = subset.filter((line) => promotionSkuKey(line) === key); let quantity = 0; let total = 0; let benefit = false;
      const bands: NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']> = [];
      for (const row of rows) {
        if (row.unitPriceCents === null || !Number.isSafeInteger(row.unitPriceCents) || row.unitPriceCents <= 0) throw new Error('PROMOTION_PRICE_COVERAGE_REQUIRED');
        const parts = benefitBySource.get(row.id!) ?? []; const usedQuantity = parts.reduce((sum, part) => sum + part.quantity, 0);
        if (usedQuantity > row.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
        quantity += row.quantity;
        for (const part of parts) {
          const base = row.unitPriceCents * part.quantity; const discounted = part.amount < base;
          if (discounted) { benefit = true; savings += base - part.amount; }
          total += part.amount; bands.push(...allocateUnitBands(part.quantity, part.amount, discounted ? 'promotion' : 'ordinary', row.id));
        }
        const remaining = row.quantity - usedQuantity; total += remaining * row.unitPriceCents;
        if (remaining) bands.push({ unitCents: row.unitPriceCents, quantity: remaining, source: 'ordinary', sourceLineId: row.id });
      }
      if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(total)) throw new Error('INVALID_PROMOTION_AMOUNT');
      claims.push({ productId: rows[0].productId, variantId: rows[0].variantId, quantity, totalAfterCents: total,
        role: benefit ? 'benefit' : 'qualifier', priceBands: bands });
    }
    if (!savings) return;
    const sharedQuota = rule.sharedQuotaGroup ? { groupId: rule.sharedQuotaGroup, ruleId: legacyRuleId(rule), scope: {
      ...quotaCatalogFilter(rule),
      eligibleBrand: rule.eligibleBrand, eligibleTerms: [...(rule.eligibleTerms ?? [])], eligibleExactTerms: [...(rule.eligibleExactTerms ?? [])],
      eligibleNameIncludes: [...(rule.eligibleNameIncludes ?? [])], minQuantity: rule.minQuantity, selection,
      maxAddonsPerTrigger: rule.maxAddonsPerTrigger ?? 1,
    }, qualifiers, selections, baselineSelections: [] } : undefined;
    const addonSelection = { ruleId: legacyRuleId(rule), selections };
    const allocationId = JSON.stringify([claims, sharedQuota ?? null, addonSelection]);
    if (candidates.some((item) => item.allocationId === allocationId)) return;
    candidates.push({ promotionId: legacyRuleId(rule), allocationId, qualified: true, lines: claims, addonSelection,
      qualifierSourceLineIds: [...mainIds], ...(sharedQuota ? { sharedQuota } : {}) });
    });
  };
  visit(0); return candidates;
}

/** Enumerate gift choices from qualifying source quantities and configured quota. */
export function enumerateLegacyGiftCandidates(lines: UnifiedLegacySourceLine[], rule: GiftRuleConfig, now: Date, maxWork = 100000, parentCharge?: (units: number) => void): QualifiedPlanCandidate[] {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  if (!Number.isSafeInteger(rule.minQuantity) || rule.minQuantity < 1 || (rule.specGifts ?? []).some((item) => !Number.isSafeInteger(item.minQuantity) || item.minQuantity < 1 || !Number.isSafeInteger(item.giftQuantity) || item.giftQuantity < 0)) throw new Error('UNIFIED_STATIC_RULE_INVALID');
  const isMain = (line: CartLine) => !line.isQuickOrder && !line.promoMark && hasValidPromoPrice(line.product.price) && isEligibleMainProduct(rule, line.product);
  const bySku = new Map<string, UnifiedLegacySourceLine[]>();
  for (const line of lines) {
    if (!line.id || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (!isMain(line) && (line.isQuickOrder || (line.promoMark && line.promoMark.ruleId !== rule.id) || !isGiftProduct(rule, line.product))) continue;
    const key = promotionSkuKey(line); const rows = bySku.get(key) ?? []; rows.push(line); bySku.set(key, rows);
  }
  const keys = [...bySku.keys()].sort(); const selected = new Set<string>(); const candidates: QualifiedPlanCandidate[] = []; const chargeWork = enumerationBudget(maxWork, parentCharge);
  const identity = (line: CartLine) => `${line.product.brand}:${line.product.catalogNumber}:${line.product.spec ?? ''}`;
  const visit = (index: number) => {
    chargeWork(1);
    if (index < keys.length) { visit(index + 1); selected.add(keys[index]); visit(index + 1); selected.delete(keys[index]); return; }
    if (!selected.size) return;
    const subset = lines.filter((line) => selected.has(promotionSkuKey(line)));
    chargeWork(subset.length);
    const charge = () => chargeWork(1);
    forEachAutomaticAssignment(subset, rule, now, charge, (assignment) => {
    const main = assignment.lines.filter(isMain); let quota = 0;
    if (rule.specGifts?.length) {
      for (const line of main) {
        const spec = normalizePromoSpec(line.product.spec ?? line.product.catalogNumber);
        const match = rule.specGifts.find((item) => normalizePromoSpec(item.spec) === spec)
          ?? rule.specGifts.find((item) => spec.includes(normalizePromoSpec(item.spec)));
        if (match) quota += Math.floor(line.quantity / match.minQuantity) * match.giftQuantity;
      }
    } else quota = Math.floor(main.reduce((sum, line) => sum + line.quantity, 0) / rule.minQuantity) * (rule.maxGiftsPerTrigger ?? 1);
    if (!Number.isSafeInteger(quota) || quota <= 0) return;
    const same = new Map<string, number>();
    if (rule.sameProduct) {
      for (const line of main) same.set(identity(line), (same.get(identity(line)) ?? 0) + line.quantity);
      for (const [key, quantity] of same) same.set(key, Math.floor(quantity / rule.minQuantity) * (rule.maxGiftsPerTrigger ?? 1));
    }
    const giftQty = new Map<string, number>(); let available = quota;
    for (const line of assignment.lines) {
      if (line.isQuickOrder || line.promoMark?.ruleId !== rule.id || !isGiftProduct(rule, line.product)) continue;
      const n = Math.min(line.quantity, available, rule.sameProduct ? (same.get(identity(line)) ?? 0) : available);
      available -= n; if (rule.sameProduct) same.set(identity(line), (same.get(identity(line)) ?? 0) - n);
      const original = assignment.originalIds.get(line.id ?? '') ?? line.id;
      if (!original) throw new Error('INVALID_PROMOTION_CANDIDATE');
      giftQty.set(original, (giftQty.get(original) ?? 0) + n);
    }
    if (![...giftQty.values()].some((n) => n > 0)) return;
    const qualifierSourceLineIds = main.map((line) => assignment.originalIds.get(line.id ?? '') ?? line.id!);
    const claimKeys = new Set([...main.map((line) => promotionSkuKey({ productId: line.product.id, variantId: line.product.variantId ?? null })),
      ...subset.filter((line) => giftQty.has(line.id!)).map(promotionSkuKey)]);
    const claims: QualifiedPlanCandidate['lines'] = [];
    for (const key of [...claimKeys].sort()) {
      const rows = subset.filter((line) => promotionSkuKey(line) === key); if (!rows.length) throw new Error('INVALID_PROMOTION_CANDIDATE');
      let count = 0; let total = 0; let free = 0; let missingCoverage = false; const bands: NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']> = [];
      for (const row of rows) {
        if (row.unitPriceCents !== null && (!Number.isSafeInteger(row.unitPriceCents) || row.unitPriceCents <= 0)) throw new Error('INVALID_PROMOTION_AMOUNT');
        const n = giftQty.get(row.id!) ?? 0; if (n > row.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
        if (row.unitPriceCents === null && n < row.quantity) { missingCoverage = true; break; }
        free += n; count += row.quantity; total += (row.quantity - n) * (row.unitPriceCents ?? 0);
        if (row.quantity > n) bands.push({ unitCents: row.unitPriceCents!, quantity: row.quantity - n, source: 'ordinary', sourceLineId: row.id });
        if (n) bands.push({ unitCents: 0, quantity: n, source: 'promotion', sourceLineId: row.id });
      }
      if (missingCoverage) return;
      if (!Number.isSafeInteger(count) || !Number.isSafeInteger(total)) throw new Error('INVALID_PROMOTION_AMOUNT');
      claims.push({ productId: rows[0].productId, variantId: rows[0].variantId, quantity: count, totalAfterCents: total,
        role: free ? 'benefit' : 'qualifier', priceBands: bands, ...(rows.some((row) => row.unitPriceCents === null) ? { zeroPriceAuthorized: true } : {}) });
    }
    const allocationId = JSON.stringify(claims);
    if (candidates.some((candidate) => candidate.allocationId === allocationId)) return;
    candidates.push({ promotionId: legacyRuleId(rule), allocationId, qualified: true, lines: claims, qualifierSourceLineIds });
    });
  };
  visit(0); return candidates;
}

function cartQuotaAddonCandidates(lines: UnifiedLegacySourceLine[], rule: AddonRuleConfig, charge: (units?: number) => void) {
  if (rule.exclusive || rule.sharedQuotaMode === 'selection' || rule.addonOptions?.length
    || rule.minQuantity !== 1 || (rule.maxAddonsPerTrigger ?? 1) !== 1 || (rule.addonQuantityPerTrigger ?? 1) !== 1) {
    throw new Error('UNIFIED_STATIC_RULE_INVALID');
  }
  const rowsBySku = indexLegacySources(lines);
  const main = lines.filter((line) => !line.isQuickOrder && !line.promoMark && line.product.serverVerified !== false
    && isEligibleMainProduct(rule, line.product) && rowsBySku.get(promotionSkuKey(line))!.every(hasOrdinaryPrice));
  const qualifiers = main.map((line) => ({
    ...quotaCatalogFields(rule, line.product),
    sourceLineId: line.id!, productId: line.productId, variantId: line.variantId,
    brand: line.product.brand, catalogNumber: line.product.catalogNumber, name: line.product.name ?? '', quantity: line.quantity,
  }));
  const mainKeys = new Set(main.map(promotionSkuKey));
  const capacity = main.reduce((sum, line) => sum + line.quantity, 0);
  if (!Number.isSafeInteger(capacity)) throw new Error('INVALID_PROMOTION_AMOUNT');
  if (!capacity) return [];

  const promotionId = legacyRuleId(rule);
  const scope = {
    ...quotaCatalogFilter(rule),
    eligibleBrand: rule.eligibleBrand, eligibleTerms: [...(rule.eligibleTerms ?? [])], eligibleExactTerms: [...(rule.eligibleExactTerms ?? [])],
    eligibleNameIncludes: [...(rule.eligibleNameIncludes ?? [])], minQuantity: 1, selection: false, maxAddonsPerTrigger: 1,
  };
  const candidates: QualifiedPlanCandidate[] = [];
  const sourceOrder = new Map(lines.map((line, index) => [line.id, index]));
  const isAddon = (row: UnifiedLegacySourceLine) => !row.isQuickOrder && (!row.promoMark || row.promoMark.ruleId === rule.id)
    && isAddonProduct(rule, row.product) && (row.promoMark?.ruleId === rule.id || (row.product.serverVerified !== false
      && Number.isFinite(row.product.price) && (row.product.price ?? 0) > 0 && (row.product.price ?? 0) >= rule.addonPrice));
  for (const [order, key] of [...rowsBySku.keys()].sort().entries()) {
    const rows = rowsBySku.get(key)!;
    if (!rows.some(isAddon)) continue;
    if (mainKeys.has(key)) throw new Error('UNIFIED_STATIC_RULE_INVALID');
    if (!rows.every(hasOrdinaryPrice)) continue;
    const quantity = rows.reduce((sum, row) => sum + row.quantity, 0);
    const ordinary = rows.reduce((sum, row) => sum + row.quantity * row.unitPriceCents!, 0);
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(ordinary)) throw new Error('INVALID_PROMOTION_AMOUNT');

    type Bands = NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']>;
    type Selections = NonNullable<QualifiedPlanCandidate['addonSelection']>['selections'];
    type State = { saving: number; bands: Bands; selections: Selections };
    let frontier = new Map<number, State>([[0, { saving: 0, bands: [], selections: [] }]]);
    for (const row of rows) {
      const unit = row.unitPriceCents!;
      const addon = isAddon(row) && unit / 100 >= rule.addonPrice;
      const next = new Map<number, State>();
      for (const [used, state] of frontier) {
        const max = addon ? Math.min(capacity - used, row.quantity) : 0;
        for (let count = 0; count <= max; count++) {
          charge(1 + state.bands.length + state.selections.length);
          const saved = Math.round(Math.max(0, unit / 100 - rule.addonPrice) * count * 100);
          if (!Number.isSafeInteger(saved) || saved < 0 || saved > unit * count) throw new Error('INVALID_PROMOTION_AMOUNT');
          if (count && !saved) continue;
          const saving = state.saving + saved;
          const existing = next.get(used + count);
          if (existing && existing.saving > saving) continue;
          const bands = [...state.bands];
          const selections = [...state.selections];
          if (count) {
            bands.push(...allocateUnitBands(count, unit * count - saved, 'promotion', row.id));
            selections.push({ sourceLineId: row.id!, productId: row.productId, variantId: row.variantId, quantity: count, perSelection: 1 });
          }
          if (row.quantity > count) bands.push({ unitCents: unit, quantity: row.quantity - count, source: 'ordinary', sourceLineId: row.id });
          // Equal use leaves the rest of the quota problem unchanged. Keep the
          // least payable bands, then compare the original allocation fields.
          if (!existing || saving > existing.saving || JSON.stringify([bands, selections]) < JSON.stringify([existing.bands, existing.selections])) {
            next.set(used + count, { saving, bands, selections });
          }
        }
      }
      frontier = next;
    }
    for (const state of frontier.values()) {
      if (!state.saving) continue;
      charge(qualifiers.length + state.bands.length + state.selections.length + 1);
      const claims = [{ productId: rows[0].productId, variantId: rows[0].variantId, quantity,
        totalAfterCents: ordinary - state.saving, role: 'benefit' as const, priceBands: state.bands }];
      const sharedQuota = { groupId: rule.sharedQuotaGroup ?? JSON.stringify(['individual-addon', promotionId]), ruleId: promotionId, cartWide: true as const,
        scope, qualifiers, selections: state.selections, baselineSelections: [] };
      const addonSelection = { ruleId: promotionId, selections: state.selections };
      candidates.push({ promotionId, qualified: true, independent: { order, selectionOrder: state.selections.map((line) => sourceOrder.get(line.sourceLineId)!) }, lines: claims,
        allocationId: JSON.stringify([claims, sharedQuota, addonSelection]), sharedQuota, addonSelection });
    }
  }
  return candidates;
}

/** Validates submitted marks once, then enumerates all static rule alternatives.
 * Unselected valid marked rows retain their server ordinary price; an unpriced
 * row still requires full coverage in the shared plan solver. The caller must
 * not apply the old adjustment engine again after selecting this plan.
 */
export function buildUnifiedLegacyPromotionCandidates(lines: UnifiedLegacySourceLine[], now: Date,
  rules: RuleConfig[] = PROMOTION_RULES, maxWork = 100000, externallyContended: ReadonlySet<string> = new Set()): {
    candidates: QualifiedPlanCandidate[]; evidence: UnifiedLegacyRuleEvidence[];
  } {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1) throw new Error('INVALID_PROMOTION_ENUMERATION');
  const active = promotionEngine.activeRules(rules, now).filter((rule) => rule.type !== 'coupon');
  if (!active.length) {
    if (lines.some((line) => line.promoMark)) throw new Error('UNIFIED_PROMO_MARK_INVALID');
    return { candidates: [], evidence: [] };
  }
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  if (active.length > 200 || lines.length > 2000 || lines.length * active.length > maxWork) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  if (!Number.isSafeInteger(totalQuantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
  for (const rule of active) {
    if (rule.type === 'gift' && (!Number.isSafeInteger(rule.minQuantity) || rule.minQuantity < 1
      || (rule.specGifts ?? []).some((item) => !Number.isSafeInteger(item.minQuantity) || item.minQuantity < 1
        || !Number.isSafeInteger(item.giftQuantity) || item.giftQuantity < 0))) throw new Error('UNIFIED_STATIC_RULE_INVALID');
    if (rule.type === 'bundle' && (!rule.items.length || rule.items.some((group) => !Number.isSafeInteger(group.quantity) || group.quantity <= 0)
      || !Number.isFinite(rule.discountValue) || rule.discountValue < 0 || (rule.discountKind === 'percent' && rule.discountValue > 1))) {
      throw new Error('UNIFIED_STATIC_RULE_INVALID');
    }
    if (rule.type !== 'addon') continue;
    if (!Number.isSafeInteger(rule.minQuantity) || rule.minQuantity <= 0) throw new Error('UNIFIED_STATIC_RULE_INVALID');
    if (rule.sharedQuotaGroup && (
      !Number.isSafeInteger(rule.maxAddonsPerTrigger ?? 1) || (rule.maxAddonsPerTrigger ?? 1) <= 0
      || ![rule.eligibleTerms ?? [], rule.eligibleExactTerms ?? [], rule.eligibleNameIncludes ?? []].every((terms) => Array.isArray(terms) && terms.every((term) => typeof term === 'string'))
      || (rule.addonOptions ?? []).some((option) => !Number.isSafeInteger(option.quantity) || option.quantity <= 0))) throw new Error('UNIFIED_STATIC_RULE_INVALID');
  }
  const evaluations = promotionEngine.evaluateRules(lines, active, now);
  if (validatePromoMarks(lines, evaluations).length) throw new Error('UNIFIED_PROMO_MARK_INVALID');
  const addonError = validateAddonPromotionLines(lines, evaluations);
  const exceededSelectionQuota = hasExceededSelectionAddonQuota(lines, evaluations);
  if (exceededSelectionQuota || (addonError && !['ADDON_NOT_TRIGGERED', 'ADDON_QUOTA_EXCEEDED'].includes(addonError))) throw new Error(addonError ?? 'ADDON_QUOTA_EXCEEDED');
  const giftError = validateGiftPromotionLines(lines, evaluations); if (giftError) throw new Error(giftError);
  if (hasMisbrandedEligibleAddonMain(lines, evaluations)) throw new Error('ADDON_PRODUCT_INVALID');
  lines = withoutUnpricedPurchases(lines);
  const contested = new Set(externallyContended);
  const owners = new Map<string, { group?: string; options: Set<string> }>();
  const relevantRules = new Set<string>();
  for (const rule of active) {
    if (!legacyRuleCanTrigger(lines, rule)) continue;
    for (const line of lines) {
      if (!legacyRuleCanClaim(line, rule)) continue;
      const key = promotionSkuKey(line);
      const owner = owners.get(key);
      const option = rule.conflictGroupOptionId ?? legacyRuleId(rule);
      if (!owner) owners.set(key, { group: rule.conflictGroupId, options: new Set([option]) });
      else {
        // Mutually exclusive offers never occupy each other's SKUs in the same plan.
        if (!rule.conflictGroupId || owner.group !== rule.conflictGroupId || owner.options.has(option)) contested.add(key);
        owner.options.add(option);
      }
      relevantRules.add(rule.id);
    }
  }
  const charge = enumerationBudget(maxWork);
  charge(lines.length * active.length);
  const baselines = new Map<string, Array<{ sourceLineId: string; productId: string; variantId: string | null; quantity: number; perSelection: number }>>();
  for (const line of lines) {
    if (!line.promoMark) continue;
    const rule = active.find((item) => item.id === line.promoMark!.ruleId);
    if (!rule || rule.type !== 'addon' || !rule.sharedQuotaGroup || rule.sharedQuotaBasis === 'cart') continue;
    if (!line.id) throw new Error('INVALID_PROMOTION_CANDIDATE');
    const option = rule.addonOptions?.find((item) => item.catalogNumber === line.product.catalogNumber);
    const perSelection = option?.quantity ?? rule.addonQuantityPerTrigger ?? 1;
    if (!Number.isSafeInteger(perSelection) || perSelection <= 0) throw new Error('UNIFIED_STATIC_RULE_INVALID');
    const entries = baselines.get(rule.sharedQuotaGroup) ?? [];
    entries.push({ sourceLineId: line.id, productId: line.productId, variantId: line.variantId, quantity: line.quantity, perSelection });
    baselines.set(rule.sharedQuotaGroup, entries);
  }
  for (const entries of baselines.values()) entries.sort((a, b) => a.sourceLineId < b.sourceLineId ? -1 : a.sourceLineId > b.sourceLineId ? 1 : 0);
  const candidates: QualifiedPlanCandidate[] = [];
  for (const rule of active) {
    if (!relevantRules.has(rule.id)) continue;
    const compact = (rule.type === 'gift' || (rule.type === 'addon' && rule.sharedQuotaBasis !== 'cart'))
      ? compactLegacyThreshold(lines, rule, contested, charge, allocateUnitBands)
      : rule.type === 'buy-n-get-m' ? compactLegacyBuyN(lines, rule, contested, charge) : undefined;
    const alternatives = compact ?? (rule.type === 'stack-discount' ? enumerateLegacyStackCandidates(lines, rule, maxWork)
      : rule.type === 'fixed-price' ? enumerateLegacyFixedCandidates(lines, rule, maxWork)
        : rule.type === 'buy-n-get-m' ? enumerateLegacyBuyNCandidates(lines, rule, maxWork, charge)
          : rule.type === 'bundle' ? enumerateLegacyBundleCandidates(lines, rule, maxWork, charge, contested)
            : rule.type === 'gift' ? enumerateLegacyGiftCandidates(lines, rule, now, maxWork, charge)
              : rule.type === 'addon' ? rule.sharedQuotaBasis === 'cart' ? cartQuotaAddonCandidates(lines, rule, charge)
                : enumerateLegacyAddonCandidates(lines, rule, now, maxWork, true, charge) : []);
    for (const candidate of alternatives) {
      charge(1 + candidate.lines.length);
      if (rule.conflictGroupId) candidate.conflictGroupId = rule.conflictGroupId;
      if (rule.conflictGroupOptionId) candidate.conflictGroupOptionId = rule.conflictGroupOptionId;
      if (candidate.sharedQuota && !candidate.sharedQuota.cartWide) candidate.sharedQuota.baselineSelections = baselines.get(candidate.sharedQuota.groupId) ?? [];
      candidates.push(candidate);
    }
  }
  const eligibleFixed = new Map(active.filter((rule) => rule.type === 'fixed-price' && !rule.exclusive)
    .map((rule) => [rule.id, new Set(candidates.filter((candidate) => candidate.promotionId === legacyRuleId(rule)).flatMap((candidate) => candidate.lines.map(promotionSkuKey)))]));
  for (const rule of active) {
    if (rule.type !== 'addon' || !rule.fixedPriceQualifierRuleId || rule.sharedQuotaGroup) continue;
    const keys = eligibleFixed.get(rule.fixedPriceQualifierRuleId);
    if (!keys?.size) continue;
    for (const candidate of candidates) {
      if (candidate.promotionId !== legacyRuleId(rule) || !candidate.addonSelection) continue;
      const addOns = new Set(candidate.addonSelection.selections.map(promotionSkuKey));
      const qualifiers = candidate.lines.filter((line) => line.role === 'qualifier' && keys.has(promotionSkuKey(line))
        && !addOns.has(promotionSkuKey(line))).map(promotionSkuKey);
      if (qualifiers.length) candidate.fixedPriceCompanion = { promotionId: `legacy-cart:${rule.fixedPriceQualifierRuleId}`, qualifiers };
    }
  }
  return { candidates, evidence: active.map((rule) => ({ id: legacyRuleId(rule), name: rule.name, type: rule.type,
    canonicalConfig: canonicalLegacyRule(rule), exclusive: rule.exclusive === true, stackable: rule.stackable === true,
    ...(rule.promoCode ? { promoCode: rule.promoCode } : {}) })) };
}

export type PromotionIssue = { ruleId: string; message: string };

/** Project exactly the selected source bands when a cart uses order-wide offers or independent add-on quotas.
 * A subtotal comparison of individual rules cannot account for occupied qualifiers or overlapping benefits. */
export function resolveCartOfferAdjustments(items: CartLine[], evaluations: RuleEvaluation[], now: Date) {
  const exactRules = evaluations.map((entry) => entry.rule).filter((rule) => rule.conflictGroupId || (rule.type === 'stack-discount' && rule.discountBasis === 'catalog-price')
    || (rule.type === 'addon' && rule.sharedQuotaBasis === 'cart' && !rule.sharedQuotaGroup));
  if (!exactRules.length) return;
  const invalid = new Set(cartSelectionIssues(items, evaluations).map((issue) => issue.ruleId));
  const sources: UnifiedLegacySourceLine[] = items.flatMap((line, index) => {
    if (line.isQuickOrder || (line.promoMark && invalid.has(line.promoMark.ruleId))) return [];
    const priced = hasValidPromoPrice(line.product.price);
    const verifiedGift = line.product.price === null && line.product.serverVerified === true && line.promoMark
      && evaluations.some((entry) => entry.rule.id === line.promoMark!.ruleId && entry.rule.type === 'gift');
    if (!priced && !verifiedGift) return [];
    return [{ ...line, id: line.id ?? String(index), productId: line.product.id, variantId: line.product.variantId ?? null,
      unitPriceCents: priced ? moneyCents(line.product.price!) : null }];
  });
  if (!exactRules.some((rule) => sources.some((line) => legacyRuleCanClaim(line, rule)))) return;
  const rules = evaluations.map((entry) => entry.rule).filter((rule) => rule.type !== 'coupon' && !invalid.has(rule.id));
  const { candidates } = buildUnifiedLegacyPromotionCandidates(sources, now, rules);
  const adjustments = new Map<string, PriceAdjustment[]>();
  if (!candidates.length) return adjustments;
  const cart = sources.map((line) => ({ id: promotionSkuKey(line), sourceLineId: line.id, productId: line.productId,
    variantId: line.variantId, quantity: line.quantity, unitPriceCents: line.unitPriceCents, basePriceCents: line.unitPriceCents }));
  const { pricing } = prepareUnifiedPromotionPricing(cart, [], now, candidates).solve();
  const sourceById = new Map(sources.map((line) => [line.id, line]));
  const byId = new Map(rules.map((rule) => [legacyRuleId(rule), rule]));
  const templates = new Map(evaluations.map((evaluation) => [evaluation.rule.id,
    new Map(evaluation.adjustments.map((adjustment) => [adjustment.lineId, adjustment.meta]))]));
  for (const sku of pricing.lines) {
    const rule = sku.promotionId && byId.get(sku.promotionId);
    if (!rule) continue;
    const bySource = new Map<UnifiedLegacySourceLine, { cents: number; quantity: number }>();
    for (const band of sku.priceBands ?? []) {
      if (band.source !== 'promotion') continue;
      const line = sourceById.get(band.sourceLineId);
      if (!line) throw new Error('INVALID_PROMOTION_PLAN');
      const saving = bySource.get(line) ?? { cents: 0, quantity: 0 };
      saving.cents += ((line.unitPriceCents ?? band.unitCents) - band.unitCents) * band.quantity;
      saving.quantity += band.quantity;
      bySource.set(line, saving);
    }
    const result = adjustments.get(rule.id) ?? [];
    for (const [line, { cents, quantity }] of bySource) {
      if (cents <= 0) continue;
      const details = templates.get(rule.id);
      const meta = details?.get(line.id) ?? details?.get(`${line.id}:auto:${rule.id}`);
      result.push({ ruleId: rule.id, type: rule.type, name: rule.name, description: rule.description, amount: cents / 100,
        lineId: line.id, catalogNumber: line.product.catalogNumber,
        meta: { ...meta, qty: quantity, original: line.product.price, name: line.product.name, ...(rule.promoCode ? { promoCode: rule.promoCode } : {}) } });
    }
    adjustments.set(rule.id, result);
  }
  return adjustments;
}

/** 预览与下单均使用数据库确认的商品身份，客户端仅提供活动选择。 */
export function toVerifiedCartLines(items: VerifiedItem[], submitted: PriceLookupItem[]): CartLine[] {
  return items.map((item, index) => ({
    id: String(index),
    product: {
      id: item.productId ?? '', variantId: item.variantId ?? undefined, brand: item.brand ?? '',
      serverVerified: item.source === 'db',
      catalogNumber: item.catalogNumber ?? '', spec: item.spec,
      name: item.name, price: item.quoteRequired ? null : item.unitPrice,
      category: item.category ?? undefined, subcategory: item.subcategory ?? undefined,
      catalogReferenceCents: optionalCatalogReferenceCents(item.variantId
        ? item.promotionPricingEvidence?.variant?.originalPrice : item.promotionPricingEvidence?.product.originalPrice),
      hasProductPromotionalPrice: hasValidPromoPrice(item.promotionPricingEvidence?.product.promotionalPrice)
        || hasValidPromoPrice(item.promotionPricingEvidence?.variant?.promotionalPrice),
      selectedPromotionId: item.selectedPromotionId ?? null,
      promotionIdentity: item.promotionIdentity ?? { state: 'unknown' },
      promotionPricingEvidence: item.promotionPricingEvidence,
    },
    quantity: item.quantity,
    isQuickOrder: item.source !== 'db',
    promoMark: submitted[index]?.promoMark ?? null,
  }));
}

export function validatePromoMarks(lines: CartLine[], evaluations: RuleEvaluation[]): PromotionIssue[] {
  const issues = new Map<string, PromotionIssue>();
  for (const line of lines) {
    if (!line.promoMark) continue;
    const { ruleId, price } = line.promoMark;
    const evaluation = evaluations.find((entry) => entry.rule.id === ruleId);
    let message = '';
    if (!evaluation?.active || !['addon', 'gift'].includes(evaluation.rule.type)) {
      message = '促销活动失效，请移除加购商品后重新选择';
    } else if (line.isQuickOrder) {
      message = '加购商品价格需要重新确认，请移除后重新选择';
    } else {
      const rule = evaluation.rule;
      const option = rule.type === 'addon'
        ? rule.addonOptions?.find((candidate) => candidate.catalogNumber === line.product.catalogNumber)
        : undefined;
      const expected = rule.type === 'addon' ? (option?.price ?? rule.addonPrice) : 0;
      const optionQuantity = option?.quantity ?? 1;
      const selectedPriceTotal = (line.product.price ?? 0) * optionQuantity;
      const authorizedUnpricedGift = rule.type === 'gift' && line.product.serverVerified === true && line.product.price === null;
      if ((!authorizedUnpricedGift && (line.product.price == null || !Number.isFinite(line.product.price)))
        || (!authorizedUnpricedGift && (option ? selectedPriceTotal < expected : line.product.price! < expected))) {
        message = '加购商品价格需要重新确认，请移除后重新选择';
      } else if (price != null && (typeof price !== 'number' || !Number.isFinite(price) || Math.abs(price - expected) > 0.005)) {
        message = '加购价格发生变化，请移除加购商品后重新选择';
      } else if (rule.type === 'addon' && rule.addonOptions?.length && !option) {
        message = '商品未参加所选加购活动，请移除后重新选择';
      } else if (evaluation.details?.overSharedQuota === true && !(rule.type === 'addon' && rule.sharedQuotaBasis === 'cart')) {
        message = '本活动的换购额度已用完，请保留其中一件换购商品后重新结算';
      } else if ((rule.type === 'addon' && !isAddonProduct(rule, line.product))
        || (rule.type === 'gift' && !isGiftProduct(rule, line.product))) {
        message = '商品未参加所选加购活动，请移除后重新选择';
      } else {
        // 资格不足或超过额度时，本行保留原价；策略只会对可用额度生成优惠。
        // 购物车负责展示提示，订单服务端以相同结果完成最终计价。
      }
    }
    if (message) issues.set(ruleId, { ruleId, message });
  }
  return [...issues.values()];
}

export type PromoAdjustment = {
  type: `promotion_${string}`;
  label: string;
  amount: number; // 负数（立减）
  reason: string;
};

export type PromoComputation = {
  issues: PromotionIssue[];
  lineDiscounts: Record<string, number>;
  /** 活动优惠对应的商品行说明（原始购物车行 id → 活动名称） */
  linePromotionLabels: Record<string, string[]>;
  /** 全部规则的评估结果（供额度校验） */
  evals: RuleEvaluation[];
  /** 订单级负调整（换购/赠品/组合折扣） */
  adjustments: PromoAdjustment[];
  /** 优惠总额（正数） */
  discountTotal: number;
};

export type AddonValidationError =
  | 'PROMOTION_NOT_FOUND'
  | 'ADDON_NOT_TRIGGERED'
  | 'ADDON_QUOTA_EXCEEDED'
  | 'ADDON_PRODUCT_INVALID'
  | 'ADDON_PRICE_INVALID';

export type GiftValidationError =
  | 'PROMOTION_NOT_FOUND'
  | 'GIFT_NOT_TRIGGERED'
  | 'GIFT_QUOTA_EXCEEDED'
  | 'GIFT_PRODUCT_INVALID'
  | 'GIFT_PRICE_INVALID';

export function validateAddonPromotionLines(lines: CartLine[], evaluations: RuleEvaluation[]): AddonValidationError | null {
  let softError: AddonValidationError | null = null;
  for (const line of lines) {
    if (!line.promoMark) continue;
    const evaluation = evaluations.find((entry) => entry.rule.id === line.promoMark?.ruleId);
    if (!evaluation || !evaluation.active) return 'PROMOTION_NOT_FOUND';
    const addonRule = evaluation.rule;
    if (addonRule.type !== 'addon') continue;
    if (!evaluation.triggered) {
      softError ??= 'ADDON_NOT_TRIGGERED';
    }
    const quota = Number(evaluation.details?.quota ?? 0);
    const usedQuota = Number(evaluation.details?.usedQuota ?? 0);
    if (usedQuota > quota) {
      softError ??= 'ADDON_QUOTA_EXCEEDED';
    }
    const hasUnverifiedEligibleMain = lines.some((candidate) =>
      !candidate.promoMark && candidate.product.serverVerified === false
      && matchesAddonMainScope(addonRule, candidate.product));
    if (line.product.serverVerified === false || hasUnverifiedEligibleMain) return 'ADDON_PRODUCT_INVALID';
    if (!isAddonProduct(addonRule, line.product)) return 'ADDON_PRODUCT_INVALID';
    const option = addonRule.addonOptions?.find((candidate) => candidate.catalogNumber === line.product.catalogNumber);
    if (option && line.promoMark.choice !== option.catalogNumber) return 'ADDON_PRODUCT_INVALID';
    if (option && (line.quantity <= 0 || line.quantity % option.quantity !== 0)) return 'ADDON_PRODUCT_INVALID';
    const expectedPrice = option?.price ?? addonRule.addonPrice;
    if (line.promoMark.price != null && Math.abs(line.promoMark.price - expectedPrice) > 0.005) {
      return 'ADDON_PRICE_INVALID';
    }
  }
  return softError;
}

/** Reject over-quota selectable add-ons even if another marked add-on fails first. */
export function hasExceededSelectionAddonQuota(lines: CartLine[], evaluations: RuleEvaluation[]): boolean {
  return lines.some((line) => {
    const ruleId = line.promoMark?.ruleId;
    if (!ruleId) return false;
    const evaluation = evaluations.find((entry) => entry.rule.id === ruleId);
    if (!evaluation || evaluation.rule.type !== 'addon') return false;
    const selectionRule = evaluation.rule.sharedQuotaMode === 'selection' || Boolean(evaluation.rule.addonOptions?.length);
    if (!selectionRule) return false;
    return Number(evaluation.details?.usedQuota ?? 0) > Number(evaluation.details?.quota ?? 0);
  });
}

/** Reject a marked add-on paired with a wrong-brand main matching its qualifier. */
export function hasMisbrandedEligibleAddonMain(lines: CartLine[], evaluations: RuleEvaluation[]): boolean {
  return lines.some((line) => {
    if (line.promoMark) return false;
    return evaluations.some((evaluation) => {
      const rule = evaluation.rule;
      if (rule.type !== 'addon' || evaluation.triggered || !rule.eligibleBrand || line.product.brand === rule.eligibleBrand) return false;
      const hasIdentifier = rule.eligibleTerms?.length || rule.eligibleExactTerms?.length || rule.eligibleNameIncludes?.length;
      const matches = hasIdentifier && matchesAddonMainScope(rule, { ...line.product, brand: rule.eligibleBrand });
      return matches && lines.some((candidate) => candidate.promoMark?.ruleId === rule.id);
    });
  });
}

export function validateGiftPromotionLines(lines: CartLine[], evaluations: RuleEvaluation[]): GiftValidationError | null {
  for (const line of lines) {
    if (!line.promoMark) continue;
    const evaluation = evaluations.find((entry) => entry.rule.id === line.promoMark?.ruleId);
    if (!evaluation || !evaluation.active) return 'PROMOTION_NOT_FOUND';
    if (evaluation.rule.type !== 'gift') continue;
    const giftRule = evaluation.rule as GiftRuleConfig;
    if (!evaluation.triggered) return 'GIFT_NOT_TRIGGERED';
    const giftQuota = Number(evaluation.details?.giftQuota ?? 0);
    const usedGifts = Number(evaluation.details?.usedGifts ?? 0);
    if (!Number.isFinite(giftQuota) || !Number.isFinite(usedGifts) || usedGifts > giftQuota) return 'GIFT_QUOTA_EXCEEDED';
    if (line.product.serverVerified === false
      || (giftRule.giftBrand && line.product.brand !== giftRule.giftBrand)
      || !giftRule.giftTerms.some((term) => line.product.catalogNumber.startsWith(term))) return 'GIFT_PRODUCT_INVALID';
    if (line.promoMark.price !== 0) return 'GIFT_PRICE_INVALID';
  }
  return null;
}

/** Present invalid explicit selections to the cart while keeping other offers available.
 * Checkout validates the original lines independently and retains its specific error codes. */
function cartSelectionIssues(lines: CartLine[], evaluations: RuleEvaluation[], validateExactAddonSelection = true): PromotionIssue[] {
  const issues = new Map(validatePromoMarks(lines, evaluations).map((issue) => [issue.ruleId, issue]));
  const markedRules = new Set(lines.flatMap((line) => line.promoMark ? [line.promoMark.ruleId] : []));
  for (const ruleId of markedRules) {
    const evaluation = evaluations.find((entry) => entry.rule.id === ruleId);
    if (!evaluation || issues.has(ruleId)) continue;
    const selected = lines.filter((line) => !line.promoMark || line.promoMark.ruleId === ruleId);
    let message: string | undefined;
    if (evaluation.rule.type === 'gift') {
      const error = validateGiftPromotionLines(selected, [evaluation]);
      if (error === 'GIFT_NOT_TRIGGERED') message = '主品数量不足，请补足主品或移除赠品';
      else if (error === 'GIFT_QUOTA_EXCEEDED') message = '赠品数量超过可领取的件数，请减少赠品或补足主品';
      else if (error) message = '赠品不符合活动要求，请移除后重新选择';
    } else if (evaluation.rule.type === 'addon' && validateExactAddonSelection) {
      const error = validateAddonPromotionLines(selected, [evaluation]);
      if (hasExceededSelectionAddonQuota(selected, [evaluation])) message = '所选换购数量超过额度，请减少换购商品或补足主品';
      else if ((error && error !== 'ADDON_NOT_TRIGGERED' && error !== 'ADDON_QUOTA_EXCEEDED')
        || hasMisbrandedEligibleAddonMain(selected, [evaluation])) message = '换购商品不符合活动要求，请移除后重新选择';
    }
    if (message) issues.set(ruleId, { ruleId, message });
  }
  return [...issues.values()];
}

export function computePromoAdjustments(
  lines: CartLine[],
  now: Date = new Date(),
  rules: RuleConfig[] = PROMOTION_RULES,
): PromoComputation {
  const automatic = assignAutomaticPromotions(lines, rules, now);
  const evals = promotionEngine.evaluateAll(automatic.lines, rules, now, lines);
  const issues = cartSelectionIssues(lines, evals, evals.some((evaluation) => evaluation.planResolved));
  const invalidRules = new Set(issues.map((issue) => issue.ruleId));
  const computed = promotionEngine
    .dedupeAdjustments(evals)
    .filter((a) => a.amount > 0 && !invalidRules.has(a.ruleId));
  const lineDiscounts: Record<string, number> = {};
  const linePromotionLabels: Record<string, string[]> = {};
  for (const adjustment of computed) {
    if (adjustment.lineId != null) {
      const originalId = automatic.originalIds.get(adjustment.lineId) ?? adjustment.lineId;
      lineDiscounts[originalId] = (lineDiscounts[originalId] ?? 0) + adjustment.amount;
      linePromotionLabels[originalId] ??= [];
      if (!linePromotionLabels[originalId].includes(adjustment.name)) {
        linePromotionLabels[originalId].push(adjustment.name);
      }
    }
  }
  const adjustments: PromoAdjustment[] = computed
    .map((a) => ({
      type: `promotion_${a.type}` as const,
      label: a.name,
      amount: -a.amount,
      reason: a.description,
  }));
  const discountTotal = adjustments.reduce((s, a) => s + -a.amount, 0);
  return {
    evals,
    adjustments,
    discountTotal: Math.round(discountTotal * 100) / 100,
    issues,
    lineDiscounts,
    linePromotionLabels,
  };
}
