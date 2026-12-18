// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { type Prisma, PrismaClient } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PromotionDefinition } from '@/data/promotion-foundation';
import { getActiveProductPromotionIds, getScopedPromotionHubIds, getUnifiedPromotionHubDetail, getUnifiedPromotionHubSummary, mapCategoryToHubDomain, queryUnifiedPromotionHub,
  queryUnifiedPromotionHubProducts, queryUnifiedPromotionHubPromos } from '@/lib/unified-promotion-hub';
import { readHubDetailParams, readHubListParams, type HubConfig } from '@/lib/unified-promotion-hub-types';
import { GET as getList } from '@/app/api/promotions/hub/route';
import { GET as getDetail, POST as getCartBindings } from '@/app/api/promotions/hub/[id]/route';

const mock = vi.hoisted(() => ({ client: null as PrismaClient | null, auth: vi.fn(), hubs: [] as HubConfig[] }));
vi.mock('@/lib/prisma', () => ({ get prisma() { return mock.client; } }));
vi.mock('@/lib/auth', () => ({ auth: mock.auth }));
vi.mock('@/lib/unified-promotion-hub-registry', () => ({ findPromotionHub: (key: string | null) => mock.hubs.find((hub) => hub.key === key) }));

const NOW = new Date('2026-12-07T00:00:00.123Z');
const UNTIL = '2099-12-31T23:59:59.000Z';
const hubA = { key: 'synthetic-a', href: '/promotions/synthetic-a', title: 'Synthetic Hub A', brands: [{ name: 'BrandA', label: 'BRANDA' }] };
const hubB = { key: 'synthetic-b', href: '/promotions/synthetic-b', title: 'Synthetic Hub B', brands: [{ name: 'BrandB' }] };
const direct: PromotionDefinition = { schemaVersion: 1, template: 'direct-price', groups: [{ key: 'benefit', role: 'benefit', quantity: 1, unit: '件' }],
  benefit: { kind: 'fixed-price', unitPriceCents: 100 }, repeat: true, maxApplications: null, partialBenefit: true };
const addon: PromotionDefinition = { ...direct, template: 'addon', groups: [{ key: 'main', role: 'qualifier', quantity: 1, unit: '件' }, ...direct.groups] };

let folder: string;
let db: Database.Database;
let client: PrismaClient;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  folder = mkdtempSync(join(tmpdir(), 'libereal-hub-'));
  const path = join(folder, 'test.sqlite');
  db = new Database(path);
  db.exec(`
    CREATE TABLE Brand (id TEXT PRIMARY KEY, name TEXT UNIQUE, isActive INTEGER NOT NULL DEFAULT 1, defaultDiscountRate REAL, supplierQuoteRequiredAbove REAL);
    CREATE TABLE Product (id TEXT PRIMARY KEY, catalogNumber TEXT, name TEXT, brand TEXT, brandRecordId TEXT, category TEXT, subcategory TEXT,
      spec TEXT, salesUnit TEXT, imageUrl TEXT, pricingMode TEXT, inStock INTEGER, stockQuantity INTEGER, hazardous INTEGER, deletedAt TEXT,
      price REAL, originalPrice REAL, promotionalPrice REAL);
    CREATE TABLE ProductVariant (id TEXT PRIMARY KEY, productId TEXT, catalogNumber TEXT, spec TEXT, salesUnit TEXT, price REAL,
      originalPrice REAL, promotionalPrice REAL);
    CREATE TABLE InventoryAccount (id TEXT PRIMARY KEY, productId TEXT, variantId TEXT, availableQuantity INTEGER);
    CREATE TABLE Promotion (id TEXT PRIMARY KEY, name TEXT, ruleDefinition TEXT, status TEXT, startsAt DATETIME, endsAt DATETIME, priority INTEGER);
    CREATE TABLE PromotionProduct (id TEXT PRIMARY KEY, promotionId TEXT, productId TEXT, variantId TEXT, groupKey TEXT);
    CREATE TABLE User (id TEXT PRIMARY KEY, approvalStatus TEXT, isNewUser INTEGER, isFrozen INTEGER, isBlacklisted INTEGER);
  `);
  client = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${path}` }) });
  mock.client = client;
  mock.auth.mockReset();
  mock.auth.mockResolvedValue(null);
  mock.hubs.splice(0, mock.hubs.length, hubA, hubB);
});

afterEach(async () => {
  mock.client = null;
  await client.$disconnect();
  db.close();
  rmSync(folder, { force: true, recursive: true });
  vi.useRealTimers();
});

function product(id: string, options: { brand?: string; brandRecordId?: string; category?: string; subcategory?: string;
  stock?: number; pricingMode?: string; hazardous?: boolean; deleted?: boolean; price?: number; originalPrice?: number | null; promotionalPrice?: number | null } = {}) {
  db.prepare(`INSERT INTO Product (id,catalogNumber,name,brand,brandRecordId,category,subcategory,spec,salesUnit,imageUrl,pricingMode,
    inStock,stockQuantity,hazardous,deletedAt,price,originalPrice,promotionalPrice) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, `SYN-${id}`, `Synthetic ${id}`, options.brand ?? 'BrandA', options.brandRecordId ?? null, options.category ?? null,
      options.subcategory ?? null, '2mL', '盒', null, options.pricingMode ?? 'fixed', 1, options.stock ?? 8, Number(options.hazardous ?? false),
      options.deleted ? NOW.toISOString() : null, options.price ?? 27.45, options.originalPrice === undefined ? 50 : options.originalPrice, options.promotionalPrice ?? null);
}

function rule(id: string, links: Array<[productId: string, group: string, variantId?: string]>, options: { status?: string;
  starts?: number | string; ends?: number | string; definition?: PromotionDefinition | string; priority?: number } = {}) {
  const { definition = direct } = options;
  db.prepare('INSERT INTO Promotion VALUES (?,?,?,?,?,?,?)').run(id, `Synthetic offer ${id}`,
    typeof definition === 'string' ? definition : JSON.stringify(definition), options.status ?? 'active',
    options.starts ?? NOW.getTime(), options.ends ?? UNTIL, options.priority ?? 0);
  const insert = db.prepare('INSERT INTO PromotionProduct VALUES (?,?,?,?,?)');
  links.forEach(([productId, group, variantId], i) => insert.run(`${id}-${i}`, id, productId, variantId ?? null, group));
}

const listParams = (query = '') => readHubListParams(new URLSearchParams(query));
const detailParams = (query = '') => readHubDetailParams(new URLSearchParams(query));

describe('registered promotion hubs', () => {
  it('counts real subcategories by distinct campaign, preserves other domain counts and narrows the matched product', async () => {
    product('CHEM', { category: '化学试剂', subcategory: '  ' });
    product('MOLECULAR', { category: '化学试剂', subcategory: '分子材料' });
    product('GROW', { category: '材料合成', subcategory: '细胞培养耗材' });
    product('SOLD', { category: '仪器设备', subcategory: '常规仪器', stock: 0 });
    rule('one', [['CHEM', 'main'], ['MOLECULAR', 'main'], ['GROW', 'benefit']], { definition: addon });
    rule('two', [['SOLD', 'benefit'], ['MOLECULAR', 'benefit']]);
    rule('three', [['CHEM', 'benefit']]);
    rule('four', [['GROW', 'benefit']], { status: 'draft' });
    const narrowed = await queryUnifiedPromotionHub(client, hubA, listParams('view=promos&domain=reagents&subcategory=化学试剂&facets=1'), false, NOW);
    expect(narrowed.promotions.items.map(({ id }) => id)).toEqual(['one', 'three']);
    expect(narrowed.recommended.map(({ id }) => id)).toEqual(['one', 'three']);
    expect(narrowed.facets).toEqual([
      { domain: 'reagents', count: 3, subcategories: [{ name: '分子材料', count: 2 }, { name: '化学试剂', count: 2 }] },
      { domain: 'culture', count: 1, subcategories: [{ name: '细胞培养耗材', count: 1 }] },
      { domain: 'pipette', count: 0, subcategories: [] },
      { domain: 'equipment', count: 1, subcategories: [{ name: '常规仪器', count: 1 }] },
    ]);
    const inStock = await queryUnifiedPromotionHub(client, hubA, listParams('view=products&q=SYN-SOLD&inStock=1'), false, NOW);
    expect(inStock.products.total).toBe(0);
    expect((await queryUnifiedPromotionHub(client, hubA, listParams('view=products&q=SYN-SOLD'), false, NOW)).products.items[0]?.inStock).toBe(false);
    expect((await queryUnifiedPromotionHub(client, hubA, listParams('view=products&q=Synthetic offer'), false, NOW)).products.total).toBe(0);
  });

  it('finds exact cart bindings beyond drawer pagination and keeps all mixed-date sidebar statuses consistent', async () => {
    product('CART'); product('OTHER', { brand: 'BrandB' });
    db.prepare('INSERT INTO ProductVariant VALUES (?,?,?,?,?,?,?,?)').run('cart-box', 'CART', 'SYN-CART-BOX', '20个', '盒', 17.23, 28, null);
    rule('cart-match', [['CART', 'main', 'cart-box'], ['OTHER', 'benefit']], { definition: addon, starts: NOW.toISOString() });
    rule('cart-expired', [['CART', 'benefit']], { ends: NOW.getTime() });
    rule('cart-draft', [['CART', 'benefit']], { status: 'draft' });
    expect(await getActiveProductPromotionIds(client, ['CART'], NOW)).toEqual(['cart-match']);
    const scopedApi = (id: string, body: unknown) => getCartBindings(new Request('http://local/api/promotions/hub?hub=synthetic-a',
      { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    const matched = await scopedApi('cart-match', [['CART', null], ['OTHER', null], ['CART', 'cart-box']]);
    expect(matched.headers.get('cache-control')).toBe('private, no-store');
    expect((await matched.json()).bindings).toEqual(expect.arrayContaining([
      { productId: 'CART', variantId: 'cart-box', groupKey: 'main' }, { productId: 'OTHER', variantId: null, groupKey: 'benefit' },
    ]));
    expect((await (await scopedApi('cart-match', [['CART', null]])).json()).bindings).toEqual([]);
    expect((await scopedApi('cart-draft', [['CART', null]])).status).toBe(404);
    expect((await scopedApi('cart-match', [['CART', 123]])).status).toBe(400);
    expect((await scopedApi('cart-match', 'X'.repeat(54000))).status).toBe(400);
    const detail = await getUnifiedPromotionHubDetail(client, hubA, 'cart-match', detailParams('focusSku=SYN-CART-BOX'), false, NOW);
    expect(detail?.main.items[0]?.catalogNumber).toBe('SYN-CART-BOX');
    expect(detail?.benefit.items[0]?.catalogNumber).toBe('SYN-OTHER');
  });

  it('uses exact activity boundaries and the same scope for counts, matches, detail and deep links', async () => {
    product('A'); product('B', { brand: 'BrandB' }); product('C', { brand: 'brandA' });
    product('gone', { deleted: true }); product('restricted', { hazardous: true });
    rule('mixed', [['A', 'main'], ['B', 'benefit']], { definition: addon });
    rule('foreign', [['B', 'benefit']]);
    rule('different-case', [['C', 'benefit']]);
    rule('text', [['A', 'benefit']], { starts: NOW.toISOString(), ends: NOW.getTime() + 1 });
    rule('draft', [['A', 'benefit']], { status: 'draft' });
    rule('paused', [['A', 'benefit']], { status: 'paused' });
    rule('future', [['A', 'benefit']], { starts: '2026-12-07T00:00:00.124Z' });
    rule('expired', [['A', 'benefit']], { ends: NOW.toISOString() });
    rule('deleted', [['gone', 'main'], ['B', 'benefit']], { definition: addon });
    rule('hazardous', [['restricted', 'main'], ['B', 'benefit']], { definition: addon });
    rule('invalid-link', [['A', 'main', 'foreign-variant'], ['B', 'benefit']], { definition: addon });
    rule('malformed', [['A', 'benefit']], { definition: '{"schemaVersion":1,"groups":["bad"]}' });

    const result = await queryUnifiedPromotionHub(client, hubA, listParams(), false, NOW);
    expect(result.promotions.items.map(({ id }) => id)).toEqual(['mixed', 'text']);
    expect(result.summary).toEqual({ promotions: 2, products: 2, sameSkuOneYuan: 0, longTerm: 1 });
    expect(result.products.items.map(({ productId }) => productId)).toEqual(['A', 'B']);
    expect((await queryUnifiedPromotionHub(client, hubA, listParams('brand=BRANDA&q=SYN-A'), false, NOW)).products.items.map(({ productId }) => productId)).toEqual(['A']);
    expect((await queryUnifiedPromotionHub(client, hubA, listParams('brand=external'), false, NOW)).promotions.items.map(({ id }) => id)).toEqual(['mixed']);
    expect((await queryUnifiedPromotionHub(client, hubB, listParams('q=foreign'), false, NOW)).promotions.items.map(({ id }) => id)).toEqual(['foreign']);
    expect(await getUnifiedPromotionHubDetail(client, hubA, 'foreign', detailParams(), false, NOW)).toBeNull();
    const mixed = await getUnifiedPromotionHubDetail(client, hubA, 'mixed', detailParams(), false, NOW);
    expect(mixed?.main.items.map(({ brand }) => brand)).toEqual(['BrandA']);
    expect(mixed?.benefit.items.map(({ brand }) => brand)).toEqual(['BrandB']);
    expect(await getScopedPromotionHubIds(client, hubA, ['mixed', 'foreign', 'future', 'draft'], NOW)).toEqual(new Set(['mixed']));
    expect(await getScopedPromotionHubIds(client, hubB, ['mixed', 'foreign'], NOW)).toEqual(new Set(['foreign', 'mixed']));
  });

  it('groups all roles under the same product and preserves exact variant participation', async () => {
    product('OVERLAP'); product('COUNTER'); product('UNAVAILABLE', { stock: 0 });
    db.prepare('INSERT INTO ProductVariant VALUES (?,?,?,?,?,?,?,?)').run('exact-variant', 'OVERLAP', 'SYN-BOX', '20个', '盒', 17.23, 28, null);
    for (let i = 0; i < 14; i++) rule(`benefit-${i}`, [['COUNTER', 'main'], ['OVERLAP', 'benefit']], { definition: addon });
    rule('qualifier', [['OVERLAP', 'main', 'exact-variant'], ['UNAVAILABLE', 'benefit']], { definition: addon, priority: 10 });
    const cards = await queryUnifiedPromotionHub(client, hubA, listParams('q=SYN-OVERLAP'), false, NOW);
    expect(cards.products.items).toHaveLength(1);
    expect(cards.products.items[0]).toMatchObject({ productId: 'OVERLAP', promoCount: 15, campaigns: [
      { id: 'qualifier', participation: { roles: ['main'], identities: [{ variantId: 'exact-variant', catalogNumber: 'SYN-BOX' }] } },
    ] });
    const expanded = await queryUnifiedPromotionHub(client, hubA, listParams('view=promos&productId=OVERLAP'), false, NOW);
    expect(expanded.promotions.total).toBe(15);
    expect(expanded.promotions.items.filter(({ participation }) => participation?.roles.includes('benefit'))).toHaveLength(14);
    expect((await queryUnifiedPromotionHub(client, hubA, listParams('view=promos&productId=OVERLAP&variantId='), false, NOW)).promotions.total).toBe(14);
    const ordered = await queryUnifiedPromotionHub(client, hubA, listParams(), false, NOW);
    expect(ordered.products.items.map(({ productId }) => productId)).toEqual(['OVERLAP', 'COUNTER', 'UNAVAILABLE']);
  });

  it('keeps the exact searched variant and its own role when older package options fill the preview', async () => {
    product('PACKAGE');
    for (const suffix of ['A', 'B', 'C', 'D']) {
      db.prepare('INSERT INTO ProductVariant VALUES (?,?,?,?,?,?,?,?)').run(suffix, 'PACKAGE', `SYN-PACK-${suffix}`, '20个', '盒', 20, 28, null);
    }
    rule('package-options', [['PACKAGE', 'main', 'A'], ['PACKAGE', 'main', 'B'], ['PACKAGE', 'main', 'C'],
      ['PACKAGE', 'benefit', 'D']], { definition: addon });
    const result = await queryUnifiedPromotionHub(client, hubA, listParams('view=products&q=syn-pack-d'), false, NOW);
    expect(result.products.items[0]).toMatchObject({ catalogNumber: 'SYN-PACK-D', variantId: 'D', campaigns: [{
      participation: { roles: ['main', 'benefit'], totalIdentities: 4, identities: [
        { catalogNumber: 'SYN-PACK-D', variantId: 'D', roles: ['benefit'] },
        { variantId: 'A' }, { variantId: 'B' },
      ] },
    }] });
  });

  it('bounds both drawer sides and previews and searches the full binding set', async () => {
    const links: Array<[string, string]> = [];
    db.transaction(() => {
      for (let i = 0; i < 278; i++) { const id = `M-${i.toString().padStart(3, '0')}`; product(id); links.push([id, 'main']); }
      for (let i = 0; i < 124; i++) { const id = `G-${i.toString().padStart(3, '0')}`; product(id); links.push([id, 'benefit']); }
      rule('synthetic-large', links, { definition: addon });
    })();
    const summary = await getUnifiedPromotionHubSummary(client, hubA, NOW);
    expect(summary).toMatchObject({ promotions: 1, products: 402 });
    const detail = await getUnifiedPromotionHubDetail(client, hubA, 'synthetic-large', detailParams('pageSize=900&mainPage=6&benefitPage=3'), false, NOW);
    expect(detail?.main).toMatchObject({ total: 278, pageSize: 48 });
    expect(detail?.main.items).toHaveLength(38);
    expect(detail?.benefit.items).toHaveLength(28);
    expect(detail?.campaign.mainPreview).toHaveLength(3);
    expect(detail?.campaign.benefitPreview).toHaveLength(3);
    const exact = await getUnifiedPromotionHubDetail(client, hubA, 'synthetic-large', detailParams('skuQ=SYN-M-277'), false, NOW);
    expect(exact?.main.items.map(({ catalogNumber }) => catalogNumber)).toEqual(['SYN-M-277']);
    expect(exact?.benefit.total).toBe(0);
    const products = await queryUnifiedPromotionHubProducts(client, hubA, { ...listParams(), pageSize: 300 }, false, NOW);
    expect(products.items).toHaveLength(48);
    expect(products.total).toBe(402);
  });

  it('materializes the scoped binding queries before reusing them on a large unrelated catalogue', async () => {
    db.exec(`WITH RECURSIVE row(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM row WHERE i < 30000)
      INSERT INTO Product (id,catalogNumber,name,brand,inStock,stockQuantity,hazardous,pricingMode,price)
      SELECT 'unrelated-' || i, 'SYN-UNRELATED-' || i, 'Other product', 'BrandA', 1, 10, 0, 'fixed', 5 FROM row`);
    product('ONLY');
    rule('registered', [['ONLY', 'benefit']]);
    const queries: Prisma.Sql[] = [];
    const traced = { $queryRaw: ((statement: Prisma.Sql) => {
      queries.push(statement);
      return client.$queryRaw(statement);
    }) as typeof client.$queryRaw };
    expect((await queryUnifiedPromotionHub(traced, hubA, listParams('pageSize=48'), false, NOW)).products.total).toBe(1);
    const explain = queries.flatMap((statement) => db.prepare(`EXPLAIN QUERY PLAN ${statement.sql}`).all(...statement.values)) as { detail: string }[];
    for (const name of ['rules', 'bindings', 'matched_rules', 'matching_products']) {
      expect(explain.some(({ detail }) => detail.endsWith(`MATERIALIZE ${name}`))).toBe(true);
    }
  });

  it('uses stock accounts and no raw prices, pricing default-discount and promo SKUs while protecting inquiry and gated items', async () => {
    db.prepare('INSERT INTO Brand (id, name, isActive, defaultDiscountRate, supplierQuoteRequiredAbove) VALUES (?, ?, ?, ?, ?)')
      .run('brand-default', 'BrandB', 1, 0.8, null);
    db.prepare('INSERT INTO Brand (id, name, isActive, defaultDiscountRate, supplierQuoteRequiredAbove) VALUES (?, ?, ?, ?, ?)')
      .run('brand-gated', 'BrandGated', 1, 0.8, 40);
    db.prepare('INSERT INTO Brand (id, name, isActive, defaultDiscountRate, supplierQuoteRequiredAbove) VALUES (?, ?, ?, ?, ?)')
      .run('brand-inactive', 'BrandInactive', 0, 0.8, null);
    product('PLAIN', { stock: 12 });
    product('POLICY', { brand: 'BrandB', brandRecordId: 'brand-default', price: 0, originalPrice: 50 });
    product('LEGACY-BRAND', { brand: 'BrandB', price: 0, originalPrice: 50 });
    product('PROMO-POLICY', { brand: 'BrandB', brandRecordId: 'brand-default', price: 0, originalPrice: 50, promotionalPrice: 30 });
    product('UNPRICED-POLICY', { brand: 'BrandB', brandRecordId: 'brand-default', price: 0, originalPrice: 0 });
    product('GATED', { brand: 'BrandGated', brandRecordId: 'brand-gated', price: 40, originalPrice: 50 });
    product('INACTIVE', { brand: 'BrandInactive', brandRecordId: 'brand-inactive', price: 40, originalPrice: 50 });
    product('INQUIRY', { pricingMode: 'inquiry' });
    db.prepare('INSERT INTO InventoryAccount VALUES (?,?,?,?)').run('account', 'PLAIN', null, 0);
    db.prepare('INSERT INTO ProductVariant VALUES (?,?,?,?,?,?,?,?)').run('plain-variant', 'PLAIN', 'SYN-VARIANT', '2mL', '盒', 17.23, 28, null);
    db.prepare('INSERT INTO ProductVariant VALUES (?,?,?,?,?,?,?,?)').run('fallback-variant', 'PLAIN', 'SYN-FALLBACK', '3mL', '盒', 18.12, 32, null);
    db.prepare('INSERT INTO InventoryAccount VALUES (?,?,?,?)').run('variant-stock', 'PLAIN', 'plain-variant', 7);
    rule('visible', [['PLAIN', 'main'], ['PLAIN', 'main', 'plain-variant'], ['PLAIN', 'main', 'fallback-variant'],
      ['POLICY', 'benefit'], ['INQUIRY', 'benefit'], ['LEGACY-BRAND', 'benefit'],
      ['PROMO-POLICY', 'benefit'], ['UNPRICED-POLICY', 'benefit'], ['GATED', 'benefit'], ['INACTIVE', 'benefit']], { definition: addon });
    const visitor = await getUnifiedPromotionHubDetail(client, hubA, 'visible', detailParams(), false, NOW);
    const member = await getUnifiedPromotionHubDetail(client, hubA, 'visible', detailParams(), true, NOW);
    expect(visitor?.main.items.find(({ variantId }) => variantId === null)).toMatchObject({ inStock: false, canAdd: false });
    expect(visitor?.main.items.find(({ variantId }) => variantId === 'plain-variant')).toMatchObject({
      inStock: true,
      displayPrice: { salePrice: 28, showGuestDiscount: false, isPromo: false, hasPrice: true },
    });
    expect(visitor?.main.items.find(({ variantId }) => variantId === 'fallback-variant')).toMatchObject({
      inStock: false,
      displayPrice: { salePrice: 32, showGuestDiscount: false, isPromo: false, hasPrice: true },
    });
    expect(member?.main.items.find(({ variantId }) => variantId === 'plain-variant')?.displayPrice).toMatchObject({ salePrice: 17.23 });
    for (const result of [visitor, member]) {
      expect(result?.benefit.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ productId: 'POLICY', requiresInquiry: false, canAdd: true,
          displayPrice: expect.objectContaining({ salePrice: 40, strikethroughPrice: 50, isPromo: false, hasPrice: true }) }),
        expect.objectContaining({ productId: 'LEGACY-BRAND', requiresInquiry: false, canAdd: true,
          displayPrice: expect.objectContaining({ salePrice: 40, strikethroughPrice: 50, isPromo: false, hasPrice: true }) }),
        expect.objectContaining({ productId: 'PROMO-POLICY', requiresInquiry: false, canAdd: true,
          displayPrice: expect.objectContaining({ salePrice: 30, strikethroughPrice: 50, isPromo: true, hasPrice: true }) }),
        expect.objectContaining({ productId: 'UNPRICED-POLICY', displayPrice: null, requiresInquiry: true, canAdd: false }),
        expect.objectContaining({ productId: 'GATED', displayPrice: null, requiresInquiry: true, canAdd: false }),
        expect.objectContaining({ productId: 'INACTIVE', displayPrice: null, requiresInquiry: true, canAdd: false }),
        expect.objectContaining({ productId: 'INQUIRY', displayPrice: null, requiresInquiry: true, canAdd: false }),
      ]));
      for (const sku of [...result!.main.items, ...result!.benefit.items]) {
        expect(sku).not.toHaveProperty('price');
        expect(sku).not.toHaveProperty('originalPrice');
        expect(sku).not.toHaveProperty('protectedPricing');
        expect(sku).not.toHaveProperty('brandPolicyId');
        expect(sku).not.toHaveProperty('brandDefaultDiscountRate');
      }
    }
    const request = new Request('https://example.test/api/promotions/hub/visible?hub=synthetic-a');
    const params = { params: Promise.resolve({ id: 'visible' }) };
    const price = (result: typeof member) => result!.main.items.find(({ variantId }) => variantId === 'plain-variant')?.displayPrice;
    expect(price(await (await getDetail(request, params)).json())).toMatchObject({
      salePrice: 28,
      showGuestDiscount: false,
      isPromo: false,
      hasPrice: true,
    });
    db.prepare('INSERT INTO User VALUES (?, ?, ?, ?, ?)').run('formal-viewer', 'approved', 0, 0, 0);
    mock.auth.mockResolvedValue({ user: { id: 'formal-viewer' } });
    expect(price(await (await getDetail(request, params)).json())).toMatchObject({ salePrice: 17.23 });
  });

  it('returns 404 without a registered namespace and reads each configured route without public caching', async () => {
    product('A'); product('B', { brand: 'BrandB' });
    rule('one', [['A', 'benefit']]); rule('two', [['B', 'benefit']]);
    const request = (query: string) => new Request(`https://example.test/api/promotions/hub?${query}`);
    const id = (id: string) => ({ params: Promise.resolve({ id }) });
    expect((await getList(request('brand=BrandA'))).status).toBe(404);
    expect((await getList(request('hub=unknown&brand=BrandA'))).status).toBe(404);
    expect(mock.auth).not.toHaveBeenCalled();
    const a = await getList(request('hub=synthetic-a'));
    expect(a.status).toBe(200);
    expect(a.headers.get('Cache-Control')).toBe('private, no-store');
    expect((await a.json()).promotions.items.map(({ id }: { id: string }) => id)).toEqual(['one']);
    expect((await getDetail(request('hub=synthetic-a'), id('two'))).status).toBe(404);
    const b = await getDetail(request('hub=synthetic-b'), id('two'));
    expect(b.status).toBe(200);
    expect(b.headers.get('Cache-Control')).toBe('private, no-store');
    mock.hubs.splice(0);
    expect((await getDetail(request('hub=synthetic-b'), id('two'))).status).toBe(404);
    const registry = await vi.importActual<typeof import('@/lib/unified-promotion-hub-registry')>('@/lib/unified-promotion-hub-registry');
    expect(registry.PROMOTION_HUBS).toEqual([]);
  });

  it('ranks in-stock campaigns first and counts a combined-role product once', async () => {
    product('IN-STOCK'); product('OUT', { stock: 0 });
    const same: PromotionDefinition = { ...direct, template: 'same-sku-gift', freeQuantity: 1,
      groups: [{ key: 'same', role: 'qualifier-and-benefit', quantity: 2, unit: '盒' }] };
    rule('first-in-priority', [['OUT', 'benefit']], { priority: 100 });
    rule('available-combined', [['IN-STOCK', 'same']], { definition: same });
    const promos = await queryUnifiedPromotionHubPromos(client, hubA, listParams(), false, NOW);
    expect(promos.items.map(({ id, inStock }) => [id, inStock])).toEqual([['available-combined', true], ['first-in-priority', false]]);
    const scoped = await queryUnifiedPromotionHub(client, hubA, listParams('type=same-sku-1yuan'), false, NOW);
    expect(scoped.summary.sameSkuOneYuan).toBe(1);
    expect(scoped.products.items).toMatchObject([{ promoCount: 1, campaigns: [{ participation: { roles: ['main', 'benefit'] } }] }]);
  });

  it('maps all four domains using category precedence and rejects unrecognized query options', () => {
    expect(mapCategoryToHubDomain('仪器设备', '过滤并不适用')).toBe('equipment');
    expect(mapCategoryToHubDomain('化学试剂', '过滤耗材')).toBe('reagents');
    expect(mapCategoryToHubDomain(null, '过滤耗材')).toBe('culture');
    expect(mapCategoryToHubDomain(null, null)).toBe('pipette');
    expect(listParams('domain=private%27&type=broken&pageSize=80&page=-2')).toMatchObject({ domain: '', type: '', page: 1, pageSize: 48 });
  });

  it('uses secure category artwork for blocked campaign, preview and direct-add image sources', async () => {
    product('SYNTH-IMAGE', { category: '化学试剂' });
    db.prepare('UPDATE Product SET imageUrl = ? WHERE id = ?').run('http://images.example.invalid/item.png', 'SYNTH-IMAGE');
    const same: PromotionDefinition = { ...direct, template: 'same-sku-gift', freeQuantity: 1,
      groups: [{ key: 'same', role: 'qualifier-and-benefit', quantity: 2, unit: '瓶' }] };
    rule('SYNTH-IMAGE-OFFER', [['SYNTH-IMAGE', 'same']], { definition: same });
    const result = await queryUnifiedPromotionHub(client, hubA, listParams('view=promos&spotlight=1'), false, NOW);
    const card = result.promotions.items[0];
    expect(card.imageUrl).toBe('/images/categories/chemical-reagents-v2.webp');
    expect(card.mainPreview[0]?.imageUrl).toBe(card.imageUrl);
    expect(card.directAdd?.product.imageUrl).toBe(card.imageUrl);
    expect(JSON.stringify(result)).not.toContain('http://');
  });

  it('keeps spotlight pure same-sku-1yuan with image and directAdd metadata, and diversifies domain recommendations', async () => {
    product('IMG-SERUM', { category: '化学试剂' });
    product('IMG-PCR', { category: '化学试剂' });
    product('IMG-MATRIGEL', { category: '化学试剂' });
    product('ONE-YUAN', { category: '化学试剂' });
    db.prepare('UPDATE Product SET name = ?, imageUrl = ? WHERE id = ?').run('特级胎牛血清', '/uploads/serum.jpg', 'IMG-SERUM');
    db.prepare('UPDATE Product SET name = ?, imageUrl = ? WHERE id = ?').run('2x Taq PCR Mix', '/uploads/pcr.jpg', 'IMG-PCR');
    db.prepare('UPDATE Product SET name = ?, imageUrl = ? WHERE id = ?').run('基质胶', '/uploads/matrigel.jpg', 'IMG-MATRIGEL');
    db.prepare('UPDATE Product SET name = ?, imageUrl = ? WHERE id = ?').run('柠檬酸修复液', '/uploads/one.jpg', 'ONE-YUAN');
    const same: PromotionDefinition = { ...direct, template: 'same-sku-gift', freeQuantity: 1,
      groups: [{ key: 'same', role: 'qualifier-and-benefit', quantity: 2, unit: '瓶' }] };
    rule('r-1y', [['ONE-YUAN', 'same']], { definition: same });
    rule('r-serum', [['IMG-SERUM', 'main'], ['IMG-SERUM', 'benefit']], { definition: addon });
    rule('r-serum-dup', [['IMG-SERUM', 'main'], ['IMG-SERUM', 'benefit']], { definition: addon });
    rule('r-pcr', [['IMG-PCR', 'main'], ['IMG-PCR', 'benefit']], { definition: addon });
    rule('r-matrigel', [['IMG-MATRIGEL', 'main'], ['IMG-MATRIGEL', 'benefit']], { definition: addon });

    const spot = await queryUnifiedPromotionHub(client, hubA, listParams('view=promos&spotlight=1&pageSize=24'), false, NOW);
    expect(spot.promotions.items.map(({ id }) => id)).toEqual(['r-1y']);
    expect(spot.promotions.items[0]).toMatchObject({
      imageUrl: '/uploads/one.jpg',
      directAdd: { quantity: 2, product: { productId: 'ONE-YUAN', catalogNumber: 'SYN-ONE-YUAN', canAdd: true } },
    });
    expect(spot.promotions.items[0]?.directAdd?.product).not.toHaveProperty('price');

    const recs = await queryUnifiedPromotionHub(client, hubA, listParams('view=promos&domain=reagents&facets=1'), false, NOW);
    const recIds = recs.recommended.map(({ id }) => id);
    expect(recIds).toHaveLength(3);
    expect(recIds).not.toContain('r-1y');
    expect(new Set(recs.recommended.map(({ mainPreview }) => mainPreview[0]?.catalogNumber)).size).toBe(3);
    expect(recs.recommended.every((card) => !card.theme)).toBe(true);
  });
});
