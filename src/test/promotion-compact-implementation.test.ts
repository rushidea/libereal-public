import { describe, expect, it } from 'vitest';
import { buildUnifiedLegacyPromotionCandidates, enumerateLegacyAddonCandidates,
  enumerateLegacyBuyNCandidates, enumerateLegacyGiftCandidates, type UnifiedLegacySourceLine } from '@/lib/cart-promotions/service';
import type { AddonRuleConfig, BundleRuleConfig, BuyNGetMRuleConfig, GiftRuleConfig } from '@/lib/cart-promotions/types';
import { solvePromotionPlanWithAssignments, type QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';
const solvePlan = (...args: Parameters<typeof solvePromotionPlanWithAssignments>) => {
  const { totalCents, promotionIds, allocationIds } = solvePromotionPlanWithAssignments(...args);
  return { totalCents, promotionIds, allocationIds };
};
import { promotionSkuKey } from '@/data/promotion-foundation';

const now = new Date('2030-01-01T00:00:00Z');
const source = (id: string, catalogNumber: string, quantity = 1, unitPriceCents = 1000): UnifiedLegacySourceLine =>
  ({ id, productId: id, variantId: null, quantity, unitPriceCents, product: {
    id, name: id, brand: 'Synthetic', catalogNumber, price: unitPriceCents / 100, serverVerified: true,
  } });
const cartFor = (lines: UnifiedLegacySourceLine[]) => lines.map((line) => ({
  productId: line.productId, variantId: line.variantId, quantity: line.quantity,
  totalCents: line.unitPriceCents === null ? null : line.quantity * line.unitPriceCents,
}));
const addon: AddonRuleConfig = {
  id: 'offer', name: 'Offer', type: 'addon', enabled: true, description: '', eligibleBrand: 'Synthetic',
  eligibleTerms: ['MAIN'], minQuantity: 1, addonPrice: 1, addonBrand: 'Synthetic', addonTerms: ['OPT'],
};
const gift: GiftRuleConfig = {
  id: 'gift', name: 'Gift', type: 'gift', enabled: true, description: '', eligibleBrand: 'Synthetic',
  eligibleTerms: ['MAIN'], minQuantity: 2, giftTerms: ['OPT'], giftBrand: 'Synthetic',
};
const buy: BuyNGetMRuleConfig = {
  id: 'cycle', name: 'Cycle', type: 'buy-n-get-m', enabled: true, description: '',
  terms: ['OPT'], groupSize: 3, freeCount: 2,
};

describe('exact promotion compression', () => {
  it('preserves totals and whole allocation keys for disjoint raw threshold and buy-N rules', () => {
    for (let seed = 0; seed < 12; seed++) {
      const lines = Array.from({ length: 6 }, (_, i) => source('p' + i, (i % 2 ? 'OPT' : 'MAIN') + i,
        1 + ((i + seed) % 3), 100 + ((i * 7 + seed * 11) % 7) * 100));
      if (seed % 2) lines.reverse();
      for (const rule of [addon, gift, buy]) {
        const exhaustive = rule.type === 'addon' ? enumerateLegacyAddonCandidates(lines, rule, now)
          : rule.type === 'gift' ? enumerateLegacyGiftCandidates(lines, rule, now) : enumerateLegacyBuyNCandidates(lines, rule);
        const compact = buildUnifiedLegacyPromotionCandidates(lines, now, [rule]).candidates;
        expect(solvePlan(cartFor(lines), compact)).toEqual(solvePlan(cartFor(lines), exhaustive));
      }
    }
  });

  it('uses ordinary addon capacity for a broad disjoint purchase without enumerating the cart subsets', () => {
    const lines = [
      ...Array.from({ length: 4 }, (_, i) => source('m' + i, 'MAIN' + i)),
      ...Array.from({ length: 10 }, (_, i) => source('o' + i, 'OPT' + i, 2, 1000 + i * 100)),
    ];
    const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, now, [addon]);
    const result = solvePromotionPlanWithAssignments(cartFor(lines), candidates);
    expect(result.totalCents).toBe(26000);
    expect(result.selected[0].addonSelection?.selections.filter((item) => item.quantity > 0).length).toBeGreaterThanOrEqual(2);
  });

  it('keeps a zero-contribution gift qualifier when the later claims make its allocation lexically first', () => {
    const a = source('a', 'MAINother', 1, 101);
    const b = source('b', 'MAINspec', 1, 102);
    const z = source('z', 'OPTgift', 1, 103);
    a.product.spec = 'other';
    b.product.spec = '1 mL';
    const rule = { ...gift, minQuantity: 1, specGifts: [{ spec: '1mL', minQuantity: 1, giftQuantity: 1 }] };
    const lines = [a, b, z];
    const legacy = solvePromotionPlanWithAssignments(cartFor(lines), enumerateLegacyGiftCandidates(lines, rule, now));
    const compact = solvePromotionPlanWithAssignments(cartFor(lines), buildUnifiedLegacyPromotionCandidates(lines, now, [rule]).candidates);
    expect(compact.totalCents).toBe(203);
    expect(compact.allocationIds).toEqual(legacy.allocationIds);
    expect(compact.assignments[0].lines.map(({ productId, role }) => [productId, role])).toEqual([
      ['a', 'qualifier'], ['b', 'qualifier'], ['z', 'benefit'],
    ]);
  });

  it('uses a bounded shared quota with many equally valuable choices', () => {
    const lines = [source('main', 'MAIN0', 4), ...Array.from({ length: 30 }, (_, i) => source('o' + i, 'OPTION-' + i, 2))];
    const rules = lines.slice(1).map((line, i): AddonRuleConfig => ({ ...addon, id: 'pick-' + String(i).padStart(2, '0'),
      sharedQuotaGroup: 'quota', sharedQuotaBasis: 'cart', sharedQuotaMode: 'item', addonTerms: [], addonExactTerms: [line.product.catalogNumber] }));
    const result = solvePromotionPlanWithAssignments(cartFor(lines), buildUnifiedLegacyPromotionCandidates(lines, now, rules).candidates);
    expect(result.totalCents).toBe(60400);
    expect(result.selected.flatMap((candidate) => candidate.addonSelection?.selections ?? [])
      .reduce((sum, item) => sum + item.quantity, 0)).toBe(4);
  });

  it('allocates a broad percentage bundle at its proven unique best total', () => {
    const rule: BundleRuleConfig = { id: 'paired', name: 'Paired', description: '', enabled: true, type: 'bundle',
      items: [{ terms: ['LEFT'], quantity: 2 }, { terms: ['RIGHT'], quantity: 2 }], discountKind: 'percent', discountValue: 0.8 };
    const lines = Array.from({ length: 20 }, (_, i) => source('r' + i, (i % 2 ? 'LEFT' : 'RIGHT') + i, 25));
    const result = solvePromotionPlanWithAssignments(cartFor(lines), buildUnifiedLegacyPromotionCandidates(lines, now, [rule]).candidates);
    expect(result.totalCents).toBe(400000);
  });

  it.each([false, true])('lets two add-ons share one named companion with independent=%s', (independent) => {
    const lines = [source('m', 'MAINx', 1, 100), source('a', 'OPTx', 1, 100), source('b', 'OPTy', 1, 100)];
    const qualifier = { productId: 'm', variantId: null, quantity: 1, role: 'qualifier' as const };
    const fixed: QualifiedPlanCandidate = { promotionId: 'fixed', qualified: true,
      ...(independent ? { independent: { order: 0 } } : {}),
      lines: [{ productId: 'm', variantId: null, quantity: 1, totalAfterCents: 99 }] };
    const candidate = (id: string, price: number): QualifiedPlanCandidate => ({
      promotionId: id, qualified: true, lines: [qualifier, { productId: id, variantId: null, quantity: 1, totalAfterCents: price }],
      addonSelection: { ruleId: id, selections: [{ sourceLineId: id, productId: id, variantId: null, quantity: 1, perSelection: 1 }] },
      fixedPriceCompanion: { promotionId: 'fixed', qualifiers: [promotionSkuKey(lines[0])] },
    });
    for (const order of [[fixed, candidate('a', 10), candidate('b', 20)], [candidate('b', 20), candidate('a', 10), fixed]]) {
      const result = solvePromotionPlanWithAssignments(cartFor(lines), order);
      expect(result.totalCents).toBe(129);
      expect(result.assignments.flatMap((winner) => winner.lines).filter((line) => line.productId === 'm')).toHaveLength(1);
      expect(result.selected.flatMap((winner) => winner.lines).filter((line) => line.productId === 'm')).toHaveLength(3);
    }
  });

  it.each([null, 0.2, 10])('does not infer an automatic cart quota benefit from a mismatched or unverified source price %j', (price) => {
    const main = source('m', 'MAINx');
    const target = source('a', 'OPTx');
    target.product.price = price;
    target.product.serverVerified = price !== 10;
    const rule = { ...addon, sharedQuotaBasis: 'cart' as const, sharedQuotaGroup: 'q', sharedQuotaMode: 'item' as const };
    expect(buildUnifiedLegacyPromotionCandidates([main, target], now, [rule]).candidates).toEqual([]);
  });
});
