import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Change, Prices } from '@/lib/pricing-adjustment-contract';
import { adjustmentWarnings, countActivePromotions, loadActivePromotions } from '@/lib/pricing-adjustment-risks';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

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

function sqliteDate(value: Date) {
  return value.toISOString().slice(0, 19).replace('T', ' ');
}

describe('pricing adjustment risks', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => { clearAllTables(getTestDb()); });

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

  it('reads Prisma numeric and SQLite/ISO text windows and matches parent and variant bindings exactly', async () => {
    const now = Date.now();
    await prisma.product.create({
      data: {
        id: 'risk-parent-product', catalogNumber: 'RISK-PARENT', name: 'Parent risk product', brand: 'Synthetic', price: 100,
        variants: { create: { id: 'risk-parent-variant', catalogNumber: 'RISK-PARENT-V', spec: '1 unit', price: 100 } },
      },
    });
    await prisma.product.create({
      data: {
        id: 'risk-variant-product', catalogNumber: 'RISK-VARIANT', name: 'Variant risk product', brand: 'Synthetic', price: 100,
        variants: { create: { id: 'risk-variant', catalogNumber: 'RISK-VARIANT-V', spec: '1 unit', price: 100 } },
      },
    });

    const createPromotion = (input: {
      id: string; productId?: string; variantId?: string | null; ruleDefinition?: string | null;
      startsAt?: Date; endsAt?: Date;
    }) => prisma.promotion.create({
      data: {
        id: input.id, name: input.id, type: 'fixed_price', value: 80, status: 'active',
        startsAt: input.startsAt ?? new Date(now - 60 * 60 * 1000),
        endsAt: input.endsAt ?? new Date(now + 60 * 60 * 1000),
        ruleDefinition: input.ruleDefinition,
        ...(input.productId ? { products: { create: { id: `${input.id}-link`, productId: input.productId, variantId: input.variantId ?? null } } } : {}),
      },
    });

    await createPromotion({ id: 'risk-parent-active', productId: 'risk-parent-product' });
    await createPromotion({ id: 'risk-variant-active', productId: 'risk-variant-product', variantId: 'risk-variant' });
    await createPromotion({
      id: 'risk-scope-active',
      ruleDefinition: JSON.stringify({ scope: { brands: ['Scope brand'], categories: ['Scope category'] } }),
    });
    await createPromotion({
      id: 'risk-expired', productId: 'risk-parent-product',
      startsAt: new Date(now - 2 * 60 * 60 * 1000), endsAt: new Date(now - 60 * 60 * 1000),
    });
    await createPromotion({
      id: 'risk-upcoming', productId: 'risk-parent-product',
      startsAt: new Date(now + 60 * 60 * 1000), endsAt: new Date(now + 2 * 60 * 60 * 1000),
    });

    // Mix both text formats with integer and fractional epoch milliseconds.
    getTestDb().prepare("UPDATE Promotion SET startsAt=?, endsAt=? WHERE id='risk-variant-active'")
      .run(now - 3600000, now + 3600000.5);
    expect(getTestDb().prepare("SELECT typeof(startsAt) AS start, typeof(endsAt) AS end FROM Promotion WHERE id='risk-variant-active'").get())
      .toEqual({ start: 'integer', end: 'real' });
    await prisma.$executeRaw`UPDATE Promotion SET startsAt = ${sqliteDate(new Date(now - 60 * 60 * 1000))}, endsAt = ${sqliteDate(new Date(now + 60 * 60 * 1000))} WHERE id = ${'risk-parent-active'}`;
    await prisma.$executeRaw`UPDATE Promotion SET startsAt = ${new Date(now - 60 * 60 * 1000).toISOString()}, endsAt = ${new Date(now + 60 * 60 * 1000).toISOString()} WHERE id = ${'risk-scope-active'}`;

    await expect(countActivePromotions(prisma)).resolves.toBe(3);
    const matches = await loadActivePromotions(prisma);
    expect(matches(change({ productId: 'risk-parent-product', variantId: null }))).toBe(true);
    expect(matches(change({ productId: 'risk-parent-product', variantId: 'risk-parent-variant' }))).toBe(false);
    expect(matches(change({ productId: 'risk-variant-product', variantId: 'risk-variant' }))).toBe(true);
    expect(matches(change({ productId: 'risk-variant-product', variantId: null }))).toBe(false);
    expect(matches(change({ productId: 'unbound', brand: 'Scope brand', category: 'Scope category' }))).toBe(true);
    expect(matches(change({ productId: 'unbound', brand: 'Scope brand', category: 'Other category' }))).toBe(false);
  });
});
