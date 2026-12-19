import { describe, expect, it } from 'vitest';
import { solvePromotionPlanWithAssignments, type PromotionPlanLine, type QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';

// Deliberately exhaustive and independent: each bit denotes a whole offer. This
// reference never invokes a production enumerator, pricing function or solver.
function exhaustive(cart: PromotionPlanLine[], offers: QualifiedPlanCandidate[]) {
  let best: { totalCents: number; keys: string[] } | undefined;
  for (let mask = 0; mask < 2 ** offers.length; mask++) {
    const used = new Set<string>(); const allKeys = new Set<string>(); const exclusive = new Set<string>(); const groups = new Set<string>(); const ids = new Set<string>();
    const prices = new Map<string, number>(); const keys: string[] = [];
    let valid = true;
    for (let i = 0; i < offers.length; i++) {
      if (!(mask & (1 << i))) continue;
      const offer = offers[i]; const group = offer.conflictGroupId ?? offer.promotionId;
      if (!offer.qualified || groups.has(group) || ids.has(offer.promotionId)) { valid = false; break; }
      groups.add(group); ids.add(offer.promotionId);
      keys.push(JSON.stringify([offer.promotionId, offer.allocationId ?? offer.promotionId]));
      const claimed = offer.lines.map((line) => JSON.stringify([line.productId, line.variantId]));
      if (claimed.some((key) => exclusive.has(key)) || (offer.exclusiveKeys ?? []).some((key) => allKeys.has(key))) { valid = false; break; }
      for (const key of offer.exclusiveKeys ?? []) exclusive.add(key);
      for (const line of offer.lines) {
        const key = JSON.stringify([line.productId, line.variantId]);
        allKeys.add(key);
        if (used.has(key)) { valid = false; break; }
        used.add(key);
        const original = cart.find((entry) => entry.productId === line.productId && entry.variantId === line.variantId)!;
        prices.set(key, line.role === 'qualifier' ? original.totalCents! : line.totalAfterCents!);
      }
      if (!valid) break;
    }
    if (!valid) continue;
    let total = 0;
    for (const item of cart) {
      const value = prices.get(JSON.stringify([item.productId, item.variantId])) ?? item.totalCents;
      if (value === null) { valid = false; break; }
      total += value;
    }
    if (!valid) continue;
    keys.sort();
    const compare = (a: string[], b: string[]) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
      }
      return a.length - b.length;
    };
    if (!best || total < best.totalCents || (total === best.totalCents && compare(keys, best.keys) < 0)) best = { totalCents: total, keys };
  }
  if (!best) return undefined;
  const pairs = best.keys.map((key) => JSON.parse(key) as [string, string]);
  return { totalCents: best.totalCents, promotionIds: pairs.map((pair) => pair[0]), allocationIds: pairs.map((pair) => pair[1]) };
}

describe('independent exhaustive promotion reference', () => {
  it('matches randomized whole-offer combinations, conflicts, missing prices and ties', () => {
    let state = 123456789;
    const random = (n: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return (state >>> 12) % n; };
    for (let run = 0; run < 160; run++) {
      const cart: PromotionPlanLine[] = Array.from({ length: 4 }, (_, i) => ({ productId: `s${i}`, variantId: null, quantity: 1, totalCents: random(6) === 0 ? null : 100 }));
      const offers: QualifiedPlanCandidate[] = Array.from({ length: 7 }, (_, i) => {
        const first = random(4); const second = random(4);
        const products = first === second ? [first] : [first, second];
        return { promotionId: `p${i}`, qualified: random(8) !== 0, conflictGroupId: `g${random(5)}`,
          lines: products.map((index) => ({ productId: `s${index}`, variantId: null, quantity: 1, totalAfterCents: 20 + 20 * random(5) })) };
      });
      const expected = exhaustive(cart, offers);
      if (!expected) {
        expect(() => solvePromotionPlanWithAssignments(cart, offers)).toThrow('PROMOTION_PRICE_COVERAGE_REQUIRED');
      } else {
        expect(solvePromotionPlanWithAssignments(cart, offers)).toMatchObject(expected!);
        expect(solvePromotionPlanWithAssignments([...cart].reverse(), [...offers].reverse())).toMatchObject(expected!);
      }
    }
  });
});

it('independently prices randomized database offers from raw inputs', async () => {
  const { calculateUnifiedPromotionPricing } = await import('@/lib/unified-promotion-pricing');
  type BoundPromotion = import('@/data/promotion-calculation').BoundPromotion;
  const now = new Date('2030-01-05T00:00:00Z');
  let seed = 918273;
  const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 12) % n; };
  for (let run = 0; run < 80; run++) {
    const lines = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, productId: `s${i}`, variantId: null, quantity: 1,
      unitPriceCents: 1000, basePriceCents: 1000 }));
    const offers = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, product: random(4), price: 100 + random(8) * 100 }));
    const rules: BoundPromotion[] = offers.map(({ id, product, price }) => ({ id, name: id, version: 1, status: 'active',
      startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
      definition: { schemaVersion: 1, template: 'direct-price', repeat: false, maxApplications: null, partialBenefit: true,
        groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'fixed-price', unitPriceCents: price } },
      bindings: [{ productId: `s${product}`, variantId: null, groupKey: 'main' }] }));
    // Enumerate choosing no offer or one offer per raw SKU; each rule binds one SKU.
    let expected = 0;
    for (let i = 0; i < lines.length; i++) expected += Math.min(1000, ...offers.filter((offer) => offer.product === i).map((offer) => offer.price));
    const result = calculateUnifiedPromotionPricing(lines, rules, now);
    expect(result.totalCents).toBe(expected);
    expect(calculateUnifiedPromotionPricing([...lines].reverse(), [...rules].reverse(), now).totalCents).toBe(expected);
  }
});

it('preserves qualifier occupancy, SKU variants, exclusivity and the global tie break', () => {
  const cart: PromotionPlanLine[] = [
    { productId: 'main', variantId: 'v1', quantity: 1, totalCents: 100 },
    { productId: 'main', variantId: 'v2', quantity: 1, totalCents: 100 },
    { productId: 'gift', variantId: null, quantity: 1, totalCents: 100 },
    { productId: 'other', variantId: null, quantity: 1, totalCents: 100 },
  ];
  const offers: QualifiedPlanCandidate[] = [
    { promotionId: 'a', allocationId: 'a1', qualified: true, exclusiveKeys: [JSON.stringify(['main', 'v1'])],
      lines: [{ productId: 'main', variantId: 'v1', quantity: 1, role: 'qualifier' }, { productId: 'gift', variantId: null, quantity: 1, totalAfterCents: 30 }] },
    { promotionId: 'b', qualified: true, lines: [{ productId: 'main', variantId: 'v1', quantity: 1, totalAfterCents: 10 }] },
    { promotionId: 'c', qualified: true, lines: [{ productId: 'main', variantId: 'v2', quantity: 1, totalAfterCents: 40 }] },
    { promotionId: 'd', qualified: true, lines: [{ productId: 'other', variantId: null, quantity: 1, totalAfterCents: 100 }] },
  ];
  const expected = exhaustive(cart, offers);
  expect(expected?.totalCents).toBe(250);
  expect(solvePromotionPlanWithAssignments(cart, offers)).toMatchObject(expected!);
  expect(solvePromotionPlanWithAssignments([...cart].reverse(), [...offers].reverse())).toMatchObject(expected!);
});

it('matches arithmetic from raw randomized buy-N and bundle rules', async () => {
  const { enumerateLegacyBuyNCandidates, enumerateLegacyBundleCandidates } = await import('@/lib/cart-promotions/service');
  let seed = 447711;
  const random = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 12) % n; };
  for (let run = 0; run < 40; run++) {
    const lines = Array.from({ length: 3 }, (_, i) => {
      const cents = 200 + 100 * random(8);
      return { id: `s${i}`, productId: `s${i}`, variantId: null, quantity: 1, unitPriceCents: cents,
        product: { id: `s${i}`, brand: 'Synthetic', catalogNumber: `SYN-${i}`, name: `Synthetic ${i}`, price: cents / 100 } };
    });
    const cart = lines.map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: line.unitPriceCents }));
    const buy = { id: 'buy', type: 'buy-n-get-m' as const, enabled: true, name: 'buy', description: '', terms: ['SYN-'], groupSize: 3, freeCount: 1 };
    const total = lines.reduce((sum, line) => sum + line.unitPriceCents, 0);
    expect(solvePromotionPlanWithAssignments(cart, enumerateLegacyBuyNCandidates(lines, buy)).totalCents).toBe(total - Math.min(...lines.map((line) => line.unitPriceCents)));
    const bundle = { id: 'bundle', type: 'bundle' as const, enabled: true, name: 'bundle', description: '',
      items: [{ terms: ['SYN-'], quantity: 2 }], discountKind: 'fixed' as const, discountValue: 1 };
    expect(solvePromotionPlanWithAssignments(cart, enumerateLegacyBundleCandidates(lines, bundle)).totalCents).toBe(total - 100);
  }
});

it('compares a zero-saving optional component against the global lexicographic sequence', () => {
  const cart: PromotionPlanLine[] = [
    { productId: 'first', variantId: null, quantity: 1, totalCents: 100 },
    { productId: 'second', variantId: null, quantity: 1, totalCents: 100 },
  ];
  const offers: QualifiedPlanCandidate[] = [
    { promotionId: 'a', qualified: true, lines: [{ productId: 'first', variantId: null, quantity: 1, totalAfterCents: 100 }] },
    { promotionId: 'z', qualified: true, lines: [{ productId: 'second', variantId: null, quantity: 1, totalAfterCents: 50 }] },
  ];
  const expected = exhaustive(cart, offers);
  expect(expected).toEqual({ totalCents: 150, promotionIds: ['a', 'z'], allocationIds: ['a', 'z'] });
  expect(solvePromotionPlanWithAssignments(cart, offers)).toMatchObject(expected!);
});

it('independently computes gift and addon prices from synthetic raw rules', async () => {
  const { enumerateLegacyGiftCandidates, enumerateLegacyAddonCandidates } = await import('@/lib/cart-promotions/service');
  const now = new Date('2030-01-05T00:00:00Z');
  let seed = 722733;
  for (let run = 0; run < 40; run++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const price = 200 + 100 * ((seed >>> 12) % 7);
    const main = { id: 'm', productId: 'm', variantId: null, quantity: 1, unitPriceCents: 1000,
      product: { id: 'm', brand: 'Synthetic', catalogNumber: 'MAIN', name: 'Main', price: 10 } };
    const gift = { id: 'g', productId: 'g', variantId: null, quantity: 1, unitPriceCents: price,
      product: { id: 'g', brand: 'Synthetic', catalogNumber: 'GIFT', name: 'Gift', price: price / 100 }, promoMark: { ruleId: 'gift', price: 0 } };
    const cart = [main, gift].map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: line.unitPriceCents }));
    const giftRule = { id: 'gift', type: 'gift' as const, enabled: true, name: 'gift', description: '', eligibleBrand: 'Synthetic',
      eligibleTerms: ['MAIN'], giftTerms: ['GIFT'], minQuantity: 1 };
    expect(solvePromotionPlanWithAssignments(cart, enumerateLegacyGiftCandidates([main, gift], giftRule, now)).totalCents).toBe(1000);
    const addonRule = { id: 'addon', type: 'addon' as const, enabled: true, name: 'addon', description: '', eligibleBrand: 'Synthetic',
      eligibleTerms: ['MAIN'], minQuantity: 1, addonPrice: 1, addonBrand: 'Synthetic', addonTerms: ['GIFT'] };
    const addon = { ...gift, promoMark: { ruleId: 'addon', price: 1 } };
    expect(solvePromotionPlanWithAssignments(cart, enumerateLegacyAddonCandidates([main, addon], addonRule, now)).totalCents).toBe(1100);
  }
});

it('independently compares mixed fixed and stack offers on randomized raw baskets', async () => {
  const { buildUnifiedLegacyPromotionCandidates } = await import('@/lib/cart-promotions/service');
  let seed = 7623401;
  const random = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 12) % n; };
  for (let run = 0; run < 60; run++) {
    const fixedCents = 200 + 100 * random(6);
    const lines = Array.from({ length: 3 }, (_, i) => {
      const price = 1000 + 200 * random(5);
      return { id: `s${i}`, productId: `s${i}`, variantId: null, quantity: 1, unitPriceCents: price,
        product: { id: `s${i}`, brand: 'Synthetic', catalogNumber: `SYN-${i}`, name: `Synthetic ${i}`, price: price / 100 } };
    });
    const fixed = { id: 'fixed', type: 'fixed-price' as const, enabled: true, name: 'fixed', description: '', terms: ['SYN-'],
      priceByTerm: [{ term: 'SYN-', price: fixedCents / 100 }] };
    const stack = { id: 'stack', type: 'stack-discount' as const, enabled: true, name: 'stack', description: '', terms: ['SYN-'], discountRate: 0.5 };
    const cart = lines.map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: line.unitPriceCents }));
    const expected = lines.reduce((sum, line) => sum + Math.min(line.unitPriceCents, fixedCents, line.unitPriceCents / 2), 0);
    const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, new Date('2030-01-05'), [fixed, stack]);
    expect(solvePromotionPlanWithAssignments(cart, candidates).totalCents).toBe(expected);
  }
});

it('retains a zero-saving database allocation when the old whole-rule tie break selects it', async () => {
  const { calculateUnifiedPromotionPricing } = await import('@/lib/unified-promotion-pricing');
  const lines = [
    { id: 'a', productId: 'a', variantId: null, quantity: 1, unitPriceCents: 300, basePriceCents: 300 },
    { id: 'b', productId: 'b', variantId: null, quantity: 1, unitPriceCents: 100, basePriceCents: 100 },
  ];
  const campaign: import('@/data/promotion-calculation').BoundPromotion = { id: 'p', name: 'p', version: 1, status: 'active',
    startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: true, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'fixed-price', unitPriceCents: 200 } },
    bindings: lines.map((line) => ({ productId: line.productId, variantId: null, groupKey: 'main' })) };
  const claims = [
    { productId: 'a', variantId: null, quantity: 1, totalAfterCents: 200, priceBands: [{ unitCents: 200, quantity: 1, source: 'promotion' }] },
    { productId: 'b', variantId: null, quantity: 1, totalAfterCents: 100, priceBands: [{ unitCents: 100, quantity: 1, source: 'ordinary' }] },
  ];
  const result = calculateUnifiedPromotionPricing(lines, [campaign], new Date('2030-01-05'));
  expect(result.totalCents).toBe(300);
  expect(result.promotionIds).toEqual(['p']);
  expect(result.allocationIds).toEqual([JSON.stringify(claims)]);
});

it('retains source identity and the verified minimum when database prices overlap', async () => {
  const { calculateUnifiedPromotionPricing } = await import('@/lib/unified-promotion-pricing');
  const lines = [
    { id: 'first', sourceLineId: 'first', productId: 'a', variantId: null, quantity: 1, unitPriceCents: 300, basePriceCents: 300, minimumUnitCents: 250 },
    { id: 'second', sourceLineId: 'second', productId: 'a', variantId: null, quantity: 1, unitPriceCents: 100, basePriceCents: 100, minimumUnitCents: 100 },
  ];
  const campaign: import('@/data/promotion-calculation').BoundPromotion = { id: 'p', name: 'p', version: 1, status: 'active',
    startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: true, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'fixed-price', unitPriceCents: 50 } },
    bindings: [{ productId: 'a', variantId: null, groupKey: 'main' }] };
  const result = calculateUnifiedPromotionPricing(lines, [campaign], new Date('2030-01-05'));
  expect(result.totalCents).toBe(350);
  expect(result.lines[0].priceBands).toEqual(expect.arrayContaining([
    expect.objectContaining({ sourceLineId: 'first', unitCents: 250 }),
    expect.objectContaining({ sourceLineId: 'second', unitCents: 100 }),
  ]));
});

it('shares a qualifying main with only its explicitly named fixed-price companion', () => {
  const cart: PromotionPlanLine[] = ['main', 'addon'].map((productId) => ({ productId, variantId: null, quantity: 1, totalCents: 100 }));
  const fixed: QualifiedPlanCandidate = { promotionId: 'fixed', qualified: true,
    lines: [{ productId: 'main', variantId: null, quantity: 1, totalAfterCents: 50 }] };
  const addon: QualifiedPlanCandidate = { promotionId: 'addon', qualified: true,
    lines: [{ productId: 'main', variantId: null, quantity: 1, role: 'qualifier' },
      { productId: 'addon', variantId: null, quantity: 1, totalAfterCents: 20 }],
    addonSelection: { ruleId: 'addon', selections: [{ sourceLineId: 'addon', productId: 'addon', variantId: null, quantity: 1, perSelection: 1 }] },
    fixedPriceCompanion: { promotionId: 'fixed', qualifiers: [JSON.stringify(['main', null])] } };
  expect(solvePromotionPlanWithAssignments(cart, [fixed, addon]).totalCents).toBe(70);
  expect(solvePromotionPlanWithAssignments(cart, [fixed, { ...addon, fixedPriceCompanion: undefined }]).totalCents).toBe(120);
  const forged = { ...addon, fixedPriceCompanion: { promotionId: 'fixed', qualifiers: [JSON.stringify(['addon', null])] } };
  expect(() => solvePromotionPlanWithAssignments(cart, [fixed, forged])).toThrow('INVALID_PROMOTION_CANDIDATE');
});

it('limits two distinct addon offers sharing one cart-wide qualifying unit', () => {
  const cart: PromotionPlanLine[] = ['main', 'x', 'y'].map((productId) => ({ productId, variantId: null, quantity: 1, totalCents: 100 }));
  const makeOffer = (id: string, productId: string, price: number): QualifiedPlanCandidate => ({ promotionId: id, qualified: true,
    lines: [{ productId, variantId: null, quantity: 1, totalAfterCents: price,
      priceBands: [{ sourceLineId: productId, quantity: 1, unitCents: price, source: 'promotion' }] }],
    addonSelection: { ruleId: id, selections: [{ sourceLineId: productId, productId, variantId: null, quantity: 1, perSelection: 1 }] },
    sharedQuota: { groupId: 'shared', ruleId: id, cartWide: true,
      scope: { eligibleBrand: 'Synthetic', eligibleTerms: ['MAIN'], eligibleExactTerms: [], eligibleNameIncludes: [], minQuantity: 1, selection: false, maxAddonsPerTrigger: 1 },
      qualifiers: [{ sourceLineId: 'main', productId: 'main', variantId: null, brand: 'Synthetic', catalogNumber: 'MAIN', name: 'main', quantity: 1 }],
      selections: [{ sourceLineId: productId, productId, variantId: null, quantity: 1, perSelection: 1 }], baselineSelections: [] } });
  const offers = [makeOffer('x-offer', 'x', 50), makeOffer('y-offer', 'y', 20)];
  const result = solvePromotionPlanWithAssignments(cart, offers);
  expect(result.totalCents).toBe(220);
  expect(result.promotionIds).toEqual(['y-offer']);
});

it.each([false, true])('allows multiple addon companions to share the same fixed main (atomic=%s)', (atomic) => {
  const cart: PromotionPlanLine[] = ['main', 'a', 'b'].map((productId) => ({ productId, variantId: null, quantity: 1, totalCents: 100 }));
  const fixed: QualifiedPlanCandidate = { promotionId: 'z-fixed', qualified: true,
    ...(atomic ? { independent: { order: 0 } } : {}),
    lines: [{ productId: 'main', variantId: null, quantity: 1, totalAfterCents: 99 }] };
  const addon = (id: string, productId: string, price: number): QualifiedPlanCandidate => ({ promotionId: id, qualified: true,
    lines: [{ productId: 'main', variantId: null, quantity: 1, role: 'qualifier' },
      { productId, variantId: null, quantity: 1, totalAfterCents: price }],
    addonSelection: { ruleId: id, selections: [{ sourceLineId: productId, productId, variantId: null, quantity: 1, perSelection: 1 }] },
    fixedPriceCompanion: { promotionId: 'z-fixed', qualifiers: [JSON.stringify(['main', null])] } });
  const offers = [fixed, addon('a-addon', 'a', 10), addon('b-addon', 'b', 20)];
  for (const input of [offers, [...offers].reverse()]) {
    const result = solvePromotionPlanWithAssignments(cart, input);
    expect(result.totalCents).toBe(129);
    expect(result.promotionIds).toEqual(['a-addon', 'b-addon', 'z-fixed']);
  }
});

it('independently compares mixed gift, fixed-price and shared-quota addon raw rules', async () => {
  const { buildUnifiedLegacyPromotionCandidates } = await import('@/lib/cart-promotions/service');
  const now = new Date('2030-01-05T00:00:00Z');
  let seed = 1013107;
  for (let run = 0; run < 40; run++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const giftPrice = 300 + 100 * ((seed >>> 12) % 6);
    const main = { id: 'm', productId: 'm', variantId: null, quantity: 1, unitPriceCents: 1000,
      product: { id: 'm', brand: 'Synthetic', catalogNumber: 'MAIN', name: 'Main', price: 10 } };
    const gift = { id: 'g', productId: 'g', variantId: null, quantity: 1, unitPriceCents: giftPrice,
      product: { id: 'g', brand: 'Synthetic', catalogNumber: 'GIFT', name: 'Gift', price: giftPrice / 100 }, promoMark: { ruleId: 'gift', price: 0 } };
    const addon = { id: 'a', productId: 'a', variantId: null, quantity: 1, unitPriceCents: 500,
      product: { id: 'a', brand: 'Synthetic', catalogNumber: 'ADDON', name: 'Addon', price: 5 }, promoMark: { ruleId: 'addon', price: 2 } };
    const giftRule = { id: 'gift', type: 'gift' as const, enabled: true, name: 'gift', description: '', eligibleBrand: 'Synthetic',
      eligibleTerms: ['MAIN'], giftTerms: ['GIFT'], minQuantity: 1 };
    const addonRule = { id: 'addon', type: 'addon' as const, enabled: true, name: 'addon', description: '', eligibleBrand: 'Synthetic',
      eligibleTerms: ['MAIN'], minQuantity: 1, addonPrice: 2, addonBrand: 'Synthetic', addonTerms: ['ADDON'],
      maxAddonsPerTrigger: 1, sharedQuotaGroup: 'shared', sharedQuotaMode: 'item' as const, sharedQuotaBasis: 'cart' as const };
    const fixed = { id: 'fixed', type: 'fixed-price' as const, enabled: true, name: 'fixed', description: '', terms: ['MAIN'], priceByTerm: [{ term: 'MAIN', price: 5 }] };
    const lines = [main, gift, addon];
    const cart = lines.map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: line.unitPriceCents }));
    const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, [giftRule, addonRule, fixed]);
    // The one shared addon costs 200; the main is either undiscounted with a
    // free gift, or costs 500 with the gift at its ordinary price.
    expect(solvePromotionPlanWithAssignments(cart, candidates).totalCents).toBe(200 + Math.min(1000, 500 + giftPrice));
  }
});

it('independently compares raw fixed companion addons against a competing gift', async () => {
  const { buildUnifiedLegacyPromotionCandidates } = await import('@/lib/cart-promotions/service');
  const now = new Date('2030-01-05T00:00:00Z');
  let seed = 424207;
  for (let run = 0; run < 40; run++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const giftPrice = 300 + 100 * ((seed >>> 12) % 7);
    const main = { id: 'm', productId: 'm', variantId: null, quantity: 1, unitPriceCents: 1000,
      product: { id: 'm', brand: 'Synthetic', catalogNumber: 'MAIN', name: 'Main', price: 10 } };
    const gift = { id: 'g', productId: 'g', variantId: null, quantity: 1, unitPriceCents: giftPrice,
      product: { id: 'g', brand: 'Synthetic', catalogNumber: 'GIFT', name: 'Gift', price: giftPrice / 100 }, promoMark: { ruleId: 'gift', price: 0 } };
    const addon = (id: string, cents: number) => ({ id, productId: id, variantId: null, quantity: 1, unitPriceCents: 500,
      product: { id, brand: 'Synthetic', catalogNumber: id.toUpperCase(), name: id, price: 5 }, promoMark: { ruleId: `addon-${id}`, price: cents / 100 } });
    const a = addon('a', 100); const b = addon('b', 200);
    const giftRule = { id: 'gift', type: 'gift' as const, enabled: true, name: 'gift', description: '', eligibleBrand: 'Synthetic',
      eligibleTerms: ['MAIN'], giftTerms: ['GIFT'], minQuantity: 1 };
    const addonRule = (id: string, price: number) => ({ id: `addon-${id}`, type: 'addon' as const, enabled: true, name: id, description: '',
      eligibleBrand: 'Synthetic', eligibleTerms: ['MAIN'], minQuantity: 1, addonPrice: price, addonBrand: 'Synthetic', addonTerms: [id.toUpperCase()],
      fixedPriceQualifierRuleId: 'fixed' });
    const fixed = { id: 'fixed', type: 'fixed-price' as const, enabled: true, name: 'fixed', description: '', terms: ['MAIN'], priceByTerm: [{ term: 'MAIN', price: 9 }] };
    const lines = [main, gift, a, b];
    const cart = lines.map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: line.unitPriceCents }));
    const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, [giftRule, addonRule('a', 1), addonRule('b', 2), fixed]);
    // Companion route: 900 + 100 + 200 + gift ordinary. Gift route: 1000 + 0 + two ordinary addons.
    expect(solvePromotionPlanWithAssignments(cart, candidates).totalCents).toBe(Math.min(1200 + giftPrice, 2000));
  }
});

it.each([false, true])('preserves old DB allocation JSON with missing price and multiple sources=%s', async (sameSku) => {
  const { calculateUnifiedPromotionPricing } = await import('@/lib/unified-promotion-pricing');
  const first = sameSku ? 'A' : 'a'; const second = sameSku ? 'A' : 'B';
  const lines = [
    { id: 's0', sourceLineId: 's0', productId: first, variantId: null, quantity: 1, unitPriceCents: 100, basePriceCents: 100, minimumUnitCents: null },
    { id: 's1', sourceLineId: 's1', productId: second, variantId: null, quantity: 1, unitPriceCents: 300, basePriceCents: 300, minimumUnitCents: null },
    { id: 's2', sourceLineId: 's2', productId: 'Z', variantId: null, quantity: 1, unitPriceCents: null, basePriceCents: null, catalogReferenceCents: 100, minimumUnitCents: null },
  ];
  type Campaign = import('@/data/promotion-calculation').BoundPromotion;
  const base: Campaign = { id: 'one', name: 'one', version: 1, status: 'active', startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: true, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'fixed-price', unitPriceCents: 200 } },
    bindings: [...new Set([first, second])].map((productId) => ({ productId, variantId: null, groupKey: 'main' })) };
  const cover: Campaign = { ...base, id: 'two', name: 'two', definition: { ...base.definition, repeat: false, priceBasis: 'catalog',
    benefit: { kind: 'percentage', basisPoints: 10000 } }, bindings: [{ productId: 'Z', variantId: null, groupKey: 'main' }] };
  const ordinary = { unitCents: 100, quantity: 1, source: 'ordinary', sourceLineId: 's0' };
  const discounted = { unitCents: 200, quantity: 1, source: 'promotion', sourceLineId: 's1' };
  const claims = sameSku
    ? [{ productId: 'A', variantId: null, quantity: 2, totalAfterCents: 300, priceBands: [ordinary, discounted] }]
    : [{ productId: 'a', variantId: null, quantity: 1, totalAfterCents: 100, priceBands: [ordinary] },
      { productId: 'B', variantId: null, quantity: 1, totalAfterCents: 200, priceBands: [discounted] }];
  const z = [{ productId: 'Z', variantId: null, quantity: 1, totalAfterCents: 100,
    priceBands: [{ unitCents: 100, quantity: 1, source: 'promotion', sourceLineId: 's2' }] }];
  const result = calculateUnifiedPromotionPricing(lines, [base, cover], new Date('2030-01-05'));
  expect(result.totalCents).toBe(400);
  expect(result.promotionIds).toEqual(['one', 'two']);
  expect(result.allocationIds).toEqual([JSON.stringify(claims), JSON.stringify(z)]);
});

it('rejects incomparable optional sets {a,b} and {c}, while accepting their feasible union', async () => {
  const { solvePromotionPlanWithAssignments } = await import('@/lib/promotion-plan-solver');
  const cart: PromotionPlanLine[] = ['a', 'b', 'c'].map((productId) => ({ productId, variantId: null, quantity: 1, totalCents: null }));
  const claim = (productId: string) => ({ productId, variantId: null, quantity: 1, totalAfterCents: 100 });
  const ab: QualifiedPlanCandidate = { promotionId: 'ab', conflictGroupId: 'shared', qualified: true, lines: [claim('a'), claim('b')] };
  const c: QualifiedPlanCandidate = { promotionId: 'c', conflictGroupId: 'shared', qualified: true, lines: [claim('c')] };
  const optional = new Set(cart.map((line) => JSON.stringify([line.productId, line.variantId])));
  expect(() => solvePromotionPlanWithAssignments(cart, [ab, c], 250000, optional)).toThrow('PROMOTION_COVERAGE_CONFLICT');
  const union = solvePromotionPlanWithAssignments(cart, [ab, { ...c, conflictGroupId: 'other' }], 250000, optional);
  expect(union.totalCents).toBe(300);
  expect([...union.omitted]).toEqual([]);
});

it('preserves all ordinary gift qualifiers in the old allocation when a spec earns the gift', async () => {
  const { buildUnifiedLegacyPromotionCandidates } = await import('@/lib/cart-promotions/service');
  const items = [
    { id: '0', productId: 'A', variantId: null, quantity: 1, unitPriceCents: 101,
      product: { id: 'A', brand: 'Synthetic', catalogNumber: 'M-a', name: 'A', spec: 'other', price: 1.01, serverVerified: true } },
    { id: '1', productId: 'B', variantId: null, quantity: 1, unitPriceCents: 102,
      product: { id: 'B', brand: 'Synthetic', catalogNumber: 'M-b', name: 'B', spec: '1mL', price: 1.02, serverVerified: true } },
    { id: '2', productId: 'Z', variantId: null, quantity: 1, unitPriceCents: 103,
      product: { id: 'Z', brand: 'Synthetic', catalogNumber: 'G', name: 'Z', price: 1.03, serverVerified: true } },
  ];
  const gift = { id: 'Gift', type: 'gift' as const, enabled: true, name: 'gift', description: '', eligibleBrand: 'Synthetic',
    eligibleTerms: ['M'], giftTerms: ['G'], minQuantity: 1, specGifts: [{ spec: '1mL', minQuantity: 1, giftQuantity: 1 }] };
  const cart = items.map((item) => ({ productId: item.productId, variantId: null, quantity: 1, totalCents: item.unitPriceCents }));
  const claims = [
    { productId: 'A', variantId: null, quantity: 1, totalAfterCents: 101, role: 'qualifier', priceBands: [{ unitCents: 101, quantity: 1, source: 'ordinary', sourceLineId: '0' }] },
    { productId: 'B', variantId: null, quantity: 1, totalAfterCents: 102, role: 'qualifier', priceBands: [{ unitCents: 102, quantity: 1, source: 'ordinary', sourceLineId: '1' }] },
    { productId: 'Z', variantId: null, quantity: 1, totalAfterCents: 0, role: 'benefit', priceBands: [{ unitCents: 0, quantity: 1, source: 'promotion', sourceLineId: '2' }] },
  ];
  const { candidates } = buildUnifiedLegacyPromotionCandidates(items, new Date('2030-01-05'), [gift]);
  const plan = solvePromotionPlanWithAssignments(cart, candidates);
  expect(plan.totalCents).toBe(203);
  expect(plan.promotionIds).toEqual(['legacy-cart:Gift']);
  expect(plan.allocationIds).toEqual([JSON.stringify(claims)]);
});
