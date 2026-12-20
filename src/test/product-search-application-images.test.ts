import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getAdminProduct } from '@/app/api/admin/products/[id]/route';
import { updateCatalogProduct } from '@/app/api/admin/products/catalog-mutations';
import { POST as createAdminProduct, PUT as updateAdminProduct } from '@/app/api/admin/products/route';
import { GET as searchProducts } from '@/app/api/products/route';
import { brandDescriptions } from '@/data/brands';
import { prisma } from '@/lib/prisma';
import { ProductSearchService } from '@/lib/product-search';
import { getSearchIndexVersion } from '@/lib/product-search-index-version';
import { usesCatalogPrefixVariantFallback } from '@/lib/product-variant-lookup';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const cache = vi.hoisted(() => new Map<string, string>());
const auth = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ auth }));
vi.mock('@/lib/product-filter-cache', () => ({ invalidateProductFilters: vi.fn() }));
vi.mock('@/lib/ephemeral-store', () => ({
  isRedisEphemeralStoreConfigured: () => true,
  getEphemeralStore: () => ({
    get: async (key: string) => cache.get(key) ?? null,
    set: async (key: string, value: string) => { cache.set(key, value); },
  }),
}));

const brand = 'Synthetic imaging brand';
const packshotUrl = 'https://images.example.invalid/packshot.webp';
const applicationImages = [
  { application: 'WB', url: 'https://images.example.invalid/wb.png' },
  { application: 'Flow Cytometry', url: 'https://images.example.invalid/flow.png' },
  { application: 'IHC-P', url: 'https://images.example.invalid/ihc-p.png' },
  { application: 'IF/ICC', url: 'https://images.example.invalid/if.png' },
  { application: 'IP', url: 'https://images.example.invalid/ip.png' },
  { application: 'ChIP', url: 'https://images.example.invalid/chip.png' },
  { application: 'ELISA', url: 'https://images.example.invalid/elisa.png' },
];
const [wbImage, flowImage] = applicationImages;

function seedProduct(id: string, overrides: Partial<Prisma.ProductCreateManyInput> = {}) {
  return prisma.product.create({ data: {
    id, catalogNumber: `FIXTURE-${id}`, name: `Synthetic antibody ${id}`, brand, category: '一抗',
    price: 42, imageUrl: packshotUrl, applications: JSON.stringify(applicationImages.map(({ application }) => application)),
    ...overrides,
  } });
}

function watchPageImageQueries() {
  const queryRaw = vi.spyOn(prisma, '$queryRaw');
  return () => queryRaw.mock.calls.map(([statement]) => statement)
    .filter((statement): statement is Prisma.Sql => 'sql' in statement && statement.sql.includes('FROM ProductImage'));
}

beforeAll(() => { getTestDb(); });
beforeEach(() => {
  clearAllTables(getTestDb());
  cache.clear();
  auth.mockReset();
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { closeTestDb(); });

describe('storefront application images', () => {
  it.each(applicationImages)('selects the $application image for a multi-application product', async ({ application, url }) => {
    const { id } = await seedProduct('multi');
    await prisma.productImage.createMany({ data: applicationImages.map((image) => ({ ...image, productId: id })) });

    const result = await ProductSearchService.search({ applications: [application] });
    expect(result.products).toMatchObject([{ id, displayImageUrl: url, displayImageApplication: application }]);
  });

  it('exposes the actual application when falling back to the primary image', async () => {
    const { id } = await seedProduct('fallback', { imageUrl: flowImage.url });
    await prisma.productImage.create({ data: { productId: id, ...flowImage } });

    const result = await ProductSearchService.search({ applications: ['WB'] });
    expect(result.products).toMatchObject([
      { id, imageUrl: flowImage.url, displayImageUrl: flowImage.url, displayImageApplication: 'Flow Cytometry' },
    ]);
  });

  it('selects a flow image for the flow subcategory without an application filter', async () => {
    const { id } = await seedProduct('flow', { subcategory: '流式抗体' });
    await prisma.productImage.createMany({ data: applicationImages.map((image) => ({ ...image, productId: id })) });

    const result = await ProductSearchService.search({ subcategory: '流式抗体' });
    expect(result.products).toMatchObject([{ id, displayImageUrl: flowImage.url, displayImageApplication: 'Flow Cytometry' }]);
  });

  it('keeps image context in the search cache key and preserves both display fields in the public API', async () => {
    const { id } = await seedProduct('cached');
    await prisma.productImage.createMany({ data: applicationImages.map((image) => ({ ...image, productId: id })) });
    const request = (application: string) => new NextRequest(`https://catalog.example.invalid/api/products?application=${encodeURIComponent(application)}`);

    const wb = await searchProducts(request('WB'));
    const flow = await searchProducts(request('Flow Cytometry'));
    expect(wb.status).toBe(200);
    expect(flow.status).toBe(200);
    await expect(wb.json()).resolves.toMatchObject({ products: [{ id, displayImageUrl: wbImage.url, displayImageApplication: 'WB' }] });
    await expect(flow.json()).resolves.toMatchObject({ products: [{ id, displayImageUrl: flowImage.url, displayImageApplication: 'Flow Cytometry' }] });
    expect(cache.size).toBe(2);
  });

  it('switches by keyword and keeps the default image for an unfiltered request', async () => {
    const { id } = await seedProduct('keyword', { name: 'Synthetic WB antibody' });
    await prisma.productImage.create({ data: { productId: id, ...wbImage } });
    const filtered = await ProductSearchService.search({ keyword: 'WB' });
    expect(filtered.products).toMatchObject([{ id, displayImageUrl: wbImage.url, displayImageApplication: 'WB' }]);
    const all = await ProductSearchService.search({});
    expect(all.products[0].displayImageUrl).toBe(packshotUrl);
    expect(all.products[0]).not.toHaveProperty('displayImageApplication');
  });

  it('loads images once for the page and skips the image query for an empty page', async () => {
    for (const id of ['a', 'b', 'c']) await seedProduct(id);
    await prisma.productImage.createMany({ data: ['a', 'b', 'c'].map((productId) => ({ ...wbImage, productId })) });
    const imageQueries = watchPageImageQueries();

    const result = await ProductSearchService.search({ sort: 'name', page: 1, limit: 2, applications: ['WB'] });
    expect(result.products.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(imageQueries()).toEqual([expect.objectContaining({ values: [50, 'a', 'b'] })]);

    const empty = await ProductSearchService.search({ sort: 'name', page: 3, limit: 2, applications: ['WB'] });
    expect(empty.products).toEqual([]);
    expect(imageQueries()).toHaveLength(1);
  });

  it('limits each legacy gallery to its first 50 rows and still covers the rest of the page', async () => {
    const oversized = await seedProduct('large-gallery');
    const other = await seedProduct('other-gallery');
    await prisma.productImage.createMany({ data: [
      ...Array.from({ length: 101 }, (_, sortOrder) => ({
        productId: oversized.id,
        url: `/images/fixture-${sortOrder}.png`,
        application: sortOrder >= 50 ? 'WB' : null,
        sortOrder,
      })),
      { productId: other.id, ...wbImage, sortOrder: 110 },
    ] });
    const imageQueries = watchPageImageQueries();

    const { products } = await ProductSearchService.search({ sort: 'name', limit: 2, applications: ['WB'] });
    expect(products).toMatchObject([
      { id: oversized.id, displayImageUrl: packshotUrl, displayImageApplication: null },
      { id: other.id, displayImageUrl: wbImage.url, displayImageApplication: 'WB' },
    ]);
    expect(imageQueries()).toHaveLength(1);
  });

  it('keeps the matching image on the grouped S/T product', async () => {
    const sizeBrand = Object.keys(brandDescriptions).find(usesCatalogPrefixVariantFallback);
    expect(sizeBrand).toBeDefined();
    await seedProduct('size-s', { brand: sizeBrand, catalogNumber: 'FIXTURE-PKG-S' });
    await seedProduct('size-t', { brand: sizeBrand, catalogNumber: 'FIXTURE-PKG-T' });
    await prisma.productImage.createMany({ data: [
      { productId: 'size-s', ...flowImage, sortOrder: 0 },
      { productId: 'size-s', ...wbImage, sortOrder: 1 },
    ] });
    const imageQueries = watchPageImageQueries();

    const { products } = await ProductSearchService.search({ applications: ['WB'], sort: 'name' });
    expect(products).toMatchObject([{
      id: 'size-s', displayImageUrl: wbImage.url, displayImageApplication: 'WB',
      variants: [{ catalogNumber: 'FIXTURE-PKG-S' }, { catalogNumber: 'FIXTURE-PKG-T' }],
    }]);
    expect(imageQueries()).toEqual([expect.objectContaining({ values: [50, 'size-s'] })]);
  });
});

describe('admin application images', () => {
  const adminUrl = 'https://catalog.example.invalid/api/admin/products';
  const request = (method: 'POST' | 'PUT', body: Record<string, unknown>) => new NextRequest(adminUrl, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  beforeEach(() => {
    seedAdmin(getTestDb());
    auth.mockResolvedValue({ user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-1' } });
  });

  it('creates deduplicated, normalized images and returns them in display order', async () => {
    const response = await createAdminProduct(request('POST', {
      catalogNumber: 'FIXTURE-ADMIN', name: 'Synthetic product', brand, price: 17,
      images: [
        { url: ` ${wbImage.url} `, application: 'Western Blot', applicationRaw: 'Western Blot', caption: 'Fixture caption' },
        { url: wbImage.url, application: 'IF' },
        { url: flowImage.url, application: 'FACS', kind: 'gallery', sortOrder: -1 },
      ],
    }));
    expect(response.status).toBe(201);
    const { product } = await response.json();
    const detail = await getAdminProduct(new Request(`${adminUrl}/${product.id}`), { params: Promise.resolve({ id: product.id }) });
    expect(detail.status).toBe(200);
    const expectedImages = [
      { ...flowImage, kind: 'gallery', source: 'admin', sortOrder: -1 },
      { ...wbImage, applicationRaw: 'Western Blot', caption: 'Fixture caption', kind: 'validation', source: 'admin', sortOrder: 0 },
    ];
    expect(product.images).toMatchObject(expectedImages);
    await expect(detail.json()).resolves.toMatchObject({ product: { images: expectedImages } });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: product.id, action: 'product.create' } });
    expect(JSON.parse(audit.afterData ?? '{}')).toMatchObject({ imageCount: 2 });
    expect(JSON.parse(audit.metadata ?? '{}')).toMatchObject({
      images: { addedCount: 2, removedCount: 0, updatedCount: 0, reordered: false, imageCount: 2 },
    });
  });

  it('rejects an invalid replacement before changing the product or its images', async () => {
    const { id, name } = await seedProduct('invalid');
    await prisma.productImage.create({ data: { productId: id, ...flowImage } });
    const response = await updateAdminProduct(request('PUT', {
      id, name: 'Rejected edit', images: [wbImage, { url: 'https://images.example.invalid/products/sample' }],
    }));
    expect(response.status).toBe(400);
    expect(await prisma.product.findUniqueOrThrow({ where: { id }, include: { images: true } }))
      .toMatchObject({ name, images: [flowImage] });
  });

  it('rolls back image replacement, audit and search version together', async () => {
    const { id } = await seedProduct('rollback');
    const original = await prisma.productImage.create({ data: { productId: id, ...flowImage } });
    const version = await getSearchIndexVersion();
    await expect(prisma.$transaction(async (tx) => {
      await updateCatalogProduct(tx, { id, images: [{ ...wbImage, kind: 'validation' }] }, undefined,
        { id: 'admin_test_id', email: 'admin@test.com' }, { mayReadCost: false, mayWritePrices: false });
      expect(await tx.productImage.findMany({ where: { productId: id } })).toMatchObject([wbImage]);
      expect(await tx.auditLog.count({ where: { targetId: id } })).toBe(1);
      throw new Error('Simulated rollback');
    })).rejects.toThrow('Simulated rollback');
    expect(await prisma.productImage.findMany({ where: { productId: id } })).toEqual([original]);
    expect(await prisma.auditLog.count({ where: { targetId: id } })).toBe(0);
    expect(await getSearchIndexVersion()).toBe(version);
  });

  it('keeps image identity and provenance on reorder and audits only the changed rows', async () => {
    const { id } = await seedProduct('reorder');
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const first = await prisma.productImage.create({ data: {
      ...wbImage, productId: id, source: 'fixture-import', applicationRaw: 'Western Blot', caption: 'Fixture caption', sortOrder: 0, createdAt,
    } });
    const second = await prisma.productImage.create({ data: {
      ...flowImage, productId: id, source: 'fixture-library', kind: 'gallery', sortOrder: 1, createdAt,
    } });
    const third = await prisma.productImage.create({ data: {
      url: '/images/fixture-third.png', productId: id, source: 'fixture-library', sortOrder: 2, createdAt,
    } });
    const body = { id, images: [{ url: second.url }, { url: first.url }, { url: third.url }] };
    expect((await updateAdminProduct(request('PUT', body))).status).toBe(200);

    const query = { where: { productId: id }, orderBy: { sortOrder: 'asc' as const } };
    const saved = await prisma.productImage.findMany(query);
    expect(saved).toMatchObject([
      { ...second, sortOrder: 0, updatedAt: expect.any(Date) },
      { ...first, sortOrder: 1, updatedAt: expect.any(Date) },
      third,
    ]);
    const where = { targetId: id, action: 'product.updated' };
    const audit = await prisma.auditLog.findFirstOrThrow({ where });
    expect(JSON.parse(audit.metadata ?? '{}').images).toEqual({
      addedCount: 0, removedCount: 0, updatedCount: 2, reordered: true, imageCount: 3,
    });

    const version = await getSearchIndexVersion();
    const repeat = await updateAdminProduct(request('PUT', body));
    expect(repeat.status).toBe(200);
    await expect(repeat.json()).resolves.toMatchObject({ product: { images: saved.map(({ id }) => ({ id })) } });
    expect(await getSearchIndexVersion()).toBe(version);
    expect(await prisma.productImage.findMany(query)).toEqual(saved);
    expect(await prisma.auditLog.count({ where })).toBe(1);
  });

  it('edits metadata in place without reporting a replacement or reorder', async () => {
    const { id } = await seedProduct('metadata');
    const original = await prisma.productImage.create({ data: {
      ...wbImage, productId: id, source: 'fixture-import', applicationRaw: 'Western Blot', caption: 'Old caption',
    } });
    const response = await updateAdminProduct(request('PUT', { id, images: [{ url: original.url, caption: 'New caption' }] }));
    expect(response.status).toBe(200);
    expect(await prisma.productImage.findUniqueOrThrow({ where: { id: original.id } })).toEqual({
      ...original, caption: 'New caption', updatedAt: expect.any(Date),
    });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: id, action: 'product.updated' } });
    expect(JSON.parse(audit.metadata ?? '{}').images).toEqual({
      addedCount: 0, removedCount: 0, updatedCount: 1, reordered: false, imageCount: 1,
    });
  });

  it('audits image-only replacement, refreshes cached search and supports explicit clearing', async () => {
    const { id } = await seedProduct('admin-edit');
    await prisma.productImage.create({ data: { ...wbImage, productId: id, source: 'fixture' } });
    const filter = { applications: ['WB'] };
    expect((await ProductSearchService.search(filter)).products[0].displayImageUrl).toBe(wbImage.url);
    const version = await getSearchIndexVersion();
    const replacement = { ...wbImage, url: 'https://images.example.invalid/wb-replacement.png' };

    const response = await updateAdminProduct(request('PUT', { id, images: [replacement] }));
    expect(response.status).toBe(200);
    expect(await getSearchIndexVersion()).not.toBe(version);
    expect((await ProductSearchService.search(filter)).products[0].displayImageUrl).toBe(replacement.url);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: id, action: 'product.updated' } });
    expect(JSON.parse(audit.beforeData ?? '{}')).toEqual({ imageCount: 1 });
    expect(JSON.parse(audit.afterData ?? '{}')).toEqual({ imageCount: 1 });
    expect(JSON.parse(audit.metadata ?? '{}').images).toEqual({
      addedCount: 1, removedCount: 1, updatedCount: 0, reordered: false, imageCount: 1,
    });

    expect((await updateAdminProduct(request('PUT', { id, description: 'Updated fixture' }))).status).toBe(200);
    expect(await prisma.productImage.findMany({ where: { productId: id } })).toMatchObject([{ ...replacement, source: 'admin' }]);
    expect((await updateAdminProduct(request('PUT', { id, images: [] }))).status).toBe(200);
    expect(await prisma.productImage.count({ where: { productId: id } })).toBe(0);
    expect((await ProductSearchService.search(filter)).products[0]).toMatchObject({ displayImageUrl: packshotUrl, displayImageApplication: null });
  });
});
