import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/session', () => ({
  requireActiveSession: async () => ({ id: 'user-mixed', role: 'user', email: 'mixed@example.test', isFrozen: false }),
}));

import { POST as pricingPreviewPost } from '@/app/api/orders/pricing-preview/route';
import { createUnifiedPricingSnapshot, resolveUnifiedPricingIdentities } from '@/lib/unified-pricing-snapshot';

describe('POST /api/orders/pricing-preview with classifyMixedCart: true', () => {
  function createMixedDb(options: { allInquiry?: boolean } = {}) {
    const products = [
      {
        id: 'p-spot',
        catalogNumber: 'SPOT-1',
        name: 'Spot Product',
        brand: 'StdBrand',
        brandRecordId: 'b-std',
        subBrand: null,
        category: 'reagents',
        subcategory: 'buffers',
        spec: '100ml',
        deletedAt: null,
        pricingMode: options.allInquiry ? 'inquiry' : 'fixed',
        inStock: true,
        stockQuantity: 20,
        leadTime: '现货',
        hazardous: false,
        price: 100,
        originalPrice: 120,
        promotionalPrice: null,
        minimumSalePrice: null,
        storageTemp: '4°C',
        shippingWeightKg: 0.5,
        variants: [],
      },
      {
        id: 'p-inq',
        catalogNumber: 'INQ-1',
        name: 'Inquiry Product',
        brand: 'StdBrand',
        brandRecordId: 'b-std',
        subBrand: null,
        category: 'antibodies',
        subcategory: 'primary',
        spec: '100ul',
        deletedAt: null,
        pricingMode: 'inquiry',
        inStock: true,
        stockQuantity: 5,
        leadTime: '2周',
        hazardous: false,
        price: 0,
        originalPrice: null,
        promotionalPrice: null,
        minimumSalePrice: null,
        storageTemp: '-20°C',
        shippingWeightKg: 0.2,
        variants: [],
      },
      {
        id: 'p-prot',
        catalogNumber: 'PROT-1',
        name: 'Protected Brand No Cat Price',
        brand: 'ProtBrand',
        brandRecordId: 'b-prot',
        subBrand: null,
        category: 'kits',
        subcategory: 'elisa',
        spec: '96T',
        deletedAt: null,
        pricingMode: 'fixed',
        inStock: true,
        stockQuantity: 3,
        leadTime: '1周',
        hazardous: false,
        price: 500,
        originalPrice: null, // missing originalPrice triggers inquiry for brand policy
        promotionalPrice: null,
        minimumSalePrice: null,
        storageTemp: '4°C',
        shippingWeightKg: 1.0,
        variants: [],
      },
    ];
    const brands = [
      { id: 'b-std', name: 'StdBrand', isActive: true, defaultDiscountRate: null, supplierQuoteRequiredAbove: null },
      { id: 'b-prot', name: 'ProtBrand', isActive: true, defaultDiscountRate: 0.8, supplierQuoteRequiredAbove: null },
    ];
    const promoA = {
      id: 'promo-a',
      name: '活动A 8折',
      type: 'discount_rate',
      value: 0.8,
      status: 'active',
      startsAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2028-01-01T00:00:00Z'),
      priority: 1,
      exclusive: true,
      ruleVersion: 1,
      ruleDefinition: JSON.stringify({
        schemaVersion: 1,
        template: 'direct-price',
        groups: [{ key: 'benefit', role: 'benefit', unit: 'each', quantity: 1 }],
        benefit: { kind: 'percentage', basisPoints: 8000 },
        repeat: true,
        partialBenefit: false,
        maxApplications: null,
      }),
      products: [{ id: 'bind-a', productId: 'p-spot', variantId: null, groupKey: 'benefit' }],
    };
    const promoB = {
      id: 'promo-b',
      name: '活动B 9折',
      type: 'discount_rate',
      value: 0.9,
      status: 'active',
      startsAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2028-01-01T00:00:00Z'),
      priority: 0,
      exclusive: true,
      ruleVersion: 1,
      ruleDefinition: JSON.stringify({
        schemaVersion: 1,
        template: 'direct-price',
        groups: [{ key: 'benefit', role: 'benefit', unit: 'each', quantity: 1 }],
        benefit: { kind: 'percentage', basisPoints: 9000 },
        repeat: true,
        partialBenefit: false,
        maxApplications: null,
      }),
      products: [{ id: 'bind-b', productId: 'p-spot', variantId: null, groupKey: 'benefit' }],
    };

    const db = {
      product: {
        findMany: vi.fn(async (args?: { where?: { id?: { in?: string[] }; catalogNumber?: { in?: string[] } } }) => {
          const ids = args?.where?.id?.in;
          const cats = args?.where?.catalogNumber?.in;
          return products.filter((p) => (ids ? ids.includes(p.id) : true) && (cats ? cats.includes(p.catalogNumber) : true));
        }),
      },
      productVariant: { findMany: vi.fn(async () => []) },
      brand: { findMany: vi.fn(async () => brands) },
      user: {
        findUnique: vi.fn(async () => ({
          id: 'user-mixed',
          tier: 'standard',
          discountRate: null,
          brandDiscounts: null,
          isFrozen: false,
        })),
      },
      promotion: { findMany: vi.fn(async () => [promoA, promoB]) },
      $queryRaw: vi.fn(async () => [{ id: promoA.id }, { id: promoB.id }]),
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
    };
    return db;
  }

  it('splits spot vs inquiry + protected-brand items in one transaction and returns alternativePlans', async () => {
    const db = createMixedDb();
    const req = new NextRequest('https://example.test/api/orders/pricing-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classifyMixedCart: true,
        paymentMethod: 'bank_transfer',
        items: [
          { productId: 'p-inq', catalogNumber: 'INQ-1', brand: 'StdBrand', quantity: 1 },
          { productId: 'p-spot', catalogNumber: 'SPOT-1', brand: 'StdBrand', quantity: 2 },
          { productId: 'p-prot', catalogNumber: 'PROT-1', brand: 'ProtBrand', quantity: 1 },
        ],
      }),
    });

    const res = await pricingPreviewPost.forTest(req, {
      client: db as never,
      createSnapshot: createUnifiedPricingSnapshot,
      resolveIdentities: resolveUnifiedPricingIdentities,
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.spotIndices).toEqual([1]);
    expect(data.inquiryIndices).toEqual([0, 2]);
    expect(data.items).toHaveLength(1);
    expect(data.items[0].productId).toBe('p-spot');
    expect(data.subtotal).toBe(160); // 2 * 100 * 0.8
    expect(Array.isArray(data.alternativePlans)).toBe(true);
    expect(data.alternativePlans.length).toBeGreaterThanOrEqual(1);
    expect(data.alternativePlans[0].totalCents).toBe(18000); // 2 * 100 * 0.9
  });

  it('returns clean 200 with empty spotIndices when all items are inquiry-only', async () => {
    const db = createMixedDb({ allInquiry: true });
    const req = new NextRequest('https://example.test/api/orders/pricing-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classifyMixedCart: true,
        paymentMethod: 'bank_transfer',
        items: [
          { productId: 'p-spot', catalogNumber: 'SPOT-1', brand: 'StdBrand', quantity: 1 },
          { productId: 'p-inq', catalogNumber: 'INQ-1', brand: 'StdBrand', quantity: 1 },
        ],
      }),
    });

    const res = await pricingPreviewPost.forTest(req, {
      client: db as never,
      createSnapshot: createUnifiedPricingSnapshot,
      resolveIdentities: resolveUnifiedPricingIdentities,
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.spotIndices).toEqual([]);
    expect(data.inquiryIndices).toEqual([0, 1]);
    expect(data.items).toEqual([]);
    expect(data.total).toBe(0);
    expect(data.alternativePlans).toEqual([]);
  });

  it('names the offending SKU and remaining stock in HTTP 409 when aggregate quantity exceeds stockQuantity', async () => {
    const db = createMixedDb();
    db.product.findMany = vi.fn(async () => [{
      id: 'p-bl547b',
      catalogNumber: 'BL547B',
      name: '2xTaq Master Mix',
      brand: 'StdBrand',
      brandRecordId: 'brand-std',
      subBrand: null,
      category: '分子生物学',
      subcategory: 'PCR',
      spec: '1ml×5支',
      deletedAt: null,
      pricingMode: 'fixed',
      inStock: true,
      stockQuantity: 4,
      leadTime: '现货',
      hazardous: false,
      price: 23.4,
      originalPrice: 45,
      promotionalPrice: null,
      minimumSalePrice: null,
      variants: [],
      promotionLinks: [],
    }]) as never;
    db.promotion.findMany = vi.fn(async () => []) as never;
    db.$queryRaw = vi.fn(async () => []) as never;

    const req = new NextRequest('https://example.test/api/orders/pricing-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classifyMixedCart: true,
        paymentMethod: 'bank_transfer',
        items: [
          { productId: 'p-bl547b', catalogNumber: 'BL547B', brand: 'StdBrand', quantity: 10 },
        ],
      }),
    });

    const res = await pricingPreviewPost.forTest(req, {
      client: db as never,
      createSnapshot: createUnifiedPricingSnapshot,
      resolveIdentities: resolveUnifiedPricingIdentities,
    });

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      catalogNumber: 'BL547B',
      stockQuantity: 4,
      requestedQuantity: 10,
    });
    expect(data.error).toContain('BL547B');
    expect(data.error).toContain('当前库存 4');
    expect(data.error).toContain('已选 10');
  });
});
