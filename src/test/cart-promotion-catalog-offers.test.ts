import { describe, expect, it } from 'vitest';
import { computePromoAdjustments, buildUnifiedLegacyPromotionCandidates, toVerifiedCartLines, validateAddonPromotionLines, validateGiftPromotionLines } from '@/lib/cart-promotions/service';
import type { UnifiedLegacySourceLine } from '@/lib/cart-promotions/service';
import type { AddonRuleConfig, BuyNGetMRuleConfig, CartLine, FixedPriceRuleConfig, GiftRuleConfig, RuleConfig, StackDiscountRuleConfig } from '@/lib/cart-promotions/types';
import { matchesCatalogRule, normalizePromoSpec } from '@/lib/cart-promotions/matching';
import { promotionEngine } from '@/lib/cart-promotions/engine';
import { toCartLines } from '@/lib/cart-promotions/detect';
import { prepareUnifiedPromotionPricing } from '@/lib/unified-promotion-pricing';
import type { VerifiedItem } from '@/lib/pricing';
import { sanitizeProductsWithVariants } from '@/lib/product-display';
import type { Product } from '@/types/Product';

const brand = 'SYNTH-BRAND-OMEGA';
const now = new Date('2031-04-09T12:00:00Z');
const base = { name: 'Synthetic offer', description: 'Synthetic catalog', enabled: true, brand, exclusive: true };
const rate: StackDiscountRuleConfig = { ...base, id: 'SYNTH-RATE', type: 'stack-discount', matchAllInBrand: true,
  allowedCategories: ['SYNTH-A'], allowedSpecs: ['17 µZ'], discountRate: 0.6, conflictGroupId: 'SYNTH-GROUP',
  excludeProductPromotionalPrice: true, promoCode: 'SYNTH-CODE-R' };
const buy: BuyNGetMRuleConfig = { ...base, id: 'SYNTH-QUANTITY', type: 'buy-n-get-m', groupSize: 3, freeCount: 1,
  matchAllInBrand: true, allowedCategories: ['SYNTH-A', 'SYNTH-B'], conflictGroupId: 'SYNTH-GROUP',
  excludeProductPromotionalPrice: true, promoCode: 'SYNTH-CODE-Q' };

function item(id: string, price: number | null, quantity = 1, data: Partial<CartLine['product']> = {}): UnifiedLegacySourceLine {
  const product = { id: `SYNTH-P-${id}`, catalogNumber: `SYNTH-SKU-${id}`, brand, name: 'Synthetic Blue filter',
    category: 'SYNTH-A', subcategory: 'SYNTH-SUB', spec: '17uZ', price, ...data };
  return { id, product, productId: product.id, variantId: product.variantId ?? null, quantity,
    unitPriceCents: price == null ? null : Math.round(price * 100) };
}

function checkout(lines: UnifiedLegacySourceLine[], rules: RuleConfig[]) {
  const built = buildUnifiedLegacyPromotionCandidates(lines, now, rules);
  const cart = lines.map((line) => ({ ...line, id: line.productId, sourceLineId: line.id, basePriceCents: line.unitPriceCents }));
  return prepareUnifiedPromotionPricing(cart, [], now, built.candidates).solve().pricing;
}

function expectParity(lines: UnifiedLegacySourceLine[], rules: RuleConfig[], savedCents: number, winners: string[]) {
  const ordinary = lines.reduce((sum, line) => sum + line.unitPriceCents! * line.quantity, 0);
  const plan = checkout(lines, rules);
  expect(plan.totalCents).toBe(ordinary - savedCents);
  expect(plan.promotionIds.sort()).toEqual(winners.map((id) => `legacy-cart:${id}`).sort());
  const preview = computePromoAdjustments(lines, now, rules);
  expect(preview.issues).toEqual([]);
  expect(Math.round(preview.discountTotal * 100)).toBe(savedCents);
  expect(Math.round(Object.values(preview.lineDiscounts).reduce((total, value) => total + value, 0) * 100)).toBe(savedCents);
  return preview;
}

describe('catalog identity and rule filters', () => {
  it('combines exact catalog or prefix selectors with every positive and negative filter', () => {
    const config: StackDiscountRuleConfig = { ...rate, nameIncludes: ['BLUE', 'filter'], nameIncludesAny: ['tint', 'sYnTh'],
      excludeNameIncludes: ['retired'], excludeExactTerms: ['SYNTH-SKU-3'], excludeTermPrefixes: ['SYNTH-SKU-KIT-'],
      allowedSubcategories: ['SYNTH-SUB'], excludeCategories: ['SYNTH-X'], excludeSubcategories: ['SYNTH-Y'],
      excludeSpecs: ['17 μZ × 5'], terms: ['SYNTH-SKU-KIT-'], exactTerms: ['SYNTH-SKU-0', 'SYNTH-SKU-3'] };
    const good = item('0', 7.31).product;
    expect(['17 µZ', '17 μz', '17 UZ'].map(normalizePromoSpec)).toEqual(['17uz', '17uz', '17uz']);
    expect(matchesCatalogRule(good, config)).toBe(true);
    for (const change of [{ brand: 'SYNTH-OTHER' }, { category: 'SYNTH-X' }, { subcategory: 'SYNTH-Y' },
      { spec: '17μZ×5' }, { spec: null }, { name: 'Synthetic blue' }, { name: 'Blue filter' }, { name: 'synthetic blue filter RETIRED' },
      { catalogNumber: 'SYNTH-SKU-3' }, { catalogNumber: 'SYNTH-SKU-KIT-17' }, { catalogNumber: 'SYNTH-SKU-00' },
      { hasProductPromotionalPrice: true }]) {
      expect(matchesCatalogRule({ ...good, ...change }, config)).toBe(false);
    }
    expect(matchesCatalogRule(good, { ...rate, brand: undefined })).toBe(false);
  });

  it('uses only the exact pack in a brand-wide fixed price table', () => {
    const fixed: FixedPriceRuleConfig = { ...base, id: 'SYNTH-FIXED', type: 'fixed-price', matchAllInBrand: true,
      nameIncludes: ['Blue'], priceBySpec: [{ spec: '17 µZ', price: 3.27 }], promoCode: 'SYNTH-CODE-F' };
    const lines = [item('0', 8.71), item('1', 8.71, 1, { spec: '17 μZ × 5' }), item('2', 8.71, 1, { name: 'Synthetic Amber' })];
    const preview = expectParity(lines, [fixed], 544, [fixed.id]);
    expect(preview.evals[0].adjustments[0].meta?.promoCode).toBe(fixed.promoCode);
  });

  it('excludes parent and selected variant promotional prices in verified and storefront inputs', () => {
    const raw = item('A', 7.31);
    const [clientLine] = toCartLines([{ product: { ...raw.product, name: 'Synthetic source', spec: '17uZ', price: 7.31, inStock: true, variantId: 'SYNTH-V',
      variants: [{ id: 'SYNTH-V', catalogNumber: raw.product.catalogNumber, spec: '17uZ', hasProductPromotionalPrice: true }] }, quantity: 1 }]);
    expect(clientLine.product).toMatchObject({ category: 'SYNTH-A', subcategory: 'SYNTH-SUB', hasProductPromotionalPrice: true });
    for (const [parentPrice, variantPrice] of [[3.79, null], [null, 2.93], [null, null]]) {
      const verified = { productId: raw.productId, source: 'db', quantity: 1, unitPrice: 7.31, brand, catalogNumber: raw.product.catalogNumber,
        category: 'SYNTH-A', subcategory: 'SYNTH-SUB', spec: '17uZ', variantId: 'SYNTH-V',
        promotionPricingEvidence: { product: { promotionalPrice: parentPrice }, variant: { promotionalPrice: variantPrice } } } as VerifiedItem;
      const [line] = toVerifiedCartLines([verified], []);
      expect(line.product.category).toBe('SYNTH-A');
      expect(matchesCatalogRule(line.product, rate)).toBe(parentPrice == null && variantPrice == null);
    }
  });

  it('sends only the selected public catalog reference into the client estimate', () => {
    const raw = { id: 'SYNTH-BASE', brand, name: 'Synthetic Blue', catalogNumber: 'SYNTH-SKU-BASE', inStock: true,
      category: 'SYNTH-A', spec: '17uZ', originalPrice: 100, price: 70,
      variants: [{ id: 'SYNTH-V', spec: '17uZ', catalogNumber: 'SYNTH-SKU-V', price: 30.31, originalPrice: 43.77 },
        { id: 'SYNTH-NONE', spec: '17uZ', catalogNumber: 'SYNTH-SKU-X', price: 9.13, originalPrice: null }] };
    const product = sanitizeProductsWithVariants([raw], true)[0] as Product;
    const config = { ...rate, discountBasis: 'catalog-price' as const, discountRate: 0.5 };
    const entries = product.variants!.map((variant) => ({ quantity: 1, product: { ...product, variantId: variant.id,
      catalogNumber: variant.catalogNumber, price: variant.price, displayPrice: variant.displayPrice } }));
    const lines = toCartLines(entries, [{ [config.id]: 2189 }, {}]);
    expect(lines.map((line) => line.product.catalogReferenceCents)).toEqual([4377, undefined]);
    expect(computePromoAdjustments(lines, now, [config]).discountTotal).toBe(8.42);
    expect(computePromoAdjustments(toCartLines(entries), now, [config]).discountTotal).toBe(0);
    const guest = sanitizeProductsWithVariants([raw], false)[0] as Product;
    expect(guest.variants!.every((variant) => !('price' in variant) && !('originalPrice' in variant)
      && !('catalogReferenceCents' in variant))).toBe(true);
  });

  it('keeps an independent package on its own price while a true child variant inherits a product promotion', () => {
    const product = { id: 'SYNTH-PARENT', brand, price: 17.11, promotionalPrice: 9.31,
      variants: [{ productId: 'SYNTH-SIBLING', catalogNumber: 'SYNTH-B', spec: '17uZ', price: 19.71 },
        { id: 'SYNTH-VARIANT', catalogNumber: 'SYNTH-V', spec: '19uZ', price: 19.71 }] };
    const [result] = sanitizeProductsWithVariants([product], true);
    expect(result.variants).toMatchObject([{ price: 19.71 }, { price: 9.31, hasProductPromotionalPrice: true }]);
    expect(result.variants?.[0]).not.toHaveProperty('hasProductPromotionalPrice');
  });
});

describe('order-wide promotion choices', () => {
  const giftRule: GiftRuleConfig = { ...base, id: 'SYNTH-GIFT', type: 'gift', eligibleBrand: brand,
    eligibleTerms: ['SYNTH-SKU-QUAL'], minQuantity: 1, giftBrand: brand, giftTerms: ['SYNTH-SKU-GIFT'] };
  const markedGift = { ...item('GIFT', 7.31), promoMark: { ruleId: giftRule.id, price: 0 } };

  it.each(['missing', 'excess'])('keeps other discounts and explains a %s gift entitlement in the cart', (status) => {
    const other = item('OTHER', 10.5);
    const qualifies = status === 'excess' ? [item('QUAL', 11.25, 1, { category: 'SYNTH-B' })] : [];
    const lines = [other, ...qualifies, { ...markedGift, quantity: status === 'excess' ? 2 : 1 }];
    const preview = computePromoAdjustments(lines, now, [giftRule, rate]);
    expect(preview.lineDiscounts).toEqual({ OTHER: 4.2 });
    expect(preview.issues).toEqual([{ ruleId: giftRule.id, message: expect.stringMatching(/赠品/) }]);
    const error = status === 'missing' ? 'GIFT_NOT_TRIGGERED' : 'GIFT_QUOTA_EXCEEDED';
    expect(validateGiftPromotionLines(lines, preview.evals)).toBe(error);
    expect(() => buildUnifiedLegacyPromotionCandidates(lines, now, [giftRule, rate])).toThrow(error);
  });

  it('includes an authorized unpriced gift when assigning its qualifier in the cart and checkout', () => {
    const gift = { ...markedGift, unitPriceCents: null, product: { ...markedGift.product, price: null, serverVerified: true } };
    const lines = [item('QUAL', 11.25), gift, item('OTHER', 10.5)];
    const preview = computePromoAdjustments(lines, now, [giftRule, rate]);
    expect(preview.issues).toEqual([]);
    expect(preview.lineDiscounts).toEqual({ OTHER: 4.2 });
    expect(checkout(lines, [giftRule, rate]).totalCents).toBe(1755);
  });

  it('rejects a marked add-on relying on an unverified main but preserves unrelated fallback rows', () => {
    const rule: AddonRuleConfig = { ...base, id: 'SYNTH-VERIFY', type: 'addon', eligibleBrand: brand,
      eligibleTerms: ['SYNTH-SKU-QUAL'], minQuantity: 1, addonTerms: ['SYNTH-SKU-ADD'], addonPrice: 1.17 };
    const addon = { ...item('ADD', 9.01), promoMark: { ruleId: rule.id, price: rule.addonPrice } };
    for (const id of ['QUAL', 'OTHER']) {
      const lines = [item(id, 7.13, 1, { serverVerified: false }), addon];
      const evaluations = promotionEngine.evaluateRules(lines, [rule], now);
      expect(evaluations[0].triggered).toBe(false);
      expect(validateAddonPromotionLines(lines, evaluations)).toBe(id === 'QUAL' ? 'ADDON_PRODUCT_INVALID' : 'ADDON_NOT_TRIGGERED');
    }
  });

  it('keeps both independent claims and quotes the better whole-cart alternative on either side of the threshold', () => {
    const two = [item('A', 13.25), item('B', 12.25)];
    const plan = expectParity(two, [buy, rate], 1020, [rate.id]);
    expect(plan.evals.flatMap((evaluation) => evaluation.adjustments).map((adjustment) => adjustment.meta?.promoCode))
      .toEqual([rate.promoCode, rate.promoCode]);
    const mixed = [...two, item('C', 11.75, 3, { category: 'SYNTH-B' })];
    // Mixing both activities would discount the two small packs and also free a regular pack.
    expectParity(mixed, [rate, buy], 1175, [buy.id]);
    expectParity([...mixed].reverse(), [buy, rate], 1175, [buy.id]);
    // The built-in catalog price contributes neither a second discount nor a free-unit trigger.
    expectParity([...two, item('D', 21.51, 6, { hasProductPromotionalPrice: true })], [rate, buy], 1020, [rate.id]);
  });

  it('allows complementary rules in one offer and rejects all rules of the competing offer', () => {
    const first = { ...rate, conflictGroupOptionId: 'SYNTH-OPTION-A' };
    const second = { ...buy, id: 'SYNTH-OTHER-CLASS', allowedCategories: ['SYNTH-B'], conflictGroupOptionId: first.conflictGroupOptionId };
    const rival = { ...rate, id: 'SYNTH-OPTION-B', discountRate: 0.35 };
    const lines = [item('A', 9.25), item('B', 8.55, 3, { category: 'SYNTH-B' })];
    expectParity(lines, [rival, second, first], 1225, [first.id, second.id]);
  });

  it('targets the trusted catalog price per unit and retains any lower existing price', () => {
    const catalog = { ...rate, discountRate: 0.5, discountBasis: 'catalog-price' as const };
    const lines = [
      item('SYNTH-DAILY', 70, 1, { catalogReferenceCents: 10000 }),
      item('SYNTH-LOWER', 40, 1, { catalogReferenceCents: 10000 }),
      item('SYNTH-ROUND', 8.73, 3, { catalogReferenceCents: 973 }),
      item('SYNTH-MISSING', 21.93, 1, { catalogReferenceCents: null }),
      item('SYNTH-PROMOTED', 55.39, 1, { catalogReferenceCents: 10000, hasProductPromotionalPrice: true }),
    ];
    const projection = expectParity(lines, [catalog], 3158, [catalog.id]);
    expect(projection.lineDiscounts).toEqual({ 'SYNTH-DAILY': 20, 'SYNTH-ROUND': 11.58 });
    expectParity([lines[0]], [{ ...catalog, discountBasis: 'line-price' }], 3500, [catalog.id]);
  });

  it('skips invalid and unpriced ordinary rows without inventing a candidate or counting a qualifier', () => {
    const valid = [item('A', 13.25), item('B', 12.25)];
    const invalid = [item('X', null, 9), item('Y', -2.81, 9), item('Z', 0, 9), item('W', NaN, 9),
      { ...item('M', 3.57, 9), unitPriceCents: 0 }];
    const built = buildUnifiedLegacyPromotionCandidates([...valid, ...invalid], now, [buy, rate]);
    expect(built.candidates).toHaveLength(2);
    expect(built.candidates.every((candidate) => candidate.promotionId === `legacy-cart:${rate.id}`)).toBe(true);
    expect(computePromoAdjustments([...valid, ...invalid.slice(0, 4)], now, [buy, rate]).discountTotal).toBe(10.2);
  });

  it('prices a cart of many small packs without enumerating mutually exclusive mixtures', () => {
    const lines = Array.from({ length: 40 }, (_, index) => item(String(index).padStart(2, '0'), 12.35));
    expectParity(lines, [rate, buy], 19760, [rate.id]);
  });
});

it('unlocks each of four separately limited add-ons, respects the selected pack, and chooses the lower price', () => {
  const trigger = item('PRIMARY', 10.73);
  const rules: AddonRuleConfig[] = Array.from({ length: 4 }, (_, index) => ({ ...base, exclusive: false, type: 'addon',
    id: `SYNTH-ADDON-${index}`, eligibleBrand: brand, eligibleTerms: [], eligibleExactTerms: [trigger.product.catalogNumber],
    minQuantity: 1, addonBrand: brand, addonTerms: [], addonExactTerms: [`SYNTH-SKU-BENEFIT-${index}`],
    addonSpecs: ['17 µZ'], addonPrice: 2.27 + index, sharedQuotaBasis: 'cart', promoCode: `SYNTH-CODE-${index}` }));
  const benefits = rules.map((_, index) => item(`BENEFIT-${index}`, 9.83, index === 0 ? 2 : 1));
  const large = { ...item('LARGE', 28.13, 1, { catalogNumber: benefits[0].product.catalogNumber, spec: '17uZ × 4',
    id: benefits[0].productId, variantId: 'SYNTH-V-LARGE' }) };
  const fixed: FixedPriceRuleConfig = { ...base, type: 'fixed-price', id: 'SYNTH-FIX', exactTerms: [benefits[2].product.catalogNumber],
    priceBySpec: [{ spec: '17uz', price: 6.79 }] };
  const lines = [trigger, ...benefits, large];
  const projection = expectParity(lines, [...rules, fixed], 2424, rules.map((rule) => rule.id));
  expect(projection.lineDiscounts.LARGE).toBeUndefined();
  expect(projection.lineDiscounts['BENEFIT-0']).toBe(7.56);
  expect(promotionEngine.evaluateRules([{ ...trigger, product: { ...trigger.product, price: null } }], [rules[0]], now)[0].triggered).toBe(false);
});
