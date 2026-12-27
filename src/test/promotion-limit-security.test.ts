import { expect, it, vi } from 'vitest';
vi.mock('@/lib/ephemeral-store', () => ({ getEphemeralStore: () => ({ increment: async () => 1 }) }));
vi.mock('@/lib/auth', () => ({ auth: async () => null }));
import { solvePromotionPlanWithAssignments, type QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';

it('does not accept an unauthorized free offer to cover a missing price', () => {
  const cart = [{ productId: 'synthetic', variantId: null, quantity: 1, totalCents: null }];
  const forged: QualifiedPlanCandidate = { promotionId: 'forged', qualified: true,
    lines: [{ productId: 'synthetic', variantId: null, quantity: 1, totalAfterCents: 0 }] };
  expect(() => solvePromotionPlanWithAssignments(cart, [forged])).toThrow('INVALID_PROMOTION_CANDIDATE');
});

it('fails closed when a shared quota is already occupied', () => {
  const cart = ['main', 'already', 'addon'].map((productId) => ({ productId, variantId: null, quantity: 1, totalCents: 100 }));
  const candidate: QualifiedPlanCandidate = { promotionId: 'synthetic-offer', qualified: true,
    lines: [{ productId: 'main', variantId: null, quantity: 1, role: 'qualifier' },
      { productId: 'addon', variantId: null, quantity: 1, totalAfterCents: 10 }],
    sharedQuota: { groupId: 'shared', ruleId: 'synthetic-offer',
      scope: { eligibleBrand: 'Synthetic', eligibleTerms: ['MAIN'], eligibleExactTerms: [], eligibleNameIncludes: [], minQuantity: 1, selection: false, maxAddonsPerTrigger: 1 },
      qualifiers: [{ sourceLineId: 'main', productId: 'main', variantId: null, brand: 'Synthetic', catalogNumber: 'MAIN', name: 'main', quantity: 1 }],
      selections: [{ sourceLineId: 'addon', productId: 'addon', variantId: null, quantity: 1, perSelection: 1 }],
      baselineSelections: [{ sourceLineId: 'already', productId: 'already', variantId: null, quantity: 1, perSelection: 1 }] } };
  expect(solvePromotionPlanWithAssignments(cart, [candidate])).toMatchObject({ totalCents: 300, promotionIds: [], allocationIds: [] });
});

it('cannot use a raw database offer to undercut the verified minimum price', async () => {
  const { calculateUnifiedPromotionPricing } = await import('@/lib/unified-promotion-pricing');
  const line = { id: 'synthetic', productId: 'synthetic', variantId: null, quantity: 1, unitPriceCents: 1000,
    basePriceCents: 1000, minimumUnitCents: 800 };
  const campaign: import('@/data/promotion-calculation').BoundPromotion = { id: 'offer', name: 'offer', version: 1, status: 'active',
    startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: false, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'fixed-price', unitPriceCents: 100 } },
    bindings: [{ productId: 'synthetic', variantId: null, groupKey: 'main' }] };
  expect(calculateUnifiedPromotionPricing([line], [campaign], new Date('2030-01-05')).totalCents).toBe(800);
});

it('does not apply a database promotion to an ineligible unpriced source', async () => {
  const { enumeratePromotionCandidates } = await import('@/lib/promotion-candidate-enumerator');
  const line = { id: 'synthetic', sourceLineId: 'synthetic', productId: 'synthetic', variantId: null, quantity: 1,
    unitPriceCents: null, basePriceCents: null, databasePromotionEligible: false };
  const campaign: import('@/data/promotion-calculation').BoundPromotion = { id: 'offer', name: 'offer', version: 1, status: 'active',
    startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: false, maxApplications: null, partialBenefit: true,
      groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'fixed-price', unitPriceCents: 100 } },
    bindings: [{ productId: 'synthetic', variantId: null, groupKey: 'main' }] };
  const { cart, candidates } = enumeratePromotionCandidates([line], [campaign], new Date('2030-01-05'));
  expect(candidates).toHaveLength(0);
  expect(() => solvePromotionPlanWithAssignments(cart, candidates)).toThrow('PROMOTION_PRICE_COVERAGE_REQUIRED');
});


it('preserves the solver limit code and HTTP 409 when the injected calculation exhausts a one-node budget', async () => {
  const { POST } = await import('@/app/api/promotions/cart/route');
  const syntheticClient = { $transaction: async () => {
    const cart = [{ productId: 'synthetic', variantId: null, quantity: 1, totalCents: 100 }];
    const offers: QualifiedPlanCandidate[] = [{ promotionId: 'offer', qualified: true,
      lines: [{ productId: 'synthetic', variantId: null, quantity: 1, totalAfterCents: 50 }] }];
    return solvePromotionPlanWithAssignments(cart, offers, 1);
  } };
  const request = new Request('https://example.test/api/promotions/cart', { method: 'POST',
    body: JSON.stringify([{ productId: 'synthetic', quantity: 1 }]) });
  const response = await POST.forTest(request as never, { client: syntheticClient as never, userId: async () => null });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: 'PROMOTION_SOLVER_LIMIT' });
});

it.each(['inquiry', 'protected'] as const)('leaves %s product for quotation without exposing a payable price', async (kind) => {
  const snapshot = await import('@/lib/unified-pricing-snapshot');
  const product = { id: 'synthetic', catalogNumber: 'SYN-1', name: 'Synthetic', spec: null, category: null, subcategory: null,
    deletedAt: null, inStock: true, stockQuantity: 10, leadTime: null, hazardous: false, subBrand: null,
    price: 10, originalPrice: 10000, promotionalPrice: null, minimumSalePrice: null,
    pricingMode: kind === 'inquiry' ? 'inquiry' : 'fixed',
    brand: 'Synthetic', brandRecordId: kind === 'protected' ? 'brand-protected' : null, variants: [] };
  const sources = vi.spyOn(snapshot, 'resolveUnifiedPricingSources').mockResolvedValue([{
    identity: { id: 'synthetic', productId: 'synthetic', variantId: null, quantity: 1, catalogNumber: 'SYN-1', name: 'Synthetic',
      brand: 'Synthetic', category: null, subcategory: null, deletedAt: null, pricingMode: product.pricingMode,
      available: true, stockQuantity: 10, leadTime: null, spec: null },
    product: product as never,
    variant: null,
  }]);
  const create = vi.spyOn(snapshot, 'createUnifiedPricingSnapshot');
  const tx = {
    product: { findMany: async () => [product] },
    brand: { findMany: async () => kind === 'protected'
      ? [{ id: 'brand-protected', name: 'Synthetic', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: 5000 }]
      : [] },
  };
  const syntheticClient = { $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) };
  try {
    const { POST } = await import('@/app/api/promotions/cart/route');
    const request = new Request('https://example.test/api/promotions/cart', { method: 'POST',
      body: JSON.stringify([{ productId: 'synthetic', quantity: 1, price: 0.01 }]) });
    const response = await POST.forTest(request as never, { client: syntheticClient as never, userId: async () => null });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ lineTotals: [null], total: 0 });
    expect(create).not.toHaveBeenCalled();
  } finally {
    sources.mockRestore(); create.mockRestore();
  }
});

it('prices default-discount brand SKUs directly while keeping supplier-quote threshold SKUs pending quotation', async () => {
  const products = [
    { id: 'brand-ok', catalogNumber: 'OK-1', name: 'Default Discount SKU', price: 0, originalPrice: 100, promotionalPrice: null,
      minimumSalePrice: null, pricingMode: 'fixed', brand: 'BrandDefault', brandRecordId: 'brand-default', subBrand: null,
      category: null, subcategory: null, deletedAt: null, hazardous: false, inStock: true, stockQuantity: 10, leadTime: null,
      variants: [], promotionLinks: [] },
    { id: 'brand-promo', catalogNumber: 'PR-1', name: 'Promo SKU', price: 70, originalPrice: 100, promotionalPrice: 50,
      minimumSalePrice: null, pricingMode: 'fixed', brand: 'BrandDefault', brandRecordId: 'brand-default', subBrand: null,
      category: null, subcategory: null, deletedAt: null, hazardous: false, inStock: true, stockQuantity: 10, leadTime: null,
      variants: [], promotionLinks: [] },
    { id: 'brand-high', catalogNumber: 'HI-1', name: 'Quote Threshold SKU', price: 7000, originalPrice: 10000, promotionalPrice: null,
      minimumSalePrice: null, pricingMode: 'fixed', brand: 'BrandGated', brandRecordId: 'brand-gated', subBrand: null,
      category: null, subcategory: null, deletedAt: null, hazardous: false, inStock: true, stockQuantity: 10, leadTime: null,
      variants: [], promotionLinks: [] },
  ];
  const brands = new Map([
    ['brand-default', { id: 'brand-default', name: 'BrandDefault', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: null }],
    ['brand-gated', { id: 'brand-gated', name: 'BrandGated', isActive: true, defaultDiscountRate: 0.7, supplierQuoteRequiredAbove: 5000 }],
  ]);
  const tx = {
    product: { findMany: async () => products },
    brand: {
      findUnique: async ({ where }: { where: { id?: string; name?: string } }) =>
        (where.id ? brands.get(where.id) : [...brands.values()].find((b) => b.name === where.name)) ?? null,
      findMany: async () => [...brands.values()],
    },
    promotion: { findMany: async () => [] },
    user: { findUnique: async () => null },
    $queryRaw: async () => [],
  };
  const { POST } = await import('@/app/api/promotions/cart/route');
  const request = new Request('https://example.test/api/promotions/cart', {
    method: 'POST',
    body: JSON.stringify(products.map((product) => ({ productId: product.id, quantity: 1 }))),
  });
  const response = await POST.forTest(request as never, {
    client: { $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) } as never,
    userId: async () => null,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ lineTotals: [7000, 5000, null], total: 12000 });
});

it('rejects an overbroad synthetic lookup with coded 409 before pricing or any database access', async () => {
  const { POST } = await import('@/app/api/promotions/cart/route');
  const rows = Array.from({ length: 201 }, (_, i) => ({ id: `synthetic-${i}`, variants: [], promotionLinks: [] }));
  const findMany = vi.fn(async () => rows);
  const tx = { product: { findMany } };
  const syntheticClient = { $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) };
  const items = Array.from({ length: 200 }, (_, i) => ({ productId: `synthetic-${i}`, quantity: 1 }));
  const request = new Request('https://example.test/api/promotions/cart', { method: 'POST', body: JSON.stringify(items) });
  const response = await POST.forTest(request as never, { client: syntheticClient as never, userId: async () => null });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: 'PROMOTION_ENUMERATION_LIMIT' });
  expect(findMany).toHaveBeenCalledTimes(1);
});

it('accepts the union when all optional items can be priced together', async () => {
  const snapshot = await import('@/lib/unified-pricing-snapshot');
  const items = ['a', 'b', 'c'].map((id) => ({ id, productId: id, variantId: null, quantity: 1, available: true, stockQuantity: 10,
    catalogNumber: id, brand: 'Synthetic', name: id, spec: '' }));
  const products = items.map((item) => ({ id: item.productId, catalogNumber: item.catalogNumber, name: item.name, spec: '',
    category: null, subcategory: null, deletedAt: null, inStock: true, stockQuantity: 10, leadTime: null, hazardous: false,
    subBrand: null, price: null, originalPrice: null, promotionalPrice: null, minimumSalePrice: null,
    pricingMode: 'fixed', brand: 'Synthetic', brandRecordId: null, variants: [] }));
  const sources = vi.spyOn(snapshot, 'resolveUnifiedPricingSources').mockResolvedValue(
    items.map((item, idx) => ({ identity: item as never, product: products[idx] as never, variant: null })),
  );
  const create = vi.spyOn(snapshot, 'createUnifiedPricingSnapshot').mockResolvedValue({ items,
    pricing: { totalCents: 150, promotionIds: [], allocationIds: [], lines: items.map((item, index) => ({ ...item, totalAfterCents: 50,
      priceBands: [{ sourceLineId: String(index), quantity: 1, unitCents: 50, source: 'promotion' }] })) },
    evidence: { ordinaryUnitPricesCents: [null, null, null], promotions: [], campaigns: [], legacyCartPromotions: [], legacyCartCandidates: [] } } as never);
  const tx = { product: { findMany: async () => products }, brand: { findMany: async () => [] } };
  try {
    const { POST } = await import('@/app/api/promotions/cart/route');
    const request = new Request('https://example.test/api/promotions/cart', { method: 'POST', body: JSON.stringify(items) });
    const response = await POST.forTest(request as never, { client: { $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) } as never, userId: async () => null });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ lineTotals: [50, 50, 50], total: 150 });
  } finally { sources.mockRestore(); create.mockRestore(); }
});

it.each([false, true])('compares real optional coverage for a repeated offer (repeat=%s)', async (repeat) => {
  const pricing = await import('@/lib/pricing');
  const protectedCheck = vi.spyOn(pricing, 'usesProtectedBrandPricing').mockResolvedValue(false);
  const products = ['a', 'b', 'c'].map((id) => ({ id, catalogNumber: id, name: id, price: null, originalPrice: 10,
    promotionalPrice: null, minimumSalePrice: null, pricingMode: 'fixed', brand: 'Synthetic', subBrand: null, category: null,
    subcategory: null, deletedAt: null, hazardous: false, inStock: true, stockQuantity: 10, leadTime: null, variants: [],
    promotionLinks: [{ id: `link-${id}`, promotionId: 'single', productId: id, variantId: null, groupKey: 'main' }] }));
  const rule = { schemaVersion: 1, template: 'direct-price', priceBasis: 'catalog', repeat, maxApplications: null, partialBenefit: true,
    groups: [{ key: 'main', role: 'benefit', unit: 'item', quantity: 1 }], benefit: { kind: 'percentage', basisPoints: 5000 } };
  const promotion = { id: 'single', name: 'single', type: 'discount_rate', value: 0.5, status: 'active', startsAt: new Date('2020-01-01'),
    endsAt: new Date('2040-01-01'), ruleVersion: 1, priority: 1, exclusive: false, ruleDefinition: JSON.stringify(rule),
    products: products.map((product) => ({ id: `binding-${product.id}`, productId: product.id, variantId: null, groupKey: 'main' })) };
  const tx = { product: { findMany: async () => products }, promotion: { findMany: async () => [promotion] }, user: { findUnique: async () => null },
    $queryRaw: async () => [{ id: promotion.id }] };
  try {
    const { POST } = await import('@/app/api/promotions/cart/route');
    const request = new Request('https://example.test/api/promotions/cart', { method: 'POST',
      body: JSON.stringify(products.map((product) => ({ productId: product.id, quantity: 1 }))) });
    const response = await POST.forTest(request as never, { client: { $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) } as never, userId: async () => null });
    if (repeat) {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ lineTotals: [500, 500, 500], total: 1500 });
    } else {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'PROMOTION_COVERAGE_CONFLICT' });
    }
  } finally { protectedCheck.mockRestore(); }
});

it('prices two ordinary products while leaving seventeen unpriced products pending quotation', async () => {
  const pricing = await import('@/lib/pricing');
  const protectedCheck = vi.spyOn(pricing, 'usesProtectedBrandPricing').mockResolvedValue(false);
  const products = Array.from({ length: 19 }, (_, i) => ({ id: `synthetic-${i}`, catalogNumber: `SYN-${i}`, name: `Synthetic ${i}`,
    price: i < 17 ? null : 10, originalPrice: null, promotionalPrice: null, minimumSalePrice: null, pricingMode: 'fixed', brand: 'Synthetic',
    subBrand: null, category: null, subcategory: null, deletedAt: null, hazardous: false, inStock: true, stockQuantity: 100,
    leadTime: null, variants: [], promotionLinks: [] }));
  const tx = { product: { findMany: async () => products }, promotion: { findMany: async () => [] }, user: { findUnique: async () => null },
    $queryRaw: async () => [] };
  try {
    const { POST } = await import('@/app/api/promotions/cart/route');
    const request = new Request('https://example.test/api/promotions/cart', { method: 'POST',
      body: JSON.stringify(products.map((product) => ({ productId: product.id, quantity: 1 }))) });
    const start = performance.now();
    const response = await POST.forTest(request as never, { client: { $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) } as never, userId: async () => null });
    const milliseconds = performance.now() - start;
    console.info(JSON.stringify({ pressure: 'seventeen-unpriced-two-priced-api', milliseconds }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ lineTotals: [...Array(17).fill(null), 1000, 1000], total: 2000 });
    expect(milliseconds).toBeLessThan(1000);
  } finally { protectedCheck.mockRestore(); }
});

it.each(['missing addon price', 'addon below offer', 'unverified main', 'unverified addon'] as const)(
  'does not grant a cart-wide automatic addon for %s', async (scenario) => {
    const { buildUnifiedLegacyPromotionCandidates } = await import('@/lib/cart-promotions/service');
    const main = { id: 'main', productId: 'main', variantId: null, quantity: 1, unitPriceCents: 300,
      product: { id: 'main', brand: 'Synthetic', catalogNumber: 'MAIN', name: 'main', price: 3, serverVerified: scenario !== 'unverified main' } };
    const addon = { id: 'addon', productId: 'addon', variantId: null, quantity: 1, unitPriceCents: 300,
      product: { id: 'addon', brand: 'Synthetic', catalogNumber: 'ADDON', name: 'addon',
        price: scenario === 'missing addon price' ? null : scenario === 'addon below offer' ? 0.2 : 3,
        serverVerified: scenario !== 'unverified addon' } };
    const rule = { id: 'shared', type: 'addon' as const, enabled: true, name: 'shared', description: '',
      eligibleBrand: 'Synthetic', eligibleTerms: ['MAIN'], minQuantity: 1, addonPrice: 1, addonBrand: 'Synthetic', addonTerms: ['ADDON'],
      sharedQuotaGroup: 'group', sharedQuotaMode: 'item' as const, sharedQuotaBasis: 'cart' as const };
    let candidates: QualifiedPlanCandidate[] | undefined; let error: unknown;
    try { candidates = buildUnifiedLegacyPromotionCandidates([main, addon], new Date('2030-01-05'), [rule]).candidates; }
    catch (caught) { error = caught; }
    if (error) expect(['ADDON_PRICE_INVALID', 'PROMOTION_SKU_PRICE_MISMATCH', 'ADDON_PRODUCT_INVALID']).toContain((error as Error).message);
    else {
      const cart = [main, addon].map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: 300 }));
      expect(solvePromotionPlanWithAssignments(cart, candidates!).totalCents).toBe(600);
    }
  },
);

it('recognizes an exact main-product term for cart-wide addon qualification', async () => {
  const { buildUnifiedLegacyPromotionCandidates } = await import('@/lib/cart-promotions/service');
  const lines = ['MAIN-EXACT', 'ADDON'].map((catalogNumber, index) => ({ id: `s${index}`, productId: `s${index}`, variantId: null, quantity: 1,
    unitPriceCents: 300, product: { id: `s${index}`, brand: 'Synthetic', catalogNumber, name: catalogNumber, price: 3, serverVerified: true } }));
  const rule = { id: 'shared', type: 'addon' as const, enabled: true, name: 'shared', description: '', eligibleBrand: 'Synthetic', eligibleTerms: [],
    eligibleExactTerms: ['MAIN-EXACT'], minQuantity: 1, addonPrice: 1, addonBrand: 'Synthetic', addonTerms: ['ADDON'],
    sharedQuotaGroup: 'group', sharedQuotaMode: 'item' as const, sharedQuotaBasis: 'cart' as const };
  const { candidates } = buildUnifiedLegacyPromotionCandidates(lines, new Date('2030-01-05'), [rule]);
  const cart = lines.map((line) => ({ productId: line.productId, variantId: null, quantity: 1, totalCents: 300 }));
  expect(solvePromotionPlanWithAssignments(cart, candidates).totalCents).toBe(400);
});

it('rejects a genuinely over-budget range of distinct allocations with HTTP 409', async () => {
  const { enumeratePromotionCandidates } = await import('@/lib/promotion-candidate-enumerator');
  const { POST } = await import('@/app/api/promotions/cart/route');
  const now = new Date('2030-01-05');
  const lines = Array.from({ length: 16 }, (_, i) => {
    const id = `sku-${i}`;
    return { id, productId: id, variantId: null, quantity: 2, unitPriceCents: 100, basePriceCents: 100 };
  });
  const offer: import('@/data/promotion-calculation').BoundPromotion = {
    id: 'whole-group', name: 'Synthetic', version: 1, status: 'active',
    startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: false, maxApplications: null, partialBenefit: false,
      groups: [{ key: 'benefit', role: 'benefit', unit: 'item', quantity: 8 }],
      benefit: { kind: 'fixed-price', unitPriceCents: 50 } },
    bindings: lines.map(({ productId }) => ({ productId, variantId: null, groupKey: 'benefit' })),
  };
  const calculate = () => enumeratePromotionCandidates(lines, [offer], now);
  expect(calculate).toThrow('PROMOTION_ENUMERATION_LIMIT');
  const syntheticClient = { $transaction: async () => calculate() };
  const response = await POST.forTest(new Request('https://example.test/api/promotions/cart', { method: 'POST',
    body: JSON.stringify([{ productId: 'synthetic', quantity: 1 }]),
  }) as never, { client: syntheticClient as never, userId: async () => null });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: 'PROMOTION_ENUMERATION_LIMIT' });
});


it('uses one budget for splitting, enumerating and rebuilding source candidates', async () => {
  const { enumeratePromotionCandidates } = await import('@/lib/promotion-candidate-enumerator');
  const sources = ['a', 'a', 'b', 'b'].map((productId, index) => ({
    id: `s${index}`, sourceLineId: `s${index}`, productId, variantId: null, quantity: 1, unitPriceCents: 100, basePriceCents: 100,
  }));
  const offer: import('@/data/promotion-calculation').BoundPromotion = {
    id: 'synthetic-price', name: 'Synthetic', version: 1, status: 'active',
    startsAt: new Date('2030-01-01'), endsAt: new Date('2030-02-01'),
    definition: { schemaVersion: 1, template: 'direct-price', repeat: false, maxApplications: null, partialBenefit: false,
      groups: [{ key: 'offer', role: 'benefit', unit: 'item', quantity: 1 }],
      benefit: { kind: 'fixed-price', unitPriceCents: 50 } },
    bindings: ['a', 'b'].map((productId) => ({ productId, variantId: null, groupKey: 'offer' })),
  };
  const now = new Date('2030-01-05');
  expect(() => enumeratePromotionCandidates(sources, [offer], now, 35)).toThrow('PROMOTION_ENUMERATION_LIMIT');
  expect(enumeratePromotionCandidates(sources, [offer], now, 100).candidates).toHaveLength(4);
});
