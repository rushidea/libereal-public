import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';
import { ProductSearchService, buildProductSearchWhere, productSearchParamsFromUrl } from '@/lib/product-search';
import { clearSearchDictionaryCache } from '@/lib/product-search-fuzzy';
import { advanceSearchIndexVersion, getSearchIndexVersion } from '@/lib/product-search-index-version';

const redis = vi.hoisted(() => ({ enabled: false, entries: new Map<string, string>(), beforeWrite: undefined as (() => Promise<void>) | undefined }));
vi.mock('@/lib/ephemeral-store', () => ({
  isRedisEphemeralStoreConfigured: () => redis.enabled,
  getEphemeralStore: () => ({
    get: (key: string) => Promise.resolve(redis.entries.get(key) ?? null),
    set: async (key: string, value: string) => {
      await redis.beforeWrite?.();
      redis.entries.set(key, value);
    },
  }),
}));

function insertProduct(input: { id: string; catalogNumber: string; name: string; brand: string; category: string; target?: string; applications?: string[]; hazardous?: boolean }) {
  getTestDb().prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, category, target, applications, reactivity, price, hazardous, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 100, ?, datetime('now'), datetime('now'))
  `).run(input.id, input.catalogNumber, input.name, input.brand, input.category, input.target || null, JSON.stringify(input.applications || []), input.hazardous ? 1 : 0);
}

describe('ProductSearchService', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    redis.enabled = false;
    redis.entries.clear();
    redis.beforeWrite = undefined;
    clearSearchDictionaryCache();
    clearAllTables(getTestDb());
    insertProduct({ id: 'p1', catalogNumber: 'AB-100', name: '磷酸化 AKT 抗体', brand: 'Abcam', category: '抗体', target: 'AKT1', applications: ['WB', 'IHC'] });
    insertProduct({ id: 'p2', catalogNumber: 'CST-200', name: 'ERK Antibody', brand: 'CST', category: '抗体', target: 'MAPK1', applications: ['WB'] });
    insertProduct({ id: 'p3', catalogNumber: 'HZ-1', name: '受限化学品', brand: 'Lab', category: '化学试剂', applications: ['Cell culture'], hazardous: true });
  });

  it('searches keywords across names, targets, applications, and catalog numbers', async () => {
    await expect(ProductSearchService.search({ keyword: 'AKT1' })).resolves.toMatchObject({ pagination: { total: 1 } });
    await expect(ProductSearchService.search({ keyword: 'IHC' })).resolves.toMatchObject({ pagination: { total: 1 } });
    await expect(ProductSearchService.search({ catalogNumbers: ['AB-100'] })).resolves.toMatchObject({ pagination: { total: 1 } });
  });

  it('combines brand, category, target, and application filters', async () => {
    const result = await ProductSearchService.search({ brands: ['Abcam'], category: '抗体', target: 'AKT', applications: ['WB'] });
    expect(result.products.map((product) => product.catalogNumber)).toEqual(['AB-100']);
    expect(result.products[0].applications).toEqual(['WB', 'IHC']);
  });

  it('hides hazardous products from storefront searches and includes them for administrators', async () => {
    expect((await ProductSearchService.search({ keyword: '受限' })).pagination.total).toBe(0);
    expect((await ProductSearchService.search({ keyword: '受限' }, { scope: 'admin' })).pagination.total).toBe(1);
  });

  it('hides soft-deleted products from storefront and admin search', async () => {
    getTestDb().prepare(`UPDATE Product SET deletedAt = datetime('now') WHERE id = 'p1'`).run();
    expect((await ProductSearchService.search({ keyword: 'AKT1' })).pagination.total).toBe(0);
    expect((await ProductSearchService.search({ keyword: 'AKT1' }, { scope: 'admin' })).pagination.total).toBe(0);
  });

  it('hides unlisted products and inactive packages from storefront search only', async () => {
    const db = getTestDb();
    db.prepare('UPDATE Product SET isListed = 0 WHERE id = ?').run('p2');
    db.prepare('UPDATE Product SET spec = ? WHERE id = ?').run('50 mL', 'p1');
    db.prepare(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, isActive) VALUES
      ('a','p1','ACTIVE-PACK','50 mL',100,1), ('b','p1','HIDDEN-PACK','99 mL',999,0)`).run();
    expect((await ProductSearchService.search({ keyword: 'ERK' })).products).toEqual([]);
    expect((await ProductSearchService.search({ keyword: 'ERK' }, { scope: 'admin' })).pagination.total).toBe(1);
    const result = await ProductSearchService.search({ keyword: 'AKT' });
    expect(result.products[0].variants).toEqual([{ id: 'a', catalogNumber: 'ACTIVE-PACK', spec: '50 mL', price: 100 }]);
  });

  it('excludes unlisted size siblings from visible variant options', async () => {
    // The search service only groups size suffixes for this configured brand.
    const brand = 'CST';
    for (const suffix of ['T', 'S', 'L']) {
      insertProduct({ id: 'size-' + suffix, catalogNumber: 'SYN-1' + suffix, name: 'Sample ' + suffix, brand, category: '抗体' });
    }
    getTestDb().prepare('UPDATE Product SET isListed = 0 WHERE id = ?').run('size-S');
    const result = await ProductSearchService.search({ keyword: 'SYN-1T' });
    expect(result.products[0].variants?.map(({ catalogNumber }) => catalogNumber)).toEqual(['SYN-1L', 'SYN-1T']);
  });

  it('uses a new Redis search key as soon as the index version changes', async () => {
    redis.enabled = true;
    expect((await ProductSearchService.search({ keyword: 'AKT' })).pagination.total).toBe(1);
    getTestDb().prepare('UPDATE Product SET isListed = 0 WHERE id = ?').run('p1');
    expect((await ProductSearchService.search({ keyword: 'AKT' })).pagination.total).toBe(1);
    await advanceSearchIndexVersion();
    expect((await ProductSearchService.search({ keyword: 'AKT' })).pagination.total).toBe(0);
    expect(redis.entries.size).toBe(2);
  });

  it('keeps an older request that writes late from overwriting the new search cache', async () => {
    redis.enabled = true;
    let releaseOldWrite!: () => void;
    let signalOldWrite!: () => void;
    const pause = new Promise<void>((resolve) => { releaseOldWrite = resolve; });
    const reached = new Promise<void>((resolve) => { signalOldWrite = resolve; });
    redis.beforeWrite = async () => {
      redis.beforeWrite = undefined;
      signalOldWrite();
      await pause;
    };
    const oldVersion = await getSearchIndexVersion();
    const query = { keyword: 'AKT' };
    const oldSearch = ProductSearchService.search(query);
    try {
      await reached;
      getTestDb().prepare('UPDATE Product SET isListed = 0 WHERE id = ?').run('p1');
      await advanceSearchIndexVersion();
      const newVersion = await getSearchIndexVersion();
      expect(newVersion).not.toBe(oldVersion);
      expect((await ProductSearchService.search(query)).products).toEqual([]);
      expect([...redis.entries.keys()]).toEqual([expect.stringContaining(`product-search:${newVersion}:`)]);
    } finally {
      releaseOldWrite();
      await oldSearch;
    }
    expect((await oldSearch).pagination.total).toBe(1);
    expect((await ProductSearchService.search(query)).products).toEqual([]);
    expect([...redis.entries.keys()]).toContainEqual(expect.stringContaining(`product-search:${oldVersion}:`));
  });

  it('normalizes fixed URL parameters and bounds pagination', async () => {
    const params = productSearchParamsFromUrl(new URLSearchParams('search=AKT&brand=Abcam,CST&target=AKT1&application=WB,IHC&catalogNumber=AB-100&page=-2&limit=5000'));
    expect(params).toMatchObject({ keyword: 'AKT', brands: ['Abcam', 'CST'], target: 'AKT1', applications: ['WB', 'IHC'], catalogNumbers: ['AB-100'] });
    expect((await ProductSearchService.search(params)).pagination).toMatchObject({ page: 1, limit: 100 });
  });

  it('builds a database query without external search dependencies', () => {
    expect(buildProductSearchWhere({ keyword: 'AKT', category: '抗体' })).toMatchObject({ category: '抗体', hazardous: false, deletedAt: null });
  });
});

describe('natural-language & typo-tolerant storefront search', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    redis.enabled = false;
    redis.entries.clear();
    redis.beforeWrite = undefined;
    clearSearchDictionaryCache();
    const db = getTestDb();
    clearAllTables(db);

    const insert = db.prepare(`
      INSERT INTO Product (
        id, catalogNumber, name, brand, subBrand, category, subcategory, type, spec,
        target, aliases, applications, reactivity, description, price, inStock, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 100, ?, ?, datetime('now'))
    `);

    insert.run(
      'fbs-1', 'SYN-FBS-500', '优级胎牛血清，巴西血源', 'Thermo Fisher', 'Gibco',
      '细胞生物学', '细胞培养试剂', '胎牛血清', '500 mL',
      null, JSON.stringify(['Gibco Fetal Bovine Serum', '巴西胎牛血清']), '[]',
      '用于常规细胞培养的胎牛血清', 1, '2026-01-01T00:00:00.000Z',
    );
    insert.run(
      'ab-p53', 'SYN-P53-1', 'p53 重组兔单抗', 'Abcam', null,
      '一抗', 'WB抗体', '单克隆抗体', '100 uL',
      'TP53', 'p53, Tumor protein p53', JSON.stringify(['WB', 'IHC']),
      '经 Western Blot 验证的 p53 抗体', 1, '2026-01-02T00:00:00.000Z',
    );
    insert.run(
      'kit-bca', 'SYN-BCA-1', 'BCA 蛋白定量试剂盒', 'Thermo Fisher', 'Pierce',
      '生化和细胞检测试剂盒', '酶活检测试剂盒', '蛋白定量', '500T',
      null, '蛋白浓度测定试剂盒', '[]',
      '快速测定样本总蛋白浓度', 1, '2026-01-03T00:00:00.000Z',
    );
    insert.run(
      'tube-15', 'SYN-TUBE-15', '15 ml 无菌离心管', 'Labselect', null,
      '合成材料', '管类与样本储存', '离心管', '15 ml',
      null, null, '[]',
      '实验室常用离心管耗材', 1, '2026-01-04T00:00:00.000Z',
    );
    insert.run(
      'tip-1', 'SYN-TIP-1', '1000 μL 移液器吸头', 'Biosharp', null,
      '合成材料', '移液与液体处理', '移液器吸头', '1000 μL',
      null, '蓝枪头', '[]',
      '适配常规移液器', 1, '2026-01-05T00:00:00.000Z',
    );

    db.prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, isActive)
      VALUES ('v-fbs-100', 'fbs-1', 'SYN-FBS-100', '100 mL', 50, 1),
             ('v-fbs-off', 'fbs-1', 'SYN-FBS-OLD', '50 mL', 25, 0)
    `).run();
  });

  it('auto-corrects brand typo in mixed CJK/Latin query "gbico血清" and exposes searchMeta', async () => {
    const result = await ProductSearchService.search({ keyword: 'gbico血清' });
    expect(result.products.map((product) => product.catalogNumber)).toEqual(['SYN-FBS-500']);
    expect(result.searchMeta).toMatchObject({
      originalQuery: 'gbico血清',
      effectiveQuery: 'Gibco 血清',
      correctedFrom: 'gbico血清',
      corrections: [{ from: 'gbico', to: 'Gibco' }],
      matchMode: 'corrected',
    });
  });

  it.each([
    'gibco 血清',
    'gibco血清',
    '赛默飞 胎牛血清',
    'Thermo FBS',
    '养细胞用的血清',
    '巴西血清',
    '500ml gibco 血清',
  ])('matches the Gibco FBS fixture directly for natural-language query "%s"', async (query) => {
    const result = await ProductSearchService.search({ keyword: query });
    expect(result.products.map((product) => product.catalogNumber)).toEqual(['SYN-FBS-500']);
    expect(result.searchMeta?.matchMode).toBe('exact');
  });

  it('matches natural-language lab queries across antibodies, kits, and consumables', async () => {
    await expect(ProductSearchService.search({ keyword: '做wb用的p53抗体' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: 'SYN-P53-1' })],
    });
    await expect(ProductSearchService.search({ keyword: '测蛋白浓度的试剂盒' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: 'SYN-BCA-1' })],
    });
    await expect(ProductSearchService.search({ keyword: '15ml离心管' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: 'SYN-TUBE-15' })],
    });
    await expect(ProductSearchService.search({ keyword: '枪头' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: 'SYN-TIP-1' })],
    });
  });

  it('matches active ProductVariant catalog numbers and ignores inactive ones in storefront scope', async () => {
    const active = await ProductSearchService.search({ keyword: 'SYN-FBS-100' });
    expect(active.products.map((product) => product.catalogNumber)).toEqual(['SYN-FBS-500']);

    const inactive = await ProductSearchService.search({ keyword: 'SYN-FBS-OLD' });
    expect(inactive.products).toEqual([]);
  });

  it('gracefully relaxes unmatched modifiers in multi-term natural language queries', async () => {
    const result = await ProductSearchService.search({ keyword: 'gibco 澳洲 胎牛血清' });
    expect(result.products.map((product) => product.catalogNumber)).toEqual(['SYN-FBS-500']);
    expect(result.searchMeta).toMatchObject({
      originalQuery: 'gibco 澳洲 胎牛血清',
      matchMode: 'relaxed',
      droppedTerms: ['澳洲'],
    });
  });

  it('ranks exact SKU > brand+name > description-only mention regardless of createdAt', async () => {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, subBrand, category, description, price, inStock, createdAt, updatedAt)
      VALUES
        ('desc-newer', 'SYN-DESC-1', '常规细胞缓冲液', 'OtherBrand', NULL, '细胞生物学', '可配合 Gibco 血清 SYN-RANK-1 使用', 30, 1, '2026-12-01T00:00:00.000Z', datetime('now')),
        ('name-mid', 'SYN-NAME-1', 'SYN-RANK-1 细胞血清补充剂', 'Thermo Fisher', 'Gibco', '细胞生物学', '常规配套说明', 60, 1, '2025-01-01T00:00:00.000Z', datetime('now')),
        ('sku-oldest', 'SYN-RANK-1', '专用实验试剂', 'OtherBrand', NULL, '细胞生物学', '基础说明', 90, 1, '2024-01-01T00:00:00.000Z', datetime('now'))
    `).run();

    const bySku = await ProductSearchService.search({ keyword: 'SYN-RANK-1' });
    expect(bySku.products.map((product) => product.catalogNumber)).toEqual([
      'SYN-RANK-1',
      'SYN-NAME-1',
      'SYN-DESC-1',
    ]);

    const byBrandAndSerum = await ProductSearchService.search({ keyword: 'gibco 血清' });
    expect(byBrandAndSerum.products[0].catalogNumber).toBe('SYN-FBS-500');
  });

  it('keeps admin search strict without automatic fuzzy rewrite or relaxation while supporting subBrand', async () => {
    const strictTypo = await ProductSearchService.search({ keyword: 'gbico血清' }, { scope: 'admin' });
    expect(strictTypo.pagination.total).toBe(0);

    const exactSubBrand = await ProductSearchService.search({ keyword: 'gibco 血清' }, { scope: 'admin' });
    expect(exactSubBrand.products.map((product) => product.catalogNumber)).toEqual(['SYN-FBS-500']);
  });
});
