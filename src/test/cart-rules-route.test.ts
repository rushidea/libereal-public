import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/ephemeral-store', () => ({ getEphemeralStore: () => ({ increment: async () => 1 }) }));

import { POST as cartRulesPost } from '@/app/api/promotions/cart-rules/route';

describe('POST /api/promotions/cart-rules', () => {
  it('returns public reference prices, SKU statuses, and relevant campaign bindings without leaking secrets', async () => {
    const products = [
      {
        id: 'p-priced',
        catalogNumber: 'SKU-1',
        name: 'Normal Reagent',
        brand: 'Acme',
        brandRecordId: 'b-acme',
        subBrand: null,
        category: 'reagents',
        subcategory: 'buffers',
        spec: '100ml',
        deletedAt: null,
        pricingMode: 'fixed',
        inStock: true,
        stockQuantity: 20,
        leadTime: '现货',
        hazardous: false,
        price: 100,
        originalPrice: 150,
        promotionalPrice: 90,
        minimumSalePrice: 77,
        costPrice: 33,
      },
      {
        id: 'p-protected',
        catalogNumber: 'SKU-2',
        name: 'Protected Brand Item',
        brand: 'SecretBrand',
        brandRecordId: 'b-secret',
        subBrand: null,
        category: 'antibodies',
        subcategory: 'primary',
        spec: '100ul',
        deletedAt: null,
        pricingMode: 'fixed',
        inStock: true,
        stockQuantity: 5,
        leadTime: '1-2周',
        hazardous: false,
        price: 1200,
        originalPrice: null, // missing catalog reference triggers quote review for brand policy
        promotionalPrice: null,
        minimumSalePrice: 888,
        costPrice: 444,
      },
      {
        id: 'p-hazard',
        catalogNumber: 'SKU-3',
        name: 'Hazardous Item',
        brand: 'Acme',
        brandRecordId: 'b-acme',
        subBrand: null,
        category: 'chemicals',
        subcategory: 'solvents',
        spec: '500ml',
        deletedAt: null,
        pricingMode: 'fixed',
        inStock: true,
        stockQuantity: 1,
        leadTime: '现货',
        hazardous: true,
        price: 50,
        originalPrice: 80,
        promotionalPrice: null,
        minimumSalePrice: 40,
        costPrice: 20,
      },
      {
        id: 'p-deleted',
        catalogNumber: 'SKU-4',
        name: 'Delisted Item',
        brand: 'Acme',
        brandRecordId: 'b-acme',
        subBrand: null,
        category: 'reagents',
        subcategory: 'buffers',
        spec: '50ml',
        deletedAt: new Date('2026-01-02T00:00:00Z'),
        pricingMode: 'fixed',
        inStock: false,
        stockQuantity: 0,
        leadTime: null,
        hazardous: false,
        price: 60,
        originalPrice: 90,
        promotionalPrice: null,
        minimumSalePrice: 30,
        costPrice: 15,
      },
    ];

    const brands = [
      { id: 'b-acme', name: 'Acme', isActive: true, defaultDiscountRate: null, supplierQuoteRequiredAbove: null },
      { id: 'b-secret', name: 'SecretBrand', isActive: true, defaultDiscountRate: 0.72, supplierQuoteRequiredAbove: 5000 },
    ];

    const addonRule = {
      schemaVersion: 1,
      template: 'addon',
      groups: [
        { key: 'main', role: 'qualifier', unit: '盒', quantity: 2 },
        { key: 'addon', role: 'benefit', unit: '件', quantity: 1 },
      ],
      benefit: { kind: 'fixed-price', unitPriceCents: 1000 },
      repeat: true,
      maxApplications: null,
      partialBenefit: true,
    };

    const promo = {
      id: 'promo-addon-1',
      name: '买2盒加10元换购',
      type: 'addon',
      value: 10,
      status: 'active',
      startsAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2028-01-01T00:00:00Z'),
      priority: 1,
      exclusive: true,
      ruleVersion: 2,
      ruleDefinition: JSON.stringify(addonRule),
      // Only main binding is present in this cart; addon group must receive a placeholder witness binding.
      products: [{ productId: 'p-priced', variantId: null, groupKey: 'main' }],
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
      promotion: { findMany: vi.fn(async () => [promo]) },
      $queryRaw: vi.fn(async () => [{ id: promo.id }]),
    };

    const req = new NextRequest('https://example.test/api/promotions/cart-rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          { productId: 'p-priced', catalogNumber: 'SKU-1', brand: 'Acme' },
          { productId: 'p-protected', catalogNumber: 'SKU-2', brand: 'SecretBrand' },
          { productId: 'p-hazard', catalogNumber: 'SKU-3', brand: 'Acme' },
          { productId: 'p-deleted', catalogNumber: 'SKU-4', brand: 'Acme' },
          { productId: 'p-missing', catalogNumber: 'MISSING', brand: 'Acme' },
        ],
      }),
    });

    const res = await cartRulesPost.forTest(req, {
      client: db as never,
      now: () => new Date('2026-06-01T00:00:00Z'),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Server-Timing')).toMatch(/resolve;dur=.*total;dur=/);

    const rawText = await res.text();
    // Strict security redline: no internal pricing/discount fields may ever be serialized.
    for (const forbidden of [
      'minimumSalePrice',
      'costPrice',
      'discountRate',
      'brandDiscounts',
      'defaultDiscountRate',
      'supplierQuoteRequiredAbove',
    ]) {
      expect(rawText).not.toContain(forbidden);
    }

    const body = JSON.parse(rawText);
    expect(body.skus).toHaveLength(5);
    expect(body.skus[0]).toMatchObject({
      inputIndex: 0,
      productId: 'p-priced',
      pricingStatus: 'priced',
      publicUnitPriceCents: 9000,
    });
    expect(body.skus[1]).toMatchObject({
      inputIndex: 1,
      productId: 'p-protected',
      pricingStatus: 'inquiry',
      publicUnitPriceCents: null,
    });
    expect(body.skus[2]).toMatchObject({ inputIndex: 2, pricingStatus: 'unavailable' });
    expect(body.skus[3]).toMatchObject({ inputIndex: 3, pricingStatus: 'unavailable' });
    expect(body.skus[4]).toMatchObject({ inputIndex: 4, pricingStatus: 'unavailable' });

    // Campaign binding includes cart main product + 1 placeholder witness for absent addon group.
    expect(body.campaigns).toHaveLength(1);
    expect(body.campaigns[0].id).toBe('promo-addon-1');
    expect(body.campaigns[0].bindings.some((b: { productId: string; groupKey: string }) => b.productId === 'p-priced' && b.groupKey === 'main')).toBe(true);
    expect(body.campaigns[0].bindings.some((b: { productId: string; groupKey: string }) => b.productId.startsWith('__cart_rule_witness__:') && b.groupKey === 'addon')).toBe(true);
  });
});
