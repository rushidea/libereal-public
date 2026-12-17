import { expect, it } from 'vitest';
import { buildUnifiedLegacyPromotionCandidates } from '@/lib/cart-promotions/service';
import type { FixedPriceRuleConfig, StackDiscountRuleConfig } from '@/lib/cart-promotions/types';
import { solvePromotionPlanWithAssignments } from '@/lib/promotion-plan-solver';
import { calculateUnifiedPromotionPricing } from '@/lib/unified-promotion-pricing';
import type { BoundPromotion } from '@/data/promotion-calculation';
import { enumeratePromotionCandidates, type CandidateCartLine } from '@/lib/promotion-candidate-enumerator';

const now = new Date('2030-01-05T00:00:00Z');
const recordMilliseconds = (name: string, start: number) => {
  const milliseconds = performance.now() - start;
  console.info(JSON.stringify({ pressure: name, milliseconds }));
  expect(milliseconds).toBeLessThan(1000);
};
const source = (i: number, quantity = 1) => ({ id: `s${i}`, productId: `s${i}`, variantId: null, quantity, unitPriceCents: 1000,
  product: { id: `s${i}`, brand: 'Synthetic', catalogNumber: `SYN-${i}`, name: `Synthetic ${i}`, price: 10 } });
const cart = (lines: ReturnType<typeof source>[]) => lines.map((line) => ({ productId: line.productId, variantId: null, quantity: line.quantity, totalCents: line.quantity * 1000 }));
const fixed: FixedPriceRuleConfig = { id: 'fixed', type: 'fixed-price', enabled: true, name: 'fixed', description: '', terms: ['SYN-'], priceByTerm: [{ term: 'SYN-', price: 5 }] };
const stack: StackDiscountRuleConfig = { id: 'stack', type: 'stack-discount', enabled: true, name: 'stack', description: '', terms: ['SYN-'], discountRate: 0.7 };

it.each([['fixed', fixed, 500], ['stack', stack, 700]] as const)('prices 15 independent %s items exactly without a search limit', (_name, rule, unit) => {
  const lines = Array.from({ length: 15 }, (_, i) => source(i));
  const start = performance.now();
  const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, [rule]);
  const result = solvePromotionPlanWithAssignments(cart(lines), candidates);
  expect(result.totalCents).toBe(15 * unit);
  expect(result.promotionIds).toEqual([`legacy-cart:${rule.id}`]);
  recordMilliseconds(_name, start);
});

it('prices a 500-unit eligible cart with the exact fixed offer', () => {
  const lines = [source(0, 500)];
  const start = performance.now();
  const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, [fixed]);
  expect(solvePromotionPlanWithAssignments(cart(lines), candidates).totalCents).toBe(250000);
  recordMilliseconds('500-units', start);
});

it('covers more than eight unpriced products using verified catalog prices', () => {
  const lines: CandidateCartLine[] = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, productId: `s${i}`, variantId: null, quantity: 1,
    unitPriceCents: null, basePriceCents: null, catalogReferenceCents: 1000 }));
  const campaign: BoundPromotion = { id: 'catalog', name: 'catalog', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', priceBasis: 'catalog', repeat: true, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'percentage', basisPoints: 5000 } },
    bindings: lines.map((line) => ({ productId: line.productId, variantId: null, groupKey: 'main' })) };
  const start = performance.now();
  expect(calculateUnifiedPromotionPricing(lines, [campaign], now).totalCents).toBe(5000);
  recordMilliseconds('ten-unpriced-catalog', start);
  const once = { ...campaign, definition: { ...campaign.definition, repeat: false } };
  expect(() => calculateUnifiedPromotionPricing(lines, [once], now)).toThrow('PROMOTION_PRICE_COVERAGE_REQUIRED');
});

it('prices four main products and ten two-unit add-ons within one shared cart quota', () => {
  const mains = Array.from({ length: 4 }, (_, i) => ({ ...source(i, 5), product: { ...source(i, 5).product, catalogNumber: `MAIN-${i}` } }));
  const addons = Array.from({ length: 10 }, (_, i) => ({ ...source(i + 10, 2),
    product: { ...source(i + 10, 2).product, catalogNumber: `ADD-${i}` }, promoMark: { ruleId: `addon-${i}`, price: 5 } }));
  const rules = addons.map((_, i) => ({ id: `addon-${i}`, type: 'addon' as const, enabled: true, name: `addon-${i}`, description: '',
    eligibleBrand: 'Synthetic', eligibleTerms: ['MAIN-'], minQuantity: 1, addonPrice: 5, maxAddonsPerTrigger: 1,
    addonBrand: 'Synthetic', addonTerms: [`ADD-${i}`], sharedQuotaGroup: 'synthetic-shared', sharedQuotaMode: 'item' as const,
    sharedQuotaBasis: 'cart' as const }));
  const lines = [...mains, ...addons];
  const start = performance.now();
  const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, rules);
  expect(solvePromotionPlanWithAssignments(cart(lines), candidates).totalCents).toBe(30000);
  recordMilliseconds('four-main-ten-addons', start);
});

it('prices fifteen fixed and fifteen stack items together under competing activities', () => {
  const lines = Array.from({ length: 30 }, (_, i) => ({ ...source(i), product: { ...source(i).product, catalogNumber: i < 15 ? `FIX-${i}` : `STACK-${i}` } }));
  const fixedRule = { ...fixed, terms: ['FIX-'], priceByTerm: [{ term: 'FIX-', price: 5 }] };
  const stackRule = { ...stack, terms: ['STACK-'] };
  const start = performance.now();
  const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, [fixedRule, stackRule]);
  expect(solvePromotionPlanWithAssignments(cart(lines), candidates).totalCents).toBe(15 * 500 + 15 * 700);
  recordMilliseconds('mixed-fifteen-fixed-fifteen-stack', start);
});

it.each([17, 20])('handles a synthetic seventeen-product topology and %i units with forty-one active rules', (units) => {
  const identifiers = [...Array.from({ length: 7 }, (_, i) => `M7-${i}`), 'T7',
    ...Array.from({ length: 3 }, (_, i) => `M3-${i}`), 'T3', 'M5', 'M2', 'GIFT-MAIN', 'FIX-MAIN', 'CART-ADD'];
  const lines = identifiers.map((catalogNumber, i) => {
    const quantity = units === 20 && [5, 8, 11].includes(i) ? 2 : 1;
    return { ...source(i, quantity), product: { ...source(i, quantity).product, catalogNumber } };
  });
  const addonRule = (id: string, main: string, addon: string, minQuantity: number) => ({ id, type: 'addon' as const, enabled: true,
    name: id, description: '', eligibleBrand: 'Synthetic', eligibleTerms: [main], minQuantity, addonPrice: 2,
    addonBrand: 'Synthetic', addonTerms: [addon], maxAddonsPerTrigger: 1 });
  const active = [
    addonRule('qualifies-seven', 'M7-', 'T7', 6), addonRule('seven-alt-a', 'M7-', 'T7', 9), addonRule('seven-alt-b', 'M7-', 'T7', 10),
    { ...addonRule('three-not-enough', 'M3-', 'T3', 4), maxAddonsPerTrigger: 2 },
    ...Array.from({ length: 5 }, (_, i) => addonRule(`five-rules-${i}`, 'M5', 'T3', 10)),
    addonRule('two-eligible-a', 'M2', 'T3', 2), addonRule('two-eligible-b', 'M2', 'T3', 3),
    { id: 'gift', type: 'gift' as const, enabled: true, name: 'gift', description: '', eligibleBrand: 'Synthetic',
      eligibleTerms: ['GIFT-MAIN'], giftTerms: ['NO-GIFT'], minQuantity: 1 },
    { ...fixed, id: 'fixed-main', terms: ['FIX-MAIN'], priceByTerm: [{ term: 'FIX-MAIN', price: 5 }] },
    { ...addonRule('cart-wide', 'FIX-MAIN', 'CART-ADD', 1), sharedQuotaGroup: 'cart-group', sharedQuotaMode: 'item' as const, sharedQuotaBasis: 'cart' as const },
    ...Array.from({ length: 27 }, (_, i) => addonRule(`inactive-match-${i}`, `ABSENT-MAIN-${i}`, `ABSENT-ADD-${i}`, 1)),
  ];
  expect(lines).toHaveLength(17);
  expect(active).toHaveLength(41);
  expect(lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(units);
  const start = performance.now();
  const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, active);
  const result = solvePromotionPlanWithAssignments(cart(lines), candidates);
  expect(result.totalCents).toBe(units === 20 ? 16300 : 14900);
  recordMilliseconds(`seventeen-products-${units}-units-forty-one-rules`, start);
});

it('skips a wide qualified-main cart when the benefit group is absent', () => {
  const lines = Array.from({ length: 12 }, (_, i) => {
    const id = `candidate-${i}`;
    return { id, sourceLineId: id, productId: id, variantId: null, quantity: i === 0 ? 40 : 1,
      unitPriceCents: 1000, basePriceCents: 1000 };
  });
  const offer: BoundPromotion = {
    id: 'missing-benefit', name: 'Synthetic', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'addon', repeat: true, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'qualifier', unit: 'item', quantity: 2 },
        { key: 'benefit', role: 'benefit', unit: 'item', quantity: 1 }],
      benefit: { kind: 'fixed-price', unitPriceCents: 100 } },
    bindings: [...lines.map(({ productId }) => ({ productId, variantId: null, groupKey: 'main' })),
      { productId: 'absent-benefit', variantId: null, groupKey: 'benefit' }],
  };
  expect(enumeratePromotionCandidates(lines, [offer], now).candidates).toEqual([]);
});

it('prices all fifty-five two-unit allocations without repeatedly scanning off-cart bindings', () => {
  const lines = Array.from({ length: 10 }, (_, i) => {
    const id = `candidate-${i}`;
    return { id, productId: id, variantId: null, quantity: 100, unitPriceCents: 1000, basePriceCents: 1000 };
  });
  const offer: BoundPromotion = {
    id: 'limited-offer', name: 'Synthetic', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: true, maxApplications: 1, partialBenefit: false,
      groups: [{ key: 'benefit', role: 'benefit', unit: 'item', quantity: 2 }],
      benefit: { kind: 'fixed-price', unitPriceCents: 500 } },
    bindings: [...lines.map(({ productId }) => ({ productId, variantId: null, groupKey: 'benefit' })),
      ...Array.from({ length: 1700 }, (_, index) => ({ productId: `absent-${index}`, variantId: null, groupKey: 'benefit' }))],
  };
  const { cart, candidates } = enumeratePromotionCandidates(lines, [offer], now);
  expect(candidates).toHaveLength(55);
  for (const { lines: claims } of candidates) {
    expect(claims.flatMap(({ priceBands }) => priceBands ?? [])
      .filter(({ source }) => source === 'promotion').reduce((sum, band) => sum + band.quantity, 0)).toBe(2);
  }
  expect(solvePromotionPlanWithAssignments(cart, candidates).totalCents).toBe(999000);
});


it.each([[450, 1], [455, 126]])('visits only the distinct ways to apportion a %i-cent group', (target, count) => {
  const lines = Array.from({ length: 9 }, (_, i) => ({ id: `sku-${i}`, productId: `sku-${i}`, variantId: null,
    quantity: 1, unitPriceCents: 100, basePriceCents: 100 }));
  const group: BoundPromotion = {
    id: 'group-price', name: 'Synthetic', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'bundle', repeat: false, maxApplications: null, partialBenefit: false,
      groups: [{ key: 'main', role: 'qualifier-and-benefit', unit: 'item', quantity: 9 }],
      benefit: { kind: 'group-price', groupPriceCents: target } },
    bindings: lines.map(({ productId }) => ({ productId, variantId: null, groupKey: 'main' })),
  };
  const { candidates } = enumeratePromotionCandidates(lines, [group], now);
  expect(candidates).toHaveLength(count);
  expect(new Set(candidates.map(({ allocationId }) => allocationId)).size).toBe(count);
  for (const candidate of candidates) {
    expect(candidate.lines.reduce((sum, line) => sum + line.totalAfterCents!, 0)).toBe(target);
    expect(candidate.lines.filter(({ totalAfterCents }) => totalAfterCents === 51)).toHaveLength(target - 450);
  }
});

it('avoids scanning unused same-SKU quantities when one package can apply', () => {
  const line = { id: 'sku', productId: 'sku', variantId: null, quantity: 50000, unitPriceCents: 100, basePriceCents: 100 };
  const offer: BoundPromotion = {
    id: 'one-package', name: 'Synthetic', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'same-sku-gift', repeat: false, maxApplications: null, partialBenefit: false, freeQuantity: 1,
      groups: [{ key: 'main', role: 'qualifier-and-benefit', unit: 'item', quantity: 2 }],
      benefit: { kind: 'gift' } },
    bindings: [{ productId: 'sku', variantId: null, groupKey: 'main' }],
  };
  const { candidates } = enumeratePromotionCandidates([line], [offer], now);
  expect(candidates).toHaveLength(1);
  expect(candidates[0].lines[0].priceBands).toEqual([
    { unitCents: 0, quantity: 1, source: 'promotion' },
    { unitCents: 100, quantity: 49999, source: 'ordinary' },
  ]);
});


it('does not permute a free-unit batch whose prices already determine the order', () => {
  const lines = Array.from({ length: 9 }, (_, i) => ({ id: `sku-${i}`, productId: `sku-${i}`, variantId: null,
    quantity: 1, unitPriceCents: 100 + i, basePriceCents: 100 + i }));
  const offer: BoundPromotion = {
    id: 'free-unit', name: 'Synthetic', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'buy-n-get-m', repeat: false, maxApplications: null, partialBenefit: false, freeQuantity: 1,
      groups: [{ key: 'main', role: 'qualifier-and-benefit', unit: 'item', quantity: 9 }],
      benefit: { kind: 'gift' } },
    bindings: lines.map(({ productId }) => ({ productId, variantId: null, groupKey: 'main' })),
  };
  const { candidates } = enumeratePromotionCandidates(lines, [offer], now);
  expect(candidates).toHaveLength(1);
  expect(candidates[0].lines.map(({ totalAfterCents }) => totalAfterCents)).toEqual([0, 101, 102, 103, 104, 105, 106, 107, 108]);
});
