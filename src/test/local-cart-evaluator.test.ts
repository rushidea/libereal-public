import { describe, expect, it, vi } from 'vitest';

const mockStaticRules = vi.hoisted(() => ({
  addon: {
    id: 'static-addon',
    type: 'addon' as const,
    name: '静态满2换购',
    enabled: true,
    description: '满2件主品换购',
    eligibleBrand: 'StaticBrand',
    eligibleTerms: ['ST-MAIN'],
    minQuantity: 2,
    addonPrice: 50,
    addonBrand: 'StaticBrand',
    addonTerms: ['ST-ADD'],
  },
  fixed: {
    id: 'static-fixed',
    type: 'fixed-price' as const,
    name: '静态一口价',
    enabled: true,
    description: '一口价活动',
    terms: ['DUP-1'],
    priceByTerm: [{ term: 'DUP-1', price: 80 }],
  },
}));

vi.mock('@/lib/cart-promotions/rules', () => ({
  PROMOTION_RULES: [mockStaticRules.addon, mockStaticRules.fixed],
  CART_ADDON_RULES: [mockStaticRules.addon],
  CART_GIFT_RULES: [],
  CART_BUNDLE_RULES: [],
}));

import { evaluateLocalCartPromotions } from '@/lib/cart-promotions/local-cart-evaluator';
import type { CartRuleCampaign, CartRulePack, CartRuleSkuMeta } from '@/app/api/promotions/cart-rules/route';
import type { ProductCartItem } from '@/context/CartContext';

function makeItem(id: string, catalogNumber: string, brand: string, quantity: number, price = 100, extra?: Partial<ProductCartItem>): ProductCartItem {
  return {
    product: {
      id,
      catalogNumber,
      brand,
      name: `Item ${id}`,
      price,
      inStock: true,
    },
    quantity,
    ...extra,
  };
}

function makeSku(index: number, id: string, catalogNumber: string, brand: string, priceCents: number | null, opts: Partial<CartRuleSkuMeta> = {}): CartRuleSkuMeta {
  return {
    inputIndex: index,
    skuKey: JSON.stringify([id, null]),
    productId: id,
    variantId: null,
    catalogNumber,
    brand,
    pricingStatus: 'priced',
    publicUnitPriceCents: priceCents,
    catalogReferenceCents: null,
    inStock: true,
    stockQuantity: 50,
    ...opts,
  };
}

function campaign(partial: Omit<CartRuleCampaign, 'version' | 'priority' | 'exclusive' | 'startsAt' | 'endsAt'>): CartRuleCampaign {
  return {
    version: 1,
    priority: 1,
    exclusive: true,
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: '2028-01-01T00:00:00Z',
    ...partial,
  };
}

const NOW = new Date('2026-06-01T00:00:00Z');

describe('evaluateLocalCartPromotions', () => {
  it('supports direct-price, gift, addon, same-sku-gift, bundle, buy-n-get-m, and catalog-percentage templates', () => {
    const cases: Array<{ name: string; items: ProductCartItem[]; pack: CartRulePack; expectTotal: number; expectDiscount: number }> = [
      {
        name: 'direct-price',
        items: [makeItem('p1', 'C1', 'B', 2, 100)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 'p1', 'C1', 'B', 10000)],
          campaigns: [campaign({
            id: 'direct',
            name: '直降8折',
            definition: {
              schemaVersion: 1, template: 'direct-price',
              groups: [{ key: 'benefit', role: 'benefit', unit: '件', quantity: 1 }],
              benefit: { kind: 'percentage', basisPoints: 8000 },
              repeat: true, maxApplications: null, partialBenefit: false,
            },
            bindings: [{ productId: 'p1', variantId: null, groupKey: 'benefit' }],
          })],
        },
        expectTotal: 160,
        expectDiscount: 40,
      },
      {
        name: 'addon',
        items: [makeItem('m1', 'M1', 'B', 2, 100), makeItem('a1', 'A1', 'B', 1, 80)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 'm1', 'M1', 'B', 10000), makeSku(1, 'a1', 'A1', 'B', 8000)],
          campaigns: [campaign({
            id: 'addon-1',
            name: '满2换购',
            definition: {
              schemaVersion: 1, template: 'addon',
              groups: [
                { key: 'main', role: 'qualifier', unit: '件', quantity: 2 },
                { key: 'addon', role: 'benefit', unit: '件', quantity: 1 },
              ],
              benefit: { kind: 'fixed-price', unitPriceCents: 2000 },
              repeat: true, maxApplications: null, partialBenefit: true,
            },
            bindings: [
              { productId: 'm1', variantId: null, groupKey: 'main' },
              { productId: 'a1', variantId: null, groupKey: 'addon' },
            ],
          })],
        },
        expectTotal: 220,
        expectDiscount: 60,
      },
      {
        name: 'gift',
        items: [makeItem('m1', 'M1', 'B', 1, 200), makeItem('g1', 'G1', 'B', 1, 50)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 'm1', 'M1', 'B', 20000), makeSku(1, 'g1', 'G1', 'B', 5000)],
          campaigns: [campaign({
            id: 'gift-1',
            name: '买主品送赠品',
            definition: {
              schemaVersion: 1, template: 'gift',
              groups: [
                { key: 'main', role: 'qualifier', unit: '件', quantity: 1 },
                { key: 'gift', role: 'benefit', unit: '件', quantity: 1 },
              ],
              benefit: { kind: 'gift' },
              repeat: true, maxApplications: null, partialBenefit: false,
            },
            bindings: [
              { productId: 'm1', variantId: null, groupKey: 'main' },
              { productId: 'g1', variantId: null, groupKey: 'gift' },
            ],
          })],
        },
        expectTotal: 200,
        expectDiscount: 50,
      },
      {
        name: 'same-sku-gift',
        items: [makeItem('s1', 'S1', 'B', 3, 100)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 's1', 'S1', 'B', 10000)],
          campaigns: [campaign({
            id: 'same-1',
            name: '同款买2送1',
            definition: {
              schemaVersion: 1, template: 'same-sku-gift',
              groups: [{ key: 'item', role: 'qualifier-and-benefit', unit: '件', quantity: 3 }],
              benefit: { kind: 'gift' }, freeQuantity: 1,
              repeat: true, maxApplications: null, partialBenefit: false,
            },
            bindings: [{ productId: 's1', variantId: null, groupKey: 'item' }],
          })],
        },
        expectTotal: 200,
        expectDiscount: 100,
      },
      {
        name: 'bundle',
        items: [makeItem('b1', 'B1', 'B', 1, 120), makeItem('b2', 'B2', 'B', 1, 120)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 'b1', 'B1', 'B', 12000), makeSku(1, 'b2', 'B2', 'B', 12000)],
          campaigns: [campaign({
            id: 'bundle-1',
            name: '组合价199',
            definition: {
              schemaVersion: 1, template: 'bundle',
              groups: [{ key: 'pack', role: 'qualifier-and-benefit', unit: '件', quantity: 2 }],
              benefit: { kind: 'group-price', groupPriceCents: 19900 },
              repeat: true, maxApplications: null, partialBenefit: false,
            },
            bindings: [
              { productId: 'b1', variantId: null, groupKey: 'pack' },
              { productId: 'b2', variantId: null, groupKey: 'pack' },
            ],
          })],
        },
        expectTotal: 199,
        expectDiscount: 41,
      },
      {
        name: 'buy-n-get-m',
        items: [makeItem('x1', 'X1', 'B', 2, 100), makeItem('x2', 'X2', 'B', 1, 80)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 'x1', 'X1', 'B', 10000), makeSku(1, 'x2', 'X2', 'B', 8000)],
          campaigns: [campaign({
            id: 'bn-1',
            name: '买2免1',
            definition: {
              schemaVersion: 1, template: 'buy-n-get-m',
              groups: [{ key: 'pool', role: 'qualifier-and-benefit', unit: '件', quantity: 3 }],
              benefit: { kind: 'gift' }, freeQuantity: 1,
              repeat: true, maxApplications: null, partialBenefit: false,
            },
            bindings: [
              { productId: 'x1', variantId: null, groupKey: 'pool' },
              { productId: 'x2', variantId: null, groupKey: 'pool' },
            ],
          })],
        },
        expectTotal: 200, // cheapest unit (¥80) is free: 100 + 100 = 200
        expectDiscount: 80,
      },
      {
        name: 'catalog-percentage',
        items: [makeItem('cat1', 'CAT1', 'B', 2, 100)],
        pack: {
          fetchedAt: NOW.toISOString(),
          skus: [makeSku(0, 'cat1', 'CAT1', 'B', 10000, { catalogReferenceCents: 12000 })],
          campaigns: [campaign({
            id: 'cat-1',
            name: '目录价6折',
            definition: {
              schemaVersion: 1, template: 'direct-price', priceBasis: 'catalog',
              groups: [{ key: 'benefit', role: 'benefit', unit: '件', quantity: 1 }],
              benefit: { kind: 'percentage', basisPoints: 6000 },
              repeat: true, maxApplications: null, partialBenefit: false,
            },
            bindings: [{ productId: 'cat1', variantId: null, groupKey: 'benefit' }],
          })],
        },
        expectTotal: 144,
        expectDiscount: 56,
      },
    ];

    for (const tc of cases) {
      const result = evaluateLocalCartPromotions(tc.items, tc.pack, { now: NOW });
      expect(result.isReferenceEstimate, tc.name).toBe(true);
      expect(result.serverTotal, tc.name).toBe(tc.expectTotal);
      expect(result.discountTotal, tc.name).toBe(tc.expectDiscount);
    }
  });

  it('emits progress hints for DB campaigns and static rules and prevents double-counting overlapping promotions', () => {
    const items = [
      makeItem('p-dup', 'DUP-1', 'StaticBrand', 1, 100), // matched by BOTH DB direct 7折 (70) AND static fixed (80)
      makeItem('p-st', 'ST-MAIN', 'StaticBrand', 1, 100), // needs 1 more for static addon
    ];
    const pack: CartRulePack = {
      fetchedAt: NOW.toISOString(),
      skus: [
        makeSku(0, 'p-dup', 'DUP-1', 'StaticBrand', 10000),
        makeSku(1, 'p-st', 'ST-MAIN', 'StaticBrand', 10000),
      ],
      campaigns: [
        campaign({
          id: 'db-direct',
          name: '数据库7折',
          definition: {
            schemaVersion: 1, template: 'direct-price',
            groups: [{ key: 'benefit', role: 'benefit', unit: '件', quantity: 1 }],
            benefit: { kind: 'percentage', basisPoints: 7000 },
            repeat: true, maxApplications: null, partialBenefit: false,
          },
          bindings: [{ productId: 'p-dup', variantId: null, groupKey: 'benefit' }],
        }),
        campaign({
          id: 'db-addon',
          name: '数据库满3送1',
          definition: {
            schemaVersion: 1, template: 'addon',
            groups: [
              { key: 'main', role: 'qualifier', unit: '盒', quantity: 3 },
              { key: 'addon', role: 'benefit', unit: '件', quantity: 1 },
            ],
            benefit: { kind: 'fixed-price', unitPriceCents: 1000 },
            repeat: true, maxApplications: null, partialBenefit: true,
          },
          bindings: [
            { productId: 'p-st', variantId: null, groupKey: 'main' },
            { productId: '__cart_rule_witness__:db-addon:addon', variantId: null, groupKey: 'addon' },
          ],
        }),
      ],
    };

    const result = evaluateLocalCartPromotions(items, pack, { now: NOW });
    // p-dup gets ONLY DB 7折 (saving 30, final 70), NOT stacked with static fixed (80).
    expect(result.serverLineTotals).toEqual([70, 100]);
    expect(result.discountTotal).toBe(30);
    expect(result.serverTotal).toBe(170);
    // Both DB and static progress hints are surfaced.
    expect(result.progressHints.some((h) => h.id === 'db-addon' && h.message.includes('还需'))).toBe(true);
    expect(result.progressHints.some((h) => h.id === 'legacy-cart:static-addon' && h.message.includes('还差 1 件'))).toBe(true);
  });

  it('flags aggregate insufficient stock and out-of-stock priced SKUs without dropping them into unavailableItems', () => {
    const skuLow: CartRulePack['skus'][number] = {
      ...makeSku(0, 'p-bl547b', 'BL547B', 'Biosharp', 2340),
      inStock: true,
      stockQuantity: 4,
    };
    const skuOos: CartRulePack['skus'][number] = {
      ...makeSku(2, 'p-oos', 'OOS-1', 'Biosharp', 5000),
      inStock: false,
      stockQuantity: 0,
    };
    const items: ProductCartItem[] = [
      makeItem('p-bl547b', 'BL547B', 'Biosharp', 2, 23.4),
      { ...makeItem('p-bl547b', 'BL547B', 'Biosharp', 8, 23.4), addon: { ruleId: 'some-addon', addonPrice: 1 } },
      makeItem('p-oos', 'OOS-1', 'Biosharp', 1, 50),
    ];
    const pack: CartRulePack = {
      fetchedAt: NOW.toISOString(),
      skus: [skuLow, skuOos],
      campaigns: [],
    };

    const over = evaluateLocalCartPromotions(items, pack, { now: NOW });
    expect(over.unavailableItems).toHaveLength(0);
    expect(over.stockIssues).toHaveLength(3);
    expect(over.stockIssues[0]).toMatchObject({
      index: 0,
      kind: 'insufficient_stock',
      stockQuantity: 4,
      requestedQuantity: 10,
      message: '库存仅剩 4，当前已选 10',
    });
    expect(over.stockIssues[1]).toMatchObject({
      index: 1,
      kind: 'insufficient_stock',
      stockQuantity: 4,
      requestedQuantity: 10,
    });
    expect(over.stockIssues[2]).toMatchObject({
      index: 2,
      kind: 'out_of_stock',
      stockQuantity: 0,
      requestedQuantity: 1,
    });

    const ok = evaluateLocalCartPromotions(
      [makeItem('p-bl547b', 'BL547B', 'Biosharp', 4, 23.4)],
      { fetchedAt: NOW.toISOString(), skus: [skuLow], campaigns: [] },
      { now: NOW },
    );
    expect(ok.stockIssues).toHaveLength(0);
  });
});
