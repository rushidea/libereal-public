import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/ephemeral-store', () => ({ getEphemeralStore: () => ({ increment: async () => 1 }) }));
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'user-perf' } }) }));
vi.mock('@/lib/session', () => ({
  requireActiveSession: async () => ({ id: 'user-perf', role: 'user', email: 'perf@example.test', isFrozen: false }),
}));

import { POST as cartPreviewPost } from '@/app/api/promotions/cart/route';
import { POST as pricingPreviewPost } from '@/app/api/orders/pricing-preview/route';
import { assertBrandDiscountPricesCurrent, type VerifiedItem } from '@/lib/pricing';
import { createUnifiedPricingSnapshot, resolveUnifiedPricingIdentities } from '@/lib/unified-pricing-snapshot';

type AnyRecord = Record<string, unknown>;

function hasNestedVariantsSomeOr(where: unknown): boolean {
  if (!where || typeof where !== 'object') return false;
  const record = where as AnyRecord;
  if (Array.isArray(record.OR)) {
    for (const branch of record.OR) {
      if (branch && typeof branch === 'object' && 'variants' in branch) {
        const variants = (branch as AnyRecord).variants as AnyRecord | undefined;
        if (variants && 'some' in variants) return true;
      }
      if (hasNestedVariantsSomeOr(branch)) return true;
    }
  }
  return false;
}

function build30SkuFixture() {
  const products: AnyRecord[] = [];
  const variants: AnyRecord[] = [];
  const brands = [
    { id: 'brand-std', name: 'PerfStd', isActive: true, defaultDiscountRate: null, supplierQuoteRequiredAbove: null },
    { id: 'brand-prot', name: 'PerfProt', isActive: true, defaultDiscountRate: 0.85, supplierQuoteRequiredAbove: 50000 },
  ];
  const lines: Array<{ productId: string; variantId: string | null; catalogNumber: string; brand: string; quantity: number; price: number }> = [];

  for (let i = 0; i < 30; i += 1) {
    const isProtected = i >= 24;
    const hasVariant = i % 3 === 0;
    const brand = isProtected ? brands[1] : brands[0];
    const id = `prod-${i}`;
    const catalogNumber = `CAT-${i}`;
    products.push({
      id,
      catalogNumber,
      name: `Perf Product ${i}`,
      brand: brand.name,
      brandRecordId: brand.id,
      subBrand: null,
      category: 'reagents',
      subcategory: 'buffers',
      spec: '100ml',
      deletedAt: null,
      pricingMode: 'fixed',
      inStock: true,
      stockQuantity: 100,
      leadTime: '现货',
      hazardous: false,
      price: isProtected ? 100 : 120 + i,
      originalPrice: isProtected ? 200 : 150 + i,
      promotionalPrice: null,
      minimumSalePrice: null,
      storageTemp: '4°C',
      shippingWeightKg: 0.5,
      variants: [],
    });

    if (hasVariant) {
      const variantId = `var-${i}`;
      variants.push({
        id: variantId,
        productId: id,
        catalogNumber: `VCAT-${i}`,
        spec: '500ml',
        price: isProtected ? 180 : 200 + i,
        originalPrice: isProtected ? 300 : 250 + i,
        promotionalPrice: null,
        minimumSalePrice: null,
        packageType: null,
        shippingWeightKg: 1.0,
        inventoryAccounts: [{ availableQuantity: 50 }],
      });
      lines.push({
        productId: id,
        variantId,
        catalogNumber: `VCAT-${i}`,
        brand: brand.name,
        quantity: 2,
        price: isProtected ? 180 : 200 + i,
      });
    } else {
      lines.push({
        productId: id,
        variantId: null,
        catalogNumber,
        brand: brand.name,
        quantity: 1,
        price: isProtected ? 100 : 120 + i,
      });
    }
  }

  const rule = JSON.stringify({
    schemaVersion: 1,
    template: 'direct-price',
    groups: [{ key: 'benefit', role: 'benefit', unit: 'each', quantity: 1 }],
    benefit: { kind: 'percentage', basisPoints: 9000 },
    repeat: true,
    partialBenefit: false,
    maxApplications: null,
  });
  const promotion = {
    id: 'perf-promo-1',
    name: 'Perf 10% off',
    type: 'discount_rate',
    value: 0.9,
    status: 'active',
    startsAt: new Date('2026-01-01T00:00:00Z'),
    endsAt: new Date('2028-01-01T00:00:00Z'),
    priority: 1,
    exclusive: true,
    ruleVersion: 1,
    ruleDefinition: rule,
    products: [
      { id: 'bind-1', productId: 'prod-1', variantId: null, groupKey: 'benefit' },
      { id: 'bind-2', productId: 'prod-2', variantId: null, groupKey: 'benefit' },
    ],
  };

  const user = {
    id: 'user-perf',
    tier: 'standard',
    discountRate: null,
    brandDiscounts: JSON.stringify({ PerfProt: 0.85 }),
    isFrozen: false,
  };

  const counts = {
    productFindMany: 0,
    productFindUnique: 0,
    variantFindMany: 0,
    variantFindUnique: 0,
    brandFindMany: 0,
    brandFindUnique: 0,
    userFindUnique: 0,
    promotionFindMany: 0,
    rawQuery: 0,
    sawNestedOrVariantsSome: false,
  };

  const db = {
    product: {
      findMany: vi.fn(async (args?: { where?: AnyRecord }) => {
        counts.productFindMany += 1;
        if (hasNestedVariantsSomeOr(args?.where)) counts.sawNestedOrVariantsSome = true;
        const idIn = (args?.where?.id as AnyRecord | undefined)?.in as string[] | undefined;
        const catIn = (args?.where?.catalogNumber as AnyRecord | undefined)?.in as string[] | undefined;
        return products.filter((p) =>
          (idIn ? idIn.includes(p.id as string) : true)
          && (catIn ? catIn.includes(p.catalogNumber as string) : true),
        );
      }),
      findUnique: vi.fn(async (args: { where: { id: string } }) => {
        counts.productFindUnique += 1;
        return products.find((p) => p.id === args.where.id) ?? null;
      }),
    },
    productVariant: {
      findMany: vi.fn(async (args?: { where?: AnyRecord }) => {
        counts.variantFindMany += 1;
        const idIn = (args?.where?.id as AnyRecord | undefined)?.in as string[] | undefined;
        const catIn = (args?.where?.catalogNumber as AnyRecord | undefined)?.in as string[] | undefined;
        return variants.filter((v) =>
          (idIn ? idIn.includes(v.id as string) : true)
          && (catIn ? catIn.includes(v.catalogNumber as string) : true),
        );
      }),
      findUnique: vi.fn(async (args: { where: { id: string } }) => {
        counts.variantFindUnique += 1;
        return variants.find((v) => v.id === args.where.id) ?? null;
      }),
    },
    brand: {
      findMany: vi.fn(async () => {
        counts.brandFindMany += 1;
        return brands;
      }),
      findUnique: vi.fn(async (args: { where: { id?: string; name?: string } }) => {
        counts.brandFindUnique += 1;
        return brands.find((b) => (args.where.id ? b.id === args.where.id : b.name === args.where.name)) ?? null;
      }),
    },
    user: {
      findUnique: vi.fn(async () => {
        counts.userFindUnique += 1;
        return user;
      }),
    },
    promotion: {
      findMany: vi.fn(async () => {
        counts.promotionFindMany += 1;
        return [promotion];
      }),
    },
    $queryRaw: vi.fn(async () => {
      counts.rawQuery += 1;
      return [{ id: promotion.id }];
    }),
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { lines, db, counts, products, variants, brands };
}

describe('cart & checkout pricing query performance (30 SKUs)', () => {
  it('POST /api/promotions/cart executes O(1) indexed queries without OR+variants.some or duplicate reads', async () => {
    const { lines, db, counts } = build30SkuFixture();
    const request = new NextRequest('https://example.test/api/promotions/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: lines }),
    });

    const response = await cartPreviewPost.forTest(request, {
      client: db as never,
      userId: async () => 'user-perf',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Server-Timing')).toMatch(/resolve;dur=.*solve;dur=.*total;dur=/);
    const body = await response.json();
    expect(body.unified).toBe(true);
    expect(body.lineTotals).toHaveLength(30);

    // No giant OR + variants.some subquery scan.
    expect(counts.sawNestedOrVariantsSome).toBe(false);
    // Single pass: 1 product.findMany, 1 variant.findMany, 1 brand.findMany, 1 user.findUnique, 1 promotion.findMany.
    expect(counts.productFindMany).toBe(1);
    expect(counts.variantFindMany).toBe(1);
    expect(counts.brandFindMany).toBe(1);
    expect(counts.brandFindUnique).toBe(0);
    expect(counts.userFindUnique).toBe(1);
    expect(counts.productFindUnique).toBe(0);
    expect(counts.variantFindUnique).toBe(0);
    expect(counts.promotionFindMany).toBe(1);
  });

  it('POST /api/orders/pricing-preview executes O(1) indexed queries without N+1 loops', async () => {
    const { lines, db, counts } = build30SkuFixture();
    const request = new NextRequest('https://example.test/api/orders/pricing-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: lines, paymentMethod: 'bank_transfer' }),
    });

    const response = await pricingPreviewPost.forTest(request, {
      client: db as never,
      createSnapshot: createUnifiedPricingSnapshot,
      resolveIdentities: resolveUnifiedPricingIdentities,
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.items).toHaveLength(30);

    expect(counts.sawNestedOrVariantsSome).toBe(false);
    // resolveUnifiedPricingSources (1 product + 1 variant) + assertBrandDiscountPricesCurrent (1 product + 1 variant + 1 brand)
    // + createUnifiedPricingSnapshot preloaded (0 extra product/variant reads!).
    expect(counts.productFindMany).toBeLessThanOrEqual(3);
    expect(counts.variantFindMany).toBeLessThanOrEqual(3);
    expect(counts.brandFindMany).toBeLessThanOrEqual(2);
    expect(counts.productFindUnique).toBe(0);
    expect(counts.variantFindUnique).toBe(0);
    expect(counts.brandFindUnique).toBe(0);
    expect(counts.userFindUnique).toBe(1);
  });

  it('assertBrandDiscountPricesCurrent batches product/variant/brand reads for 30 items', async () => {
    const { lines, db, counts } = build30SkuFixture();
    const verifiedItems: VerifiedItem[] = lines.map((line) => ({
      productId: line.productId,
      variantId: line.variantId,
      catalogNumber: line.catalogNumber,
      brand: line.brand,
      name: `Perf Product ${line.productId}`,
      unitPrice: line.price,
      quantity: line.quantity,
      lineTotal: line.price * line.quantity,
      priceMismatch: false,
      source: 'db',
      pricingSnapshot: JSON.stringify({ unifiedPricingEvidenceHash: 'abc123' }),
    }));

    await assertBrandDiscountPricesCurrent(db as never, verifiedItems, { userId: 'user-perf' });
    expect(counts.productFindMany).toBe(1);
    expect(counts.variantFindMany).toBe(1);
    expect(counts.brandFindMany).toBe(1);
    expect(counts.productFindUnique).toBe(0);
    expect(counts.variantFindUnique).toBe(0);
    expect(counts.brandFindUnique).toBe(0);
  });
});
