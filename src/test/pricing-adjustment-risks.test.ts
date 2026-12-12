import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import type { Change, Prices } from '@/lib/pricing-adjustment-contract';
import { adjustmentWarnings, countActivePromotions, loadActivePromotions } from '@/lib/pricing-adjustment-risks';

function prices(overrides: Partial<Prices> = {}): Prices {
  return { price: 100, originalPrice: 120, costPrice: 40, minimumSalePrice: 80, ...overrides };
}

function change(overrides: Partial<Change> = {}): Change {
  return {
    productId: 'product-1', variantId: null, catalogNumber: 'CAT-1', productName: 'Synthetic product',
    brand: 'Synthetic brand', spec: '1 unit', category: 'Synthetic category', subcategory: null,
    pricingMode: 'fixed', manuallyResolved: false, changedFields: ['price'],
    beforePrices: prices(), afterPrices: prices({ price: 100 }), warnings: [], ...overrides,
  };
}

function txWithRows(rows: unknown[]) {
  const query = vi.fn().mockResolvedValue(rows);
  return { tx: { $queryRaw: query } as unknown as Prisma.TransactionClient, query };
}

describe('pricing adjustment risks', () => {
  it('reports resulting price invariants and a swing in any changed field', () => {
    const result = adjustmentWarnings(change({
      changedFields: ['price', 'costPrice'],
      beforePrices: prices({ costPrice: 100 }),
      afterPrices: prices({ price: 60, originalPrice: 50, minimumSalePrice: 80, costPrice: 50 }),
    }), () => false);
    expect(result).toEqual(['PRICE_EXCEEDS_ORIGINAL', 'BELOW_MINIMUM_SALE_PRICE', 'LARGE_PRICE_SWING']);
  });

  it('warns for zero prices and does not flag a promotion for a cost-only change', () => {
    const result = adjustmentWarnings(change({
      changedFields: ['costPrice'], afterPrices: prices({ costPrice: 0 }),
    }), () => true);
    expect(result).toEqual(['LARGE_PRICE_SWING', 'ZERO_OR_NEGATIVE_PRICE']);
  });

  it('only flags a swing strictly over 30 percent', () => {
    const risk = (price: number) => adjustmentWarnings(change({
      beforePrices: prices({ price: 10 }), afterPrices: prices({ price }),
    }), () => false);
    expect(risk(13)).not.toContain('LARGE_PRICE_SWING');
    expect(risk(13.01)).toContain('LARGE_PRICE_SWING');
  });

  it('indexes exact variants and checks the intersection of brand and category', async () => {
    const { tx, query } = txWithRows([{
      ruleDefinition: JSON.stringify({ scope: { brands: [' other '], categories: ['Category'] } }),
      productId: 'product-1', variantId: 'variant-1',
    }]);
    const matches = await loadActivePromotions(tx);
    expect(matches(change({ variantId: 'variant-1' }))).toBe(true);
    expect(matches(change({ variantId: 'variant-2' }))).toBe(false);
    expect(matches(change({ brand: 'Other' }))).toBe(false);
    expect(matches(change({ brand: 'Other', category: 'category' }))).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('warns on explicit global rules but ignores an unbound malformed definition', async () => {
    for (const [raw, expected] of [['bad', false], ['{"scope":{"type":"global"}}', true]] as const) {
      const { tx } = txWithRows([{ ruleDefinition: raw, products: [] }]);
      const matches = await loadActivePromotions(tx);
      expect(adjustmentWarnings(change(), matches).includes('ACTIVE_PROMOTION_CONFLICT')).toBe(expected);
    }
  });

  it('counts currently active promotions through the transaction client', async () => {
    const { tx } = txWithRows([{ total: BigInt(3) }]);
    await expect(countActivePromotions(tx)).resolves.toBe(3);
  });
});
