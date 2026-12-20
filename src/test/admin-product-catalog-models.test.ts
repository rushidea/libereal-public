import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/product-filter-cache', () => ({ invalidateProductFilters: vi.fn() }));

import { auth } from '@/lib/auth';
import { brandDescriptions } from '@/data/brands';
import { parseExplicitStockQuantity, stockQuantityFromInput } from '@/lib/admin-product-stock';
import { GET as listProducts, PATCH as batchProducts, POST as createProduct, PUT as updateProduct } from '@/app/api/admin/products/route';
import { DELETE as deleteProduct, GET as getProduct, POST as restoreProduct } from '@/app/api/admin/products/[id]/route';
import { createProductInput } from '@/app/api/admin/products/catalog-input';
import { GET as getCatalogMeta } from '@/app/api/admin/products/meta/route';
import { POST as importProducts } from '@/app/api/admin/products/import/route';
import { ProductSearchService } from '@/lib/product-search';
import { prisma } from '@/lib/prisma';
import { assertVariantCheckoutStock, decideFulfillment } from '@/lib/inventory';
import { verifyAndPriceItems } from '@/lib/pricing';
import { getSearchIndexVersion } from '@/lib/product-search-index-version';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

const authMock = auth as unknown as Mock;

function seedProduct() {
  getTestDb().prepare(`
    INSERT INTO Product (
      id, catalogNumber, name, brand, price, originalPrice, category, subcategory,
      target, host, applications, reactivity, inStock, promotion, hazardous,
      pmids, stockQuantity, createdAt, updatedAt
    ) VALUES (
      'product_1', 'CAT-1', '原产品', '原品牌', 100, 120, '一抗', 'WB抗体',
      'AKT1', 'Rabbit', '["WB"]', '["Human"]', 1, 0, 0,
      '[]', -1, datetime('now'), datetime('now')
    )
  `).run();
}

function patchRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/products', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'product_1', ...body }),
  });
}

function deleteRequest(id = 'product_1') {
  return new NextRequest(`http://localhost/api/admin/products/${id}`, { method: 'DELETE' });
}

function productRow() {
  return getTestDb().prepare(`
    SELECT stockQuantity, inStock, pmids, cofaUrl, storageTemp, type, lotNumber, deletedAt
    FROM Product WHERE id = 'product_1'
  `).get() as {
    stockQuantity: number;
    inStock: number;
    pmids: string;
    cofaUrl: string | null;
    storageTemp: string | null;
    type: string | null;
    lotNumber: string | null;
    deletedAt: string | null;
  };
}

function seedStoredDetails() {
  getTestDb().prepare(`
    UPDATE Product
    SET pmids = ?, stockQuantity = 8, inStock = 1, cofaUrl = ?, storageTemp = ?, type = ?, lotNumber = ?
    WHERE id = 'product_1'
  `).run('["12345678"]', 'https://example.test/existing-coa.pdf', '-20°C', '单克隆抗体', 'LOT-9');
}

function updateRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/products', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 'product_1',
      catalogNumber: 'CAT-1',
      name: 'AKT1 Antibody',
      brand: 'SynBio',
      category: '一抗',
      subcategory: 'WB抗体',
      target: 'AKT1',
      host: 'Rabbit',
      cloneNumber: 'D9E',
      purity: 'Affinity purified',
      concentration: '1 mg/mL',
      applications: ['WB', 'IHC'],
      reactivity: ['Human', 'Mouse'],
      price: 150,
      originalPrice: 180,
      promotionalPrice: 140,
      costPrice: 90,
      promotion: true,
      hazardous: false,
      inStock: true,
      cofaUrl: 'https://example.test/coa.pdf',
      sdsUrl: 'https://example.test/sds.pdf',
      ...body,
    }),
  });
}

describe('admin product catalog models', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedProduct();
    authMock.mockResolvedValue({ user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-1' } });
  });

  it('records taxonomy, generated attributes, documents and changed prices', async () => {
    const response = await updateProduct(updateRequest({}));
    expect(response.status).toBe(200);

    const db = getTestDb();
    const product = db.prepare(`
      SELECT brandRecordId, categoryRecordId, subcategoryRecordId FROM Product WHERE id = 'product_1'
    `).get() as { brandRecordId: string; categoryRecordId: string; subcategoryRecordId: string };
    expect(product.brandRecordId).toMatch(/^brand:/);
    expect(product.categoryRecordId).toMatch(/^category:/);
    expect(product.subcategoryRecordId).toMatch(/^subcategory:/);

    const attributes = db.prepare(`SELECT key, value FROM ProductAttribute WHERE productId = ? ORDER BY sortOrder`)
      .all('product_1') as Array<{ key: string; value: string }>;
    expect(attributes).toEqual(expect.arrayContaining([
      { key: 'target', value: 'AKT1' },
      { key: 'application', value: 'IHC' },
      { key: 'reactivity', value: 'Mouse' },
    ]));

    const documents = db.prepare(`SELECT type, url FROM ProductDocument WHERE productId = ? ORDER BY sortOrder`)
      .all('product_1') as Array<{ type: string; url: string }>;
    expect(documents.map((document) => document.type)).toEqual(['coa', 'sds']);

    const prices = db.prepare(`SELECT kind, amount, createdBy FROM ProductPrice WHERE productId = ? ORDER BY kind`)
      .all('product_1') as Array<{ kind: string; amount: number; createdBy: string }>;
    expect(prices).toHaveLength(3);
    expect(prices).toContainEqual({ kind: 'list', amount: 150, createdBy: 'admin_test_id' });
    expect(db.prepare('SELECT promotionalPrice, promotion FROM Product WHERE id = ?').get('product_1')).toEqual({ promotionalPrice: null, promotion: 0 });
  });

  it('creates and updates product variants', async () => {
    const created = await updateProduct(updateRequest({
      variants: [
        { catalogNumber: 'CAT-1-50', spec: '50 µL', price: 120 },
        { catalogNumber: 'CAT-1-100', spec: '100 µL', price: 200, originalPrice: 220 },
      ],
    }));
    expect(created.status).toBe(200);
    const first = getTestDb().prepare('SELECT id FROM ProductVariant WHERE catalogNumber = ?').get('CAT-1-50') as { id: string };

    const updated = await updateProduct(updateRequest({
      variants: [{ id: first.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
      removedVariantIds: [],
    }));
    expect(updated.status).toBe(200);
    expect(getTestDb().prepare('SELECT catalogNumber, price FROM ProductVariant WHERE id = ?').get(first.id)).toEqual({ catalogNumber: 'CAT-1-50', price: 125 });
    expect(getTestDb().prepare('SELECT variantId, amount FROM ProductPrice WHERE variantId = ? ORDER BY amount').all(first.id)).toEqual([
      { variantId: first.id, amount: 120 }, { variantId: first.id, amount: 125 },
    ]);
  });

  function request(method: string, data: unknown, suffix = '') {
    return new NextRequest(`http://localhost/api/admin/products${suffix}`, { method, body: JSON.stringify(data) });
  }

  const imageDraft = {
    catalogNumber: 'FIXTURE-IMAGE', name: 'Synthetic product', brand: 'Synthetic imaging brand', category: '一抗', price: 24,
  };

  it.each([
    'http://images.example.invalid/item.png',
    'javascript:void(0)',
    '/\t/images.example.invalid/item.png',
    '/\\images.example.invalid/item.png',
    '\r/images/item.png',
    '/images/item.png\n',
    '/images/item\u007f.png',
    '\t',
  ])('rejects invalid primary and gallery URLs in create, update and import: %j', async (url) => {
    for (const [field, fields] of [
      ['imageUrl', { imageUrl: url }],
      ['images.0.url', { images: [{ url }] }],
    ] as const) {
      const created = await createProduct(request('POST', { ...imageDraft, ...fields }));
      const updated = await updateProduct(patchRequest(fields));
      const imported = await importProducts(request('POST', { action: 'import', drafts: [{ ...imageDraft, ...fields }] }, '/import'));
      expect([created.status, updated.status, imported.status]).toEqual([400, 400, 400]);
      await expect(created.json()).resolves.toEqual({ error: `请检查字段 ${field} 的值。` });
      await expect(updated.json()).resolves.toEqual({ error: `请检查字段 ${field} 的值。` });
      await expect(imported.json()).resolves.toEqual({ error: `请检查字段 drafts.0.${field} 的值。` });
    }
    expect(await prisma.product.count()).toBe(1);
    expect(await prisma.product.findUniqueOrThrow({ where: { id: 'product_1' } })).toHaveProperty('imageUrl', null);
    expect(await prisma.productImage.count()).toBe(0);
  });

  it('accepts valid primary image URLs and supports clearing them', async () => {
    const imageUrl = 'https://images.example.invalid/item.png';
    const created = await createProduct(request('POST', { ...imageDraft, imageUrl: ` ${imageUrl} ` }));
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toMatchObject({ product: { imageUrl } });

    for (const cleared of ['', null]) {
      expect((await updateProduct(patchRequest({ imageUrl }))).status).toBe(200);
      expect((await updateProduct(patchRequest({ imageUrl: cleared }))).status).toBe(200);
      expect(await prisma.product.findUniqueOrThrow({ where: { id: 'product_1' } })).toHaveProperty('imageUrl', null);
    }
  });

  it('limits gallery size, captions and raw application text', () => {
    const image = { url: '/images/fixture.png', caption: 'c'.repeat(1000), applicationRaw: 'a'.repeat(100) };
    const images = Array.from({ length: 50 }, (_, index) => ({ ...image, url: `/images/fixture-${index}.png` }));
    expect(createProductInput.safeParse({ ...imageDraft, images }).success).toBe(true);
    expect(createProductInput.safeParse({ ...imageDraft, images: [...images, image] }).success).toBe(false);
    expect(createProductInput.safeParse({ ...imageDraft, images: [{ ...image, caption: `${image.caption}x` }] }).success).toBe(false);
    expect(createProductInput.safeParse({ ...imageDraft, images: [{ ...image, applicationRaw: `${image.applicationRaw}x` }] }).success).toBe(false);
  });

  it('creates a draft and its packages with initial prices and rejects occupied catalog numbers', async () => {
    const draft = {
      catalogNumber: 'NEW-1', name: '合成商品', brand: '新品牌', price: 24, originalPrice: 30, costPrice: 12,
      isListed: false, hazardous: true, promotionalPrice: 1, promotion: true,
      variants: [{ catalogNumber: 'NEW-1-B', spec: '一盒', price: 48, promotionalPrice: 2, isActive: false }],
    };
    expect((await createProduct(request('POST', { ...draft, price: -1 }))).status).toBe(400);
    const before = await getSearchIndexVersion();
    const created = await createProduct(request('POST', draft));
    expect(created.status).toBe(201);
    const { product } = await created.json();
    expect(product).toMatchObject({
      isListed: false, hazardous: true, inStock: false, stockQuantity: 0, promotion: false, promotionalPrice: null,
      variants: [{ isActive: false, promotionalPrice: null }],
    });
    expect(await getSearchIndexVersion()).not.toBe(before);
    const db = getTestDb();
    expect(db.prepare('SELECT kind, amount, variantId FROM ProductPrice WHERE productId = ?').all(product.id)).toEqual(expect.arrayContaining([
      { kind: 'list', amount: 24, variantId: null }, { kind: 'list', amount: 48, variantId: product.variants[0].id },
    ]));
    expect(db.prepare('SELECT COUNT(*) AS count FROM AuditLog WHERE action = ? AND targetId = ?').get('product.create', product.id)).toEqual({ count: 1 });
    expect((await deleteProduct(deleteRequest(product.id), { params: Promise.resolve({ id: product.id }) })).status).toBe(200);
    const duplicate = await createProduct(request('POST', draft));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ error: expect.stringContaining('该品牌下货号已存在，或位于回收站中') });
    const conflict = await restoreProduct(request('POST', { catalogNumber: 'CAT-1' }, `/${product.id}`), { params: Promise.resolve({ id: product.id }) });
    expect(conflict.status).toBe(200); // A different brand can use this catalog number.
    expect(db.prepare('SELECT catalogNumber, isListed, deletedAt FROM Product WHERE id = ?').get(product.id)).toEqual({ catalogNumber: 'CAT-1', isListed: 0, deletedAt: null });
  });

  it('filters and pages the catalog, and returns catalog metadata and promotion and stock summaries', async () => {
    const db = getTestDb();
    db.prepare(`UPDATE Product SET isListed = 0, hazardous = 1, originalPrice = NULL, pricingMode = 'inquiry', casNumber = 'TEST-CAS' WHERE id = 'product_1'`).run();
    db.prepare(`INSERT INTO Product (id, catalogNumber, name, brand, price, deletedAt, updatedAt) VALUES
      ('listed', 'CAT-2', '合成 2', '另一品牌', 10, NULL, datetime('now')),
      ('trash', 'CAT-3', '合成 3', '仅回收站品牌', 20, datetime('now'), datetime('now'))`).run();
    db.prepare(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, isActive) VALUES
      ('var-a', 'product_1', 'SPECIAL-123', '小包装', 11, 0), ('var-b', 'product_1', 'OTHER-1', '大包装', 22, 1)`).run();
    db.prepare(`INSERT INTO InventoryAccount (id, productId, variantId, actualQuantity, availableQuantity, reservedQuantity, inboundQuantity, updatedAt) VALUES
      ('account-a', 'product_1', 'var-a', 7, 6, 1, 2, datetime('now')),
      ('account-b', 'product_1', 'var-b', 9, 7, 2, 0, datetime('now'))`).run();
    db.prepare(`INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, updatedAt) VALUES
      ('live', '生效活动', 'fixed_price', 5, 'active', datetime('now','-1 day'), datetime('now','+1 day'), datetime('now')),
      ('future', '排期活动', 'discount_rate', 0.8, 'active', datetime('now','+2 days'), datetime('now','+3 days'), datetime('now')),
      ('old', '历史活动', 'fixed_price', 5, 'active', datetime('now','-3 days'), datetime('now','-1 day'), datetime('now'))`).run();
    db.prepare(`INSERT INTO PromotionProduct (id, promotionId, productId, variantId) VALUES
      ('link-a', 'live', 'product_1', NULL), ('link-b', 'live', 'product_1', 'var-a'),
      ('link-c', 'future', 'product_1', 'var-b'), ('link-d', 'old', 'product_1', NULL)`).run();
    db.prepare(`INSERT INTO Brand (id, name, updatedAt) VALUES ('only-brand', '品牌表品牌', datetime('now'))`).run();
    const list = async (query: string) => (await listProducts(new NextRequest(`http://localhost/api/admin/products?${query}`))).json();
    const result = await list('search=SPECIAL-123&listing=unlisted&hazardous=true&hasVariants=true&pricingMode=inquiry&missing=originalPrice&category=一抗&subcategory=WB抗体&brand=原品牌');
    expect(result.pagination).toEqual({ page: 1, pageSize: 30, total: 1, totalPages: 1 });
    expect(result.stats).toMatchObject({ totalProducts: 2, listed: 1, unlisted: 1, hazardous: 1, missingOriginalPrice: 2, trash: 1 });
    expect(result.products[0]).toMatchObject({
      isListed: false, variantCount: 2, variantPriceRange: { min: 11, max: 22 },
      inventory: { source: 'accounts', actualQuantity: 16, availableQuantity: 13, reservedQuantity: 3, inboundQuantity: 2 },
      activePromotions: [{ id: 'future', state: 'scheduled', variantIds: ['var-b'] }, { id: 'live', state: 'active', includesProduct: true, variantIds: ['var-a'] }],
    });
    expect((await list('search=TEST-CAS')).pagination.total).toBe(1);
    expect((await list('listing=listed&hasVariants=false')).products[0]).toMatchObject({ id: 'listed', inventory: { source: 'legacy', availableQuantity: -1 } });
    expect((await list('listing=trash')).products.map((row: { id: string }) => row.id)).toEqual(['trash']);
    expect((await list('page=2&pageSize=1&sort=price-asc')).products.map((row: { id: string }) => row.id)).toEqual(['product_1']);
    expect((await list('page=999&pageSize=1000')).pagination).toMatchObject({ page: 999, pageSize: 100, total: 2 });

    const detail = await getProduct(new NextRequest('http://localhost/api/admin/products/product_1'), { params: Promise.resolve({ id: 'product_1' }) });
    expect(await detail.json()).toMatchObject({ product: {
      variants: [{ id: 'var-b', isActive: true }, { id: 'var-a', isActive: false }],
      promotions: [{ id: 'future' }, { id: 'live' }, { id: 'old', state: 'ended' }], inventoryAccounts: expect.arrayContaining([{ id: 'account-a', variantId: 'var-a', actualQuantity: 7, availableQuantity: 6, reservedQuantity: 1, inboundQuantity: 2, shippedQuantity: 0 }]),
    } });
    const meta = await (await getCatalogMeta()).json();
    expect(meta.brands).toEqual(expect.arrayContaining(['品牌表品牌', '另一品牌', ...Object.keys(brandDescriptions)]));
    expect(meta.brands).not.toContain('仅回收站品牌');
    expect(meta.categories).toEqual(expect.arrayContaining([expect.objectContaining({ name: '一抗', sub: expect.any(Array) })]));
  });

  it('applies independent batch actions and restores unlisted with a per-product audit trail', async () => {
    const db = getTestDb();
    const batch = (action: string, fields = {}) => batchProducts(request('PATCH', { action, ids: ['product_1', 'product_1'], ...fields }));
    for (const action of ['unlist', 'set_hazardous', 'list', 'clear_hazardous']) {
      expect(await (await batch(action)).json()).toMatchObject({ updatedCount: 1 });
    }
    expect(await (await batch('set_category', { category: '新分类', subcategory: '二级', type: '三级' })).json()).toMatchObject({ updatedCount: 1 });
    expect(await (await batch('soft_delete')).json()).toMatchObject({ updatedCount: 1 });
    expect(await (await batch('list')).json()).toMatchObject({ updatedCount: 0, skippedCount: 1 });
    expect(await (await batch('restore')).json()).toMatchObject({ updatedCount: 1 });
    expect(db.prepare('SELECT isListed, hazardous, deletedAt, category, subcategory, type FROM Product WHERE id = ?').get('product_1')).toEqual({
      isListed: 0, hazardous: 0, deletedAt: null, category: '新分类', subcategory: '二级', type: '三级',
    });
    expect(db.prepare('SELECT action FROM AuditLog WHERE targetId = ?').all('product_1')).toEqual(expect.arrayContaining([
      { action: 'product.updated' }, { action: 'product.deleted' }, { action: 'product.restored' },
    ]));
  });

  it('supports null clears, partial packages, and preserves historical fixed promotion fields', async () => {
    const { retained, removed } = await createTwoVariants();
    const db = getTestDb();
    db.prepare(`UPDATE Product SET molecularWeight = 60, isoelectricPoint = 7, minimumSalePrice = 9, promotionalPrice = 18, promotion = 1 WHERE id = 'product_1'`).run();
    db.prepare('UPDATE ProductVariant SET promotionalPrice = 20 WHERE id = ?').run(retained.id);
    db.prepare(`INSERT INTO InventoryAccount (id, productId, variantId, updatedAt) VALUES ('protected', 'product_1', ?, datetime('now'))`).run(retained.id);
    const response = await updateProduct(patchRequest({
      originalPrice: null, costPrice: null, minimumSalePrice: null, molecularWeight: null, isoelectricPoint: null,
      promotionalPrice: 99, promotion: false, variants: [{ id: retained.id, isActive: false, promotionalPrice: null }], removedVariantIds: [],
      subBrand: '子品牌', salesUnit: '瓶', speciesPredicted: 'Mouse', imageUrl: '/sample.png', filterTags: ['sample'],
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ product: {
      originalPrice: null, costPrice: null, minimumSalePrice: null, molecularWeight: null, isoelectricPoint: null,
      promotion: true, promotionalPrice: 18, subBrand: '子品牌', salesUnit: '瓶', speciesPredicted: 'Mouse', imageUrl: '/sample.png', filterTags: ['sample'],
      variants: expect.arrayContaining([
        expect.objectContaining({ id: retained.id, isActive: false, promotionalPrice: 20 }),
        expect.objectContaining({ id: removed.id }),
      ]),
    } });
    expect(db.prepare('SELECT COUNT(*) AS count FROM InventoryAccount WHERE variantId = ?').get(retained.id)).toEqual({ count: 1 });
    expect(db.prepare('SELECT action FROM AuditLog WHERE targetId = ?').all('product_1')).toEqual(expect.arrayContaining([{ action: 'product.updated' }, { action: 'product.price_changed' }]));
  });

  it('previews classification and imports four prices with explicit listing and independent package history', async () => {
    const draft = {
      catalogNumber: 'IMPORT-1', name: 'Synthetic Rabbit Monoclonal Antibody', brand: 'Import brand',
      price: 54, originalPrice: 60, costPrice: 12, minimumSalePrice: 40, promotionalPrice: 1, promotion: true,
      variants: [{ catalogNumber: 'IMPORT-1-BOX', spec: '一盒', price: 80, originalPrice: 100, costPrice: 25, minimumSalePrice: 67, promotionalPrice: 1 }],
    };
    const preview = await importProducts(request('POST', { action: 'preview-classify', drafts: [draft] }, '/import'));
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ suggestions: [{ catalogNumber: 'IMPORT-1', category: '一抗', source: 'automatic' }] });
    const db = getTestDb();
    expect(db.prepare('SELECT COUNT(*) AS count FROM Product WHERE catalogNumber = ?').get('IMPORT-1')).toEqual({ count: 0 });
    const imported = await importProducts(request('POST', { action: 'import', drafts: [draft, draft] }, '/import'));
    expect(await imported.json()).toMatchObject({ result: { createdCount: 1, skippedCount: 1, failedCount: 0, isListed: false } });
    const product = db.prepare('SELECT id, isListed, inStock, stockQuantity, promotionalPrice, promotion, pricingMode FROM Product WHERE catalogNumber = ?').get('IMPORT-1') as { id: string };
    expect(product).toMatchObject({ isListed: 0, inStock: 0, stockQuantity: 0, promotionalPrice: null, promotion: 0, pricingMode: 'fixed' });
    const prices = db.prepare('SELECT variantId, kind, amount FROM ProductPrice WHERE productId = ? ORDER BY amount').all(product.id);
    expect(prices).toHaveLength(8);
    expect(prices).toContainEqual({ variantId: expect.any(String), kind: 'cost', amount: 25 });
    const listed = await importProducts(request('POST', { action: 'import', isListed: true, drafts: [{ ...draft, price: null, variants: [], catalogNumber: 'IMPORT-2' }] }, '/import'));
    expect(await listed.json()).toMatchObject({ result: { createdCount: 1, isListed: true } });
    expect(db.prepare('SELECT isListed, pricingMode, inStock FROM Product WHERE catalogNumber = ?').get('IMPORT-2')).toEqual({ isListed: 1, pricingMode: 'inquiry', inStock: 0 });
  });

  async function createTwoVariants() {
    // Model legacy packages that have no price records for the independent reference checks below.
    expect((await updateProduct(updateRequest({}))).status).toBe(200);
    const db = getTestDb();
    db.prepare(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES
      ('variant-50', 'product_1', 'CAT-1-50', '50 µL', 120), ('variant-100', 'product_1', 'CAT-1-100', '100 µL', 200)`).run();
    return { retained: { id: 'variant-50' }, removed: { id: 'variant-100' } };
  }

  async function expectRemovalBlocked(retainedId: string, removedId: string, reason: string, extras: string[] = []) {
    const updated = await updateProduct(updateRequest({
      name: '不应写回',
      variants: [{ id: retainedId, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
    }));
    expect(updated.status).toBe(409);
    const body = await updated.json() as { error?: string };
    expect(body.error).toContain('无法保存');
    expect(body.error).toContain('本次修改已全部取消');
    expect(body.error).toContain('CAT-1-100');
    expect(body.error).toContain(reason);
    expect(body.error).toContain('不能删除');
    for (const extra of extras) expect(body.error).toContain(extra);
    const db = getTestDb();
    expect(db.prepare('SELECT COUNT(*) AS count FROM ProductVariant WHERE id = ?').get(removedId)).toEqual({ count: 1 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM ProductVariant WHERE productId = ?').get('product_1')).toEqual({ count: 2 });
    expect((db.prepare('SELECT name FROM Product WHERE id = ?').get('product_1') as { name: string }).name).toBe('AKT1 Antibody');
    expect((db.prepare('SELECT price FROM ProductVariant WHERE id = ?').get(retainedId) as { price: number }).price).toBe(120);
  }

  it('rejects deleting a variant that still has inventory records', async () => {
    const { retained, removed } = await createTwoVariants();
    const db = getTestDb();
    db.prepare(`INSERT INTO "Order" (id, email, subtotal, total, status, createdAt, updatedAt) VALUES ('order_variant', 'buyer@test.com', 200, 200, 'confirmed', datetime('now'), datetime('now'))`).run();
    db.prepare(`INSERT INTO OrderItem (id, orderId, position, productId, catalogNumber, name, unitPrice, quantity, status, metadata, createdAt, updatedAt) VALUES ('order_item_variant', 'order_variant', 0, 'product_1', 'CAT-1-100', 'AKT1 Antibody', 200, 2, 'pending', ?, datetime('now'), datetime('now'))`)
      .run(JSON.stringify({ variantId: removed.id }));
    db.prepare(`INSERT INTO InventoryAccount (id, productId, variantId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt) VALUES ('inventory_variant', 'product_1', ?, 5, 3, 2, 0, 0, datetime('now'), datetime('now'))`)
      .run(removed.id);
    db.prepare(`INSERT INTO InventoryReservation (id, inventoryAccountId, orderId, orderItemId, quantity, fulfilledQuantity, status, createdAt, updatedAt) VALUES ('reservation_variant', 'inventory_variant', 'order_variant', 'order_item_variant', 2, 0, 'active', datetime('now'), datetime('now'))`).run();

    await expectRemovalBlocked(retained.id, removed.id, '库存记录');
    expect(db.prepare('SELECT COUNT(*) AS count FROM InventoryAccount WHERE id = ?').get('inventory_variant')).toEqual({ count: 1 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM InventoryReservation WHERE id = ?').get('reservation_variant')).toEqual({ count: 1 });
  });

  it('rejects deleting a variant that only has a zero-quantity inventory account', async () => {
    const { retained, removed } = await createTwoVariants();
    getTestDb().prepare(`INSERT INTO InventoryAccount (id, productId, variantId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt) VALUES ('inventory_zero', 'product_1', ?, 0, 0, 0, 0, 0, datetime('now'), datetime('now'))`)
      .run(removed.id);
    await expectRemovalBlocked(retained.id, removed.id, '库存记录');
  });

  it('rejects deleting a variant referenced by an order, inquiry, quote, or cart', async () => {
    const cases: Array<{ reason: string; seed: (removedId: string) => void }> = [
      {
        reason: '订单',
        seed: (removedId) => {
          const db = getTestDb();
          db.prepare(`INSERT INTO "Order" (id, email, subtotal, total, status, createdAt, updatedAt) VALUES ('order_ref', 'buyer@test.com', 200, 200, 'confirmed', datetime('now'), datetime('now'))`).run();
          db.prepare(`INSERT INTO OrderItem (id, orderId, position, productId, catalogNumber, name, unitPrice, quantity, metadata, createdAt, updatedAt) VALUES ('order_item_ref', 'order_ref', 0, 'product_1', 'CAT-1-100', 'AKT1 Antibody', 200, 1, ?, datetime('now'), datetime('now'))`)
            .run(JSON.stringify({ variantId: removedId, spec: '100 µL' }));
        },
      },
      {
        reason: '询价',
        seed: (removedId) => {
          const db = getTestDb();
          db.prepare(`INSERT INTO Inquiry (id, name, email, phone, institution, status, createdAt, operationLogs) VALUES ('inquiry_ref', '买家', 'buyer@test.com', '13800000000', '实验室', 'pending_quote', datetime('now'), '[]')`).run();
          db.prepare(`INSERT INTO InquiryItem (id, inquiryId, position, productId, catalogNumber, name, unitPrice, quantity, metadata, createdAt, updatedAt) VALUES ('inquiry_item_ref', 'inquiry_ref', 0, 'product_1', 'CAT-1-100', 'AKT1 Antibody', 200, 1, ?, datetime('now'), datetime('now'))`)
            .run(JSON.stringify({ variantId: removedId }));
        },
      },
      {
        reason: '报价',
        seed: (removedId) => {
          const db = getTestDb();
          db.prepare(`INSERT INTO Inquiry (id, name, email, phone, institution, status, createdAt, operationLogs) VALUES ('inquiry_quote', '买家', 'buyer@test.com', '13800000000', '实验室', 'quote_sent', datetime('now'), '[]')`).run();
          db.prepare(`INSERT INTO Quote (id, inquiryId, version, subtotal, status, createdAt, updatedAt) VALUES ('quote_ref', 'inquiry_quote', 1, 200, 'sent', datetime('now'), datetime('now'))`).run();
          db.prepare(`INSERT INTO QuoteItem (id, quoteId, position, productId, catalogNumber, name, unitPrice, quantity, lineTotal, metadata, createdAt, updatedAt) VALUES ('quote_item_ref', 'quote_ref', 0, 'product_1', 'CAT-1-100', 'AKT1 Antibody', 200, 1, 200, ?, datetime('now'), datetime('now'))`)
            .run(JSON.stringify({ variantId: removedId }));
        },
      },
      {
        reason: '购物车',
        seed: (removedId) => {
          const db = getTestDb();
          seedUser(db, { id: 'buyer_cart', email: 'cart@test.com' });
          db.prepare(`INSERT INTO Cart (id, userId, items, createdAt, updatedAt) VALUES ('cart_ref', 'buyer_cart', ?, datetime('now'), datetime('now'))`)
            .run(JSON.stringify([{ product: { id: 'product_1', variantId: removedId, catalogNumber: 'CAT-1-100', brand: 'SynBio' }, quantity: 1 }]));
        },
      },
      {
        reason: '购物车',
        seed: (removedId) => {
          const db = getTestDb();
          seedUser(db, { id: 'buyer_legacy_cart', email: 'legacy-cart@test.com' });
          db.prepare(`INSERT INTO Cart (id, userId, items, createdAt, updatedAt) VALUES ('cart_legacy', 'buyer_legacy_cart', ?, datetime('now'), datetime('now'))`)
            .run(JSON.stringify([{ product: { id: removedId, catalogNumber: 'CAT-1-100', brand: 'SynBio' }, quantity: 1 }]));
        },
      },
    ];

    for (const item of cases) {
      clearAllTables(getTestDb());
      seedAdmin(getTestDb());
      seedProduct();
      const { retained, removed } = await createTwoVariants();
      item.seed(removed.id);
      await expectRemovalBlocked(retained.id, removed.id, item.reason);
    }
  });

  it('still deletes an unreferenced variant when a referenced sibling is kept', async () => {
    const { retained, removed } = await createTwoVariants();
    const db = getTestDb();
    db.prepare(`INSERT INTO InventoryAccount (id, productId, variantId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt) VALUES ('inventory_kept', 'product_1', ?, 0, 0, 0, 0, 0, datetime('now'), datetime('now'))`)
      .run(retained.id);
    const updated = await updateProduct(updateRequest({
      variants: [{ id: retained.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
    }));
    expect(updated.status).toBe(200);
    expect(db.prepare('SELECT id FROM ProductVariant WHERE productId = ?').all('product_1')).toEqual([{ id: retained.id }]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM ProductVariant WHERE id = ?').get(removed.id)).toEqual({ count: 0 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM InventoryAccount WHERE id = ?').get('inventory_kept')).toEqual({ count: 1 });
  });

  it('does not treat a product-level inventory account or a partial id match as a variant reference', async () => {
    const { retained, removed } = await createTwoVariants();
    const db = getTestDb();
    db.prepare(`INSERT INTO InventoryAccount (id, productId, variantId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt) VALUES ('inventory_product', 'product_1', NULL, 8, 8, 0, 0, 0, datetime('now'), datetime('now'))`).run();
    db.prepare(`INSERT INTO "Order" (id, email, subtotal, total, status, createdAt, updatedAt) VALUES ('order_other', 'buyer@test.com', 200, 200, 'confirmed', datetime('now'), datetime('now'))`).run();
    db.prepare(`INSERT INTO OrderItem (id, orderId, position, productId, catalogNumber, name, unitPrice, quantity, metadata, createdAt, updatedAt) VALUES ('order_item_other', 'order_other', 0, 'product_1', 'CAT-1-100', 'AKT1 Antibody', 200, 1, ?, datetime('now'), datetime('now'))`)
      .run(JSON.stringify({ variantId: `${removed.id}-other`, note: removed.id }));

    const updated = await updateProduct(updateRequest({
      variants: [{ id: retained.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
    }));
    expect(updated.status).toBe(200);
    expect(db.prepare('SELECT id FROM ProductVariant WHERE productId = ?').all('product_1')).toEqual([{ id: retained.id }]);
  });

  function at(offsetMs: number) {
    return new Date(Date.now() + offsetMs).toISOString();
  }

  function seedVariantPromotion(input: {
    id: string;
    name: string;
    status: string;
    startsAt: string;
    endsAt: string;
    variantId: string | null;
  }) {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, priority, exclusive, updatedAt)
      VALUES (?, ?, 'fixed_price', 10, ?, ?, ?, 0, 1, ?)
    `).run(input.id, input.name, input.status, input.startsAt, input.endsAt, input.startsAt);
    db.prepare(`
      INSERT INTO PromotionProduct (id, promotionId, productId, variantId, groupKey)
      VALUES (?, ?, 'product_1', ?, 'main')
    `).run(`link_${input.id}`, input.id, input.variantId);
  }

  it('rejects deleting a variant that is still in an open promotion', async () => {
    const hour = 60 * 60 * 1000;
    const cases = [
      { id: 'promo_active', name: '金秋促销', status: 'active', startsAt: at(-hour), endsAt: at(hour) },
      { id: 'promo_upcoming', name: '开学季预告', status: 'active', startsAt: at(hour), endsAt: at(2 * hour) },
      { id: 'promo_draft', name: '草稿活动', status: 'draft', startsAt: at(hour), endsAt: at(2 * hour) },
      { id: 'promo_paused', name: '暂停中的活动', status: 'paused', startsAt: at(-hour), endsAt: at(hour) },
    ];

    for (const item of cases) {
      clearAllTables(getTestDb());
      seedAdmin(getTestDb());
      seedProduct();
      const { retained, removed } = await createTwoVariants();
      seedVariantPromotion({ ...item, variantId: removed.id });
      await expectRemovalBlocked(retained.id, removed.id, item.name, ['请先从促销中移除']);
      const db = getTestDb();
      expect(db.prepare('SELECT COUNT(*) AS count FROM PromotionProduct WHERE variantId = ?').get(removed.id)).toEqual({ count: 1 });
      expect(db.prepare('SELECT name FROM Promotion WHERE id = ?').get(item.id)).toEqual({ name: item.name });
    }
  });

  it('lists every open promotion and ignores an ended promotion on the same variant', async () => {
    const hour = 60 * 60 * 1000;
    const { retained, removed } = await createTwoVariants();
    seedVariantPromotion({
      id: 'promo_open', name: '金秋促销', status: 'active', startsAt: at(-hour), endsAt: at(hour), variantId: removed.id,
    });
    seedVariantPromotion({
      id: 'promo_next', name: '开学季预告', status: 'draft', startsAt: at(hour), endsAt: at(2 * hour), variantId: removed.id,
    });
    seedVariantPromotion({
      id: 'promo_closed', name: '暑期归档', status: 'ended', startsAt: at(-2 * hour), endsAt: at(hour), variantId: removed.id,
    });

    const updated = await updateProduct(updateRequest({
      name: '不应写回',
      variants: [{ id: retained.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
    }));
    expect(updated.status).toBe(409);
    const body = await updated.json() as { error?: string };
    expect(body.error).toContain('金秋促销');
    expect(body.error).toContain('开学季预告');
    expect(body.error).toContain('请先从这些促销中移除');
    expect(body.error).not.toContain('暑期归档');
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM PromotionProduct WHERE variantId = ?').get(removed.id)).toEqual({ count: 3 });
    expect((getTestDb().prepare('SELECT name FROM Product WHERE id = ?').get('product_1') as { name: string }).name).toBe('AKT1 Antibody');
  });

  it('still deletes a variant that only belongs to an ended promotion', async () => {
    const hour = 60 * 60 * 1000;
    const cases = [
      { id: 'promo_status_ended', name: '手工结束', status: 'ended', startsAt: at(-hour), endsAt: at(hour) },
      { id: 'promo_time_ended', name: '时间已过', status: 'active', startsAt: at(-2 * hour), endsAt: at(-hour) },
    ];

    for (const item of cases) {
      clearAllTables(getTestDb());
      seedAdmin(getTestDb());
      seedProduct();
      const { retained, removed } = await createTwoVariants();
      seedVariantPromotion({ ...item, variantId: removed.id });
      const updated = await updateProduct(updateRequest({
        name: '已改名称',
        variants: [{ id: retained.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
      }));
      expect(updated.status).toBe(200);
      const db = getTestDb();
      expect(db.prepare('SELECT id FROM ProductVariant WHERE productId = ?').all('product_1')).toEqual([{ id: retained.id }]);
      expect(db.prepare('SELECT name FROM Promotion WHERE id = ?').get(item.id)).toEqual({ name: item.name });
      expect(db.prepare('SELECT COUNT(*) AS count FROM PromotionProduct WHERE promotionId = ?').get(item.id)).toEqual({ count: 0 });
      expect((db.prepare('SELECT name FROM Product WHERE id = ?').get('product_1') as { name: string }).name).toBe('已改名称');
    }
  });

  it('does not treat a product-level promotion as a reason to keep a variant', async () => {
    const hour = 60 * 60 * 1000;
    const { retained, removed } = await createTwoVariants();
    seedVariantPromotion({
      id: 'promo_product', name: '全规格活动', status: 'active', startsAt: at(-hour), endsAt: at(hour), variantId: null,
    });
    const updated = await updateProduct(updateRequest({
      variants: [{ id: retained.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
    }));
    expect(updated.status).toBe(200);
    const db = getTestDb();
    expect(db.prepare('SELECT id FROM ProductVariant WHERE productId = ?').all('product_1')).toEqual([{ id: retained.id }]);
    expect(db.prepare('SELECT variantId FROM PromotionProduct WHERE promotionId = ?').get('promo_product')).toEqual({ variantId: null });
    expect(db.prepare('SELECT COUNT(*) AS count FROM ProductVariant WHERE id = ?').get(removed.id)).toEqual({ count: 0 });
  });

  it('still deletes an unenrolled variant when a sibling stays in an open promotion', async () => {
    const hour = 60 * 60 * 1000;
    const { retained, removed } = await createTwoVariants();
    seedVariantPromotion({
      id: 'promo_kept', name: '金秋促销', status: 'active', startsAt: at(-hour), endsAt: at(hour), variantId: retained.id,
    });
    const updated = await updateProduct(updateRequest({
      variants: [{ id: retained.id, catalogNumber: 'CAT-1-50', spec: '50 µL', price: 125 }],
    }));
    expect(updated.status).toBe(200);
    const db = getTestDb();
    expect(db.prepare('SELECT id FROM ProductVariant WHERE productId = ?').all('product_1')).toEqual([{ id: retained.id }]);
    expect(db.prepare('SELECT variantId FROM PromotionProduct WHERE id = ?').get('link_promo_kept')).toEqual({ variantId: retained.id });
    expect(db.prepare('SELECT COUNT(*) AS count FROM ProductVariant WHERE id = ?').get(removed.id)).toEqual({ count: 0 });
  });

  it('returns a cleared price in history once, distinct from zero and unchanged blanks', async () => {
    for (const originalPrice of [0, null, null]) {
      expect((await updateProduct(patchRequest({ originalPrice }))).status).toBe(200);
    }
    const response = await getProduct(new NextRequest('http://localhost/api/admin/products/product_1'), {
      params: Promise.resolve({ id: 'product_1' }),
    });
    expect(response.status).toBe(200);
    const { product } = await response.json();
    expect(product.prices).toHaveLength(2);
    expect(product.prices).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'original', amount: 0, isActive: true }),
      expect.objectContaining({ kind: 'original', amount: null, isActive: false }),
    ]));
  });

  it('returns the aggregated product detail to administrators', async () => {
    await updateProduct(updateRequest({}));
    const response = await getProduct(new NextRequest('http://localhost/api/admin/products/product_1'), {
      params: Promise.resolve({ id: 'product_1' }),
    });
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.product.brandRecord.name).toBe('SynBio');
    expect(json.product.attributes.length).toBeGreaterThan(0);
    expect(json.product.documents).toHaveLength(2);
    expect(json.product.prices).toHaveLength(3);
  });

  it('parses an explicit zero stock quantity and ignores unfinished input', () => {
    expect(parseExplicitStockQuantity(0)).toBe(0);
    expect(parseExplicitStockQuantity('0')).toBe(0);
    expect(parseExplicitStockQuantity(-1)).toBe(-1);
    expect(parseExplicitStockQuantity(1.5)).toBeNull();
    expect(parseExplicitStockQuantity(null)).toBeNull();
    expect(stockQuantityFromInput('0')).toBe(0);
    expect(stockQuantityFromInput('')).toBeUndefined();
    expect(stockQuantityFromInput('-2')).toBeUndefined();
  });

  it('saves stock quantity 0 and does not reset omitted stock to unlimited', async () => {
    seedStoredDetails();
    const zeroed = await updateProduct(patchRequest({ stockQuantity: 0 }));
    expect(zeroed.status).toBe(200);
    expect(productRow()).toMatchObject({ stockQuantity: 0, inStock: 0, pmids: '["12345678"]' });

    const renamed = await updateProduct(patchRequest({ name: '只改名称' }));
    expect(renamed.status).toBe(200);
    expect(productRow()).toMatchObject({
      stockQuantity: 0,
      inStock: 0,
      pmids: '["12345678"]',
      cofaUrl: 'https://example.test/existing-coa.pdf',
      storageTemp: '-20°C',
      type: '单克隆抗体',
      lotNumber: 'LOT-9',
    });
    expect((getTestDb().prepare('SELECT name FROM Product WHERE id = ?').get('product_1') as { name: string }).name).toBe('只改名称');
  });

  it('maps an explicit legacy unlimited input to supplier mode and keeps the physical balance', async () => {
    seedStoredDetails();
    const invalid = await updateProduct(patchRequest({ stockQuantity: 1.5 }));
    expect(invalid.status).toBe(400);
    expect(productRow().stockQuantity).toBe(8);

    const missing = await updateProduct(patchRequest({ stockQuantity: null }));
    expect(missing.status).toBe(400);
    expect(productRow().stockQuantity).toBe(8);

    const unlimited = await updateProduct(patchRequest({ stockQuantity: -1 }));
    expect(unlimited.status).toBe(200);
    expect(productRow()).toMatchObject({ stockQuantity: 0, inStock: 1 });
    expect(getTestDb().prepare('SELECT * FROM InventoryAccount WHERE productId = ?').get('product_1')).toMatchObject({
      stockMode: 'supplier_sync', actualQuantity: 8, supplierQuantity: null, supplierStatus: 'in_stock',
    });
  });

  it('rejects 缺货 while incoming or existing own stock is positive', async () => {
    seedStoredDetails();
    const counted = await updateProduct(patchRequest({ stockQuantity: 6, inStock: false }));
    expect(counted.status).toBe(409);
    expect(await counted.json()).toEqual({ error: '当前商品仍有自有可用现货，请先在商品管理中下架或前往库存管理调整/隔离对应批次。' });
    expect(productRow()).toMatchObject({ stockQuantity: 8, inStock: 1 });

    const existing = await updateProduct(patchRequest({ inStock: false }));
    expect(existing.status).toBe(409);
    expect(await existing.json()).toEqual({ error: '当前商品仍有自有可用现货，请先在商品管理中下架或前往库存管理调整/隔离对应批次。' });
    expect(productRow()).toMatchObject({ stockQuantity: 8, inStock: 1 });

    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM InventoryAccount WHERE productId = ?').get('product_1')).toEqual({ count: 0 });
  });

  it('keeps zero-stock supplier status consistent across mirror, decision, search, pricing and checkout', async () => {
    const db = getTestDb();
    seedStoredDetails();

    const zeroed = await updateProduct(patchRequest({ stockQuantity: 0 }));
    expect(zeroed.status).toBe(200);
    expect(productRow()).toMatchObject({ stockQuantity: 0, inStock: 0 });
    expect(db.prepare('SELECT stockMode, availableQuantity FROM InventoryAccount WHERE productId = ? AND variantId IS NULL').get('product_1'))
      .toMatchObject({ stockMode: 'own_only', availableQuantity: 0 });

    const ownOnly = await updateProduct(patchRequest({ inStock: true }));
    expect(ownOnly.status).toBe(409);
    expect(await ownOnly.json()).toEqual({ error: '自有库存模式可用数为 0 时无法直接设为有货，请录入库存或切换厂家供货模式。' });

    const supplier = await updateProduct(patchRequest({ stockQuantity: -1, inStock: true }));
    expect(supplier.status).toBe(200);
    expect(productRow()).toMatchObject({ stockQuantity: 0, inStock: 1 });
    expect(db.prepare('SELECT stockMode, supplierStatus, supplierQuantity, supplierStatusLocked FROM InventoryAccount WHERE productId = ? AND variantId IS NULL').get('product_1'))
      .toMatchObject({ stockMode: 'supplier_sync', supplierStatus: 'in_stock', supplierQuantity: null, supplierStatusLocked: 1 });

    const account = db.prepare('SELECT stockMode, availableQuantity, supplierStatus, supplierQuantity FROM InventoryAccount WHERE productId = ? AND variantId IS NULL').get('product_1') as {
      stockMode: string; availableQuantity: number; supplierStatus: string; supplierQuantity: number | null;
    };
    expect(decideFulfillment(account)).toEqual({ own: 0, capacity: null, inStock: true });
    const search = await ProductSearchService.search({ keyword: 'CAT-1' }, { deduplicateVariants: false });
    expect(search.products[0]).toMatchObject({ id: 'product_1', inStock: true, stockQuantity: 0 });
    const priced = await verifyAndPriceItems([{ productId: 'product_1', name: '原产品', price: 100, quantity: 1 }], {
      allowClientFallback: false, strictQuantity: true,
    });
    expect(priced.verifiedItems[0]).toMatchObject({ available: true, stockQuantity: null });
    await expect(prisma.$transaction(tx => assertVariantCheckoutStock(tx, [{ productId: 'product_1', quantity: 1 }]))).resolves.toBeUndefined();

    const out = await updateProduct(patchRequest({ inStock: false }));
    expect(out.status).toBe(200);
    expect(productRow()).toMatchObject({ stockQuantity: 0, inStock: 0 });
    expect(db.prepare('SELECT stockMode, supplierStatus, supplierQuantity, supplierStatusLocked FROM InventoryAccount WHERE productId = ? AND variantId IS NULL').get('product_1'))
      .toMatchObject({ stockMode: 'supplier_sync', supplierStatus: 'out_of_stock', supplierQuantity: 0, supplierStatusLocked: 1 });
    const pricedOut = await verifyAndPriceItems([{ productId: 'product_1', name: '原产品', price: 100, quantity: 1 }], {
      allowClientFallback: false, strictQuantity: true,
    });
    expect(pricedOut.verifiedItems[0]).toMatchObject({ available: false, stockQuantity: 0 });
    await expect(prisma.$transaction(tx => assertVariantCheckoutStock(tx, [{ productId: 'product_1', quantity: 1 }]))).rejects.toThrow('INSUFFICIENT_STOCK');
  });

  it('preserves hybrid mode and only changes the supplier ceiling on an actual toggle', async () => {
    seedStoredDetails();
    await updateProduct(patchRequest({ stockQuantity: 0 }));
    await updateProduct(patchRequest({ stockQuantity: -1, inStock: false }));
    const account = () => prisma.inventoryAccount.findFirstOrThrow({ where: { productId: 'product_1', variantId: null } });
    expect(await account()).toMatchObject({ stockMode: 'supplier_sync', supplierQuantity: 0, supplierStatus: 'out_of_stock' });
    await prisma.inventoryAccount.update({ where: { id: (await account()).id }, data: { stockMode: 'hybrid' } });
    expect((await updateProduct(patchRequest({ inStock: true }))).status).toBe(200);
    expect(await account()).toMatchObject({ stockMode: 'hybrid', supplierQuantity: null, supplierStatus: 'in_stock' });
    expect(productRow().inStock).toBe(1);
    expect((await updateProduct(patchRequest({ inStock: false }))).status).toBe(200);
    expect(decideFulfillment(await account())).toEqual({ own: 0, capacity: 0, inStock: false });
    expect(productRow().inStock).toBe(0);
    expect((await ProductSearchService.search({ keyword: 'CAT-1' })).products[0]).toMatchObject({ inStock: false });
  });

  it('does not clear detail fields that were not sent', async () => {
    seedStoredDetails();
    const fullSave = await updateProduct(updateRequest({}));
    expect(fullSave.status).toBe(200);
    expect(productRow()).toMatchObject({
      stockQuantity: 8,
      pmids: '["12345678"]',
      storageTemp: '-20°C',
      type: '单克隆抗体',
      lotNumber: 'LOT-9',
      cofaUrl: 'https://example.test/coa.pdf',
    });
    const before = getTestDb().prepare('SELECT COUNT(*) AS count FROM ProductAttribute WHERE productId = ?').get('product_1') as { count: number };
    expect(before.count).toBeGreaterThan(0);

    const response = await updateProduct(patchRequest({ name: '保留详情' }));
    expect(response.status).toBe(200);
    const row = productRow();
    expect(row.pmids).toBe('["12345678"]');
    expect(row.cofaUrl).toBe('https://example.test/coa.pdf');
    expect(row.lotNumber).toBe('LOT-9');
    expect(row.stockQuantity).toBe(8);
    const after = getTestDb().prepare('SELECT COUNT(*) AS count FROM ProductAttribute WHERE productId = ?').get('product_1') as { count: number };
    expect(after.count).toBe(before.count);
    const documents = getTestDb().prepare('SELECT COUNT(*) AS count FROM ProductDocument WHERE productId = ?').get('product_1') as { count: number };
    expect(documents.count).toBe(2);
  });

  it('soft-deletes a product for administrators and keeps the row', async () => {
    const response = await deleteProduct(deleteRequest(), { params: Promise.resolve({ id: 'product_1' }) });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(productRow().deletedAt).toBeTruthy();
    expect((await ProductSearchService.search({ keyword: 'CAT-1' }, { scope: 'admin' })).pagination.total).toBe(0);
    expect((await ProductSearchService.search({ keyword: 'CAT-1' })).pagination.total).toBe(0);

    const audit = getTestDb().prepare(`SELECT action, resource, targetId, reason FROM AuditLog WHERE action = 'product.deleted'`).get() as {
      action: string;
      resource: string;
      targetId: string;
      reason: string;
    };
    expect(audit).toMatchObject({
      action: 'product.deleted',
      resource: 'products',
      targetId: 'product_1',
      reason: '移入商品回收站',
    });

    const again = await deleteProduct(deleteRequest(), { params: Promise.resolve({ id: 'product_1' }) });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ success: true, alreadyDeleted: true });
    expect(getTestDb().prepare(`SELECT COUNT(*) AS count FROM AuditLog WHERE action = 'product.deleted'`).get()).toEqual({ count: 1 });

    const detail = await getProduct(new NextRequest('http://localhost/api/admin/products/product_1'), {
      params: Promise.resolve({ id: 'product_1' }),
    });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ product: { deletedAt: expect.any(String), isListed: false } });
    const saved = await updateProduct(patchRequest({ name: '不应写回' }));
    expect(saved.status).toBe(409);
    expect((getTestDb().prepare('SELECT name FROM Product WHERE id = ?').get('product_1') as { name: string }).name).toBe('原产品');
  });

  it('requires products.write before deleting a product', async () => {
    authMock.mockResolvedValue({ user: { id: 'customer_1', email: 'customer@test.com', role: 'customer', sessionId: 'session-1' } });
    const customer = await deleteProduct(deleteRequest(), { params: Promise.resolve({ id: 'product_1' }) });
    expect(customer.status).toBe(403);

    authMock.mockResolvedValue({ user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-1' } });
    getTestDb().prepare('DELETE FROM AdminUserRole').run();
    const missingPermission = await deleteProduct(deleteRequest(), { params: Promise.resolve({ id: 'product_1' }) });
    expect(missingPermission.status).toBe(403);
    expect(productRow().deletedAt).toBeNull();
  });
});
