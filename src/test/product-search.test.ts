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

  it('hides hazardous products from guest storefront searches, exposes listed hazardous to formal members, and hides unlisted hazardous from members', async () => {
    expect((await ProductSearchService.search({ keyword: '受限' })).pagination.total).toBe(0);
    expect((await ProductSearchService.search({ keyword: '受限' }, { canViewLoginOnly: true })).pagination.total).toBe(1);
    getTestDb().prepare(`UPDATE Product SET isListed = 0 WHERE id = 'p3'`).run();
    expect((await ProductSearchService.search({ keyword: '受限' }, { canViewLoginOnly: true })).pagination.total).toBe(0);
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
      INSERT INTO Product (id, catalogNumber, name, brand, subBrand, category, aliases, description, price, inStock, createdAt, updatedAt)
      VALUES
        ('desc-newer', 'SYN-DESC-1', '常规细胞缓冲液', 'OtherBrand', NULL, '细胞生物学', '配套试剂', '可配合 Gibco 血清 细胞配套使用', 30, 1, '2026-12-01T00:00:00.000Z', datetime('now')),
        ('alias-mid', 'SYN-ALIAS-1', '缓冲液配体', 'OtherBrand', NULL, '细胞生物学', 'SYN-RANK-1 兼容', '常规配套说明', 50, 1, '2025-06-01T00:00:00.000Z', datetime('now')),
        ('name-mid', 'SYN-NAME-1', 'SYN-RANK-1 细胞血清补充剂', 'Thermo Fisher', 'Gibco', '细胞生物学', NULL, '常规配套说明', 60, 1, '2025-01-01T00:00:00.000Z', datetime('now')),
        ('sku-oldest', 'SYN-RANK-1', '专用实验试剂', 'OtherBrand', NULL, '细胞生物学', NULL, '基础说明', 90, 1, '2024-01-01T00:00:00.000Z', datetime('now'))
    `).run();

    const bySku = await ProductSearchService.search({ keyword: 'SYN-RANK-1' });
    expect(bySku.products.map((product) => product.catalogNumber)).toEqual([
      'SYN-RANK-1',
      'SYN-NAME-1',
      'SYN-ALIAS-1',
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

  it('enforces CD non-digit right boundaries and merges spaced CD queries', async () => {
    const db = getTestDb();
    const insert = db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, category, target, aliases, price, inStock, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, 100, 1, datetime('now'), datetime('now'))
    `);
    insert.run('cd4-1', 'SYN-CD4-1', 'Anti-CD4 antibody [SYN-1]', 'Abcam', '一抗', 'Cd4', null);
    insert.run('cd4-2', 'SYN-CD4-2', '小鼠CD4+ 细胞分选试剂盒', 'Biosharp', '样本制备和检测试剂盒', null, null);
    insert.run('cd44-1', 'SYN-CD44-1', 'CD44 Monoclonal Antibody', 'CST', '一抗', 'CD44', null);
    insert.run('cd40-1', 'SYN-CD40-1', 'Mouse CD40 Ligand ELISA Kit', 'Biosharp', 'ELISA试剂盒', null, null);
    insert.run('cd3-1', 'SYN-CD3-1', 'CD3 epsilon Monoclonal Antibody', 'CST', '一抗', 'CD3 epsilon', null);
    insert.run('cd31-1', 'SYN-CD31-1', 'CD31 (PECAM-1) Antibody', 'CST', '一抗', 'CD31', null);
    insert.run('cd36-1', 'SYN-CD36-1', 'CD36 Monoclonal Antibody', 'CST', '一抗', 'CD36', null);

    const cd4 = await ProductSearchService.search({ keyword: 'CD4' });
    expect(cd4.products.map((product) => product.catalogNumber).sort()).toEqual(['SYN-CD4-1', 'SYN-CD4-2']);

    const cd4Spaced = await ProductSearchService.search({ keyword: 'CD 4' });
    expect(cd4Spaced.products.map((product) => product.catalogNumber).sort()).toEqual(['SYN-CD4-1', 'SYN-CD4-2']);

    const mouseCd4 = await ProductSearchService.search({ keyword: '小鼠CD4' });
    expect(mouseCd4.products.map((product) => product.catalogNumber)).toEqual(['SYN-CD4-2']);

    const cd3 = await ProductSearchService.search({ keyword: 'CD3' });
    expect(cd3.products.map((product) => product.catalogNumber)).toEqual(['SYN-CD3-1']);
  });

  it('prevents GAPDH from expanding to Actin/Tubulin or description loading-control noise', async () => {
    const db = getTestDb();
    const insert = db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, category, target, description, price, inStock, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, 100, 1, datetime('now'), datetime('now'))
    `);
    insert.run('gapdh-1', 'SYN-GAPDH-1', 'GAPDH Rabbit mAb', 'CST', '一抗', 'GAPDH', '内参抗体');
    insert.run('actin-1', 'SYN-ACTIN-1', 'beta-Actin Rabbit mAb', 'CST', '一抗', 'beta-Actin', '内参抗体');
    insert.run('other-1', 'SYN-OTHER-1', 'Kinase X Rabbit mAb', 'CST', '一抗', 'MAPK8', 'WB 实验可用 GAPDH 作为内参对照');

    const gapdh = await ProductSearchService.search({ keyword: 'GAPDH' });
    expect(gapdh.products.map((product) => product.catalogNumber)).toEqual(['SYN-GAPDH-1']);

    const loadingControl = await ProductSearchService.search({ keyword: '内参' });
    expect(loadingControl.products.slice(0, 2).map((product) => product.catalogNumber).sort()).toEqual(['SYN-ACTIN-1', 'SYN-GAPDH-1']);
  });

  it('matches pasted CAS formats and catalog numbers with #, prefixes, or omitted punctuation', async () => {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, category, casNumber, price, inStock, createdAt, updatedAt)
      VALUES
        ('cas-dmso', '1.16743.6025', '二甲基亚砜 (DMSO)', 'Sigma-Aldrich', '化学试剂', '67-68-5', 100, 1, datetime('now'), datetime('now')),
        ('cst-9101', '9101S', 'Phospho-MAPK Antibody', 'CST', '一抗', NULL, 100, 1, datetime('now'), datetime('now')),
        ('cst-69101', '69101S', 'Other Protein Antibody', 'CST', '一抗', NULL, 100, 1, datetime('now'), datetime('now')),
        ('ab-19101', 'SYN19101', 'Unrelated Protein Antibody', 'Abcepta', '一抗', NULL, 100, 1, datetime('now'), datetime('now')),
        ('hyp-1', 'BAHA-00001-A', 'Synthetic Hyphen Reagent', 'Biosharp', '化学试剂', NULL, 100, 1, datetime('now'), datetime('now'))
    `).run();

    for (const casQuery of ['67-68-5', 'CAS:67-68-5', 'CAS号：67-68-5', '67–68–5', '67 68 5', '67685', '000067-68-5']) {
      const res = await ProductSearchService.search({ keyword: casQuery });
      expect(res.products.map((product) => product.catalogNumber)).toEqual(['1.16743.6025']);
    }

    const hash9101 = await ProductSearchService.search({ keyword: '#9101' });
    expect(hash9101.products[0].catalogNumber).toBe('9101S');
    const cst9101 = await ProductSearchService.search({ keyword: 'CST#9101' });
    expect(cst9101.products[0].catalogNumber).toBe('9101S');
    const baseSkuRank = await ProductSearchService.search({ keyword: '9101' });
    expect(baseSkuRank.products[0].catalogNumber).toBe('9101S');

    await expect(ProductSearchService.search({ keyword: '货号:SYN-FBS-500' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: 'SYN-FBS-500' })],
    });
    await expect(ProductSearchService.search({ keyword: 'BAHA00001A' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: 'BAHA-00001-A' })],
    });
    await expect(ProductSearchService.search({ keyword: '1167436025' })).resolves.toMatchObject({
      products: [expect.objectContaining({ catalogNumber: '1.16743.6025' })],
    });
  });

  it('bridges Greek/hyphen biological names and ranks boundary matches ahead of longer substrings', async () => {
    const db = getTestDb();
    const insert = db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, category, target, price, inStock, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, 100, 1, datetime('now'), datetime('now'))
    `);
    insert.run('bactin-cn', 'SYN-ACTB-1', 'β-Actin 内参抗体', 'Biosharp', '一抗', null);
    insert.run('bactin-en', 'SYN-ACTB-2', 'beta-Actin Rabbit mAb', 'CST', '一抗', 'beta-Actin');
    insert.run('pdl1-1', 'SYN-PDL1-1', 'PD-L1 Monoclonal Antibody', 'CST', '一抗', 'PD-L1');
    insert.run('pdl1-2', 'SYN-PDL1-2', 'PDL1 Antibody', 'Abcepta', '一抗', null);
    insert.run('cd274-1', 'SYN-CD274-1', 'Anti-mouse CD274 Antibody', 'Biosharp', '一抗', 'CD274');
    insert.run('tnfa-real', 'SYN-TNFA-1', 'Anti-TNF-α Antibody', 'Abcam', '一抗', 'TNF');
    insert.run('tnfaip3', 'SYN-TNFAIP3-1', 'A20/TNFAIP3 Antibody', 'CST', '一抗', 'A20/TNFAIP3');

    const byGreekActin = await ProductSearchService.search({ keyword: 'β-actin' });
    expect(byGreekActin.products.map((product) => product.catalogNumber).sort()).toEqual(['SYN-ACTB-1', 'SYN-ACTB-2']);

    const byLatinActin = await ProductSearchService.search({ keyword: 'beta-actin' });
    expect(byLatinActin.products.map((product) => product.catalogNumber).sort()).toEqual(['SYN-ACTB-1', 'SYN-ACTB-2']);

    const byPdl1 = await ProductSearchService.search({ keyword: 'PD-L1' });
    expect(byPdl1.products.map((product) => product.catalogNumber).sort()).toEqual(['SYN-CD274-1', 'SYN-PDL1-1', 'SYN-PDL1-2']);

    const byTnfAlpha = await ProductSearchService.search({ keyword: 'TNF alpha' });
    expect(byTnfAlpha.products[0].catalogNumber).toBe('SYN-TNFA-1');

    const byTnfa = await ProductSearchService.search({ keyword: 'TNFa' });
    expect(byTnfa.products[0].catalogNumber).toBe('SYN-TNFA-1');
  });

  it('bridges microbiology media abbreviations via FTS5 canonical concepts without substring or SKU noise', async () => {
    const db = getTestDb();
    const insert = db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, category, subcategory, target, aliases, price, inStock, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 100, 1, datetime('now'), datetime('now'))
    `);
    insert.run('pda-no-agar', 'SYN-BL3282A', 'SYN-BL3282A PDA培养基(不含琼脂)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('pda-agar', 'SYN-BL3283A', 'SYN-BL3283A PDA培养基(含琼脂)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('pda-both', 'SYN-BM0015A', 'SYN-BM0015A 马铃薯葡萄糖琼脂(PDA)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('pda-hb', 'SYN-HB0233', '马铃薯葡萄糖琼脂', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('pda-hb-chl', 'SYN-HB0233-5', '马铃薯葡萄糖琼脂(含氯霉素)', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('pda-mpda', 'SYN-HB9153', '改良马铃薯葡萄糖琼脂（mPDA)', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('pd-water', 'SYN-BM0104A', 'SYN-BM0104A 马铃薯葡萄糖水（PD水）', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-ntpdase', 'SYN-14481S', 'CD39/NTPDase 1 Rabbit mAb', 'CST', '一抗', '单抗和重组抗体', 'CD39', 'TPDA');
    insert.run('noise-gnpda1', 'SYN-GNPDA1', 'GNPDA1 Antibody', 'Abcepta', '一抗', '重组多抗和传统多抗', null, null);
    insert.run('noise-pdap1', 'SYN-PDAP1', 'PDAP1 Antibody', 'CST', '一抗', '重组多抗和传统多抗', null, null);
    insert.run('noise-cpda', 'SYN-CPDA1', 'CPDA-1抗凝剂(无菌)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-ypda', 'SYN-YPDA', 'YPDA培养基', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-ppda', 'SYN-PPDA', 'cis-PPDA, NMDA antagonist', 'Abcam', '生化试剂', null, null, null);
    insert.run('pdb-brush', 'BS-PDB-120', 'BS-PDB-120 培养皿刷小号', 'Biosharp', '合成材料', '细胞培养耗材', null, null);
    insert.run('lb-media', 'SYN-BL1056A', 'SYN-BL1056A LB液体培养基（干粉）', 'Biosharp', '化学试剂', null, null, null);
    insert.run('lb-centrifuge', 'LB-CM-G18R', '高速冷冻离心机', 'LABGIC', '仪器设备', '离心机', null, null);
    insert.run('pca-real', 'SYN-HB0101', '平板计数琼脂（PCA）', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('pca-en', 'SYN-PCA-EN', 'Plate Count Agar', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-pcar', 'SYN-PCAR', 'PCAR Antibody', 'Abcepta', '一抗', null, null, null);
    insert.run('emb-hb', 'SYN-HB0107', '伊红美蓝琼脂', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('emb-bs', 'SYN-BM0011A', 'SYN-BM0011A 伊红美蓝琼脂(EMB)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-membrane', 'SYN-MEMB', 'Immobilon-P PVDF Membrane', 'Sigma-Aldrich', '耗材', null, null, null);
    insert.run('sda-bs', 'SYN-BM0094A', 'SYN-BM0094A 沙氏葡萄糖琼脂培养基(沙氏琼脂)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('sda-hb', 'SYN-HB0235', '沙氏琼脂培养基（含氯霉素）', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('noise-sdad1', 'SYN-SDAD1', 'SDAD1 Antibody', 'Abcepta', '一抗', null, null, null);
    insert.run('na-hb', 'SYN-HB0109', '营养琼脂', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('noise-nacl', 'SYN-NACL', 'NaCl 氯化钠', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-rna', 'SYN-RNA', 'RNA提取试剂盒', 'Biosharp', '分子生物学', null, null, null);
    insert.run('bs-media', 'SYN-BS-AGAR', '亚硫酸铋琼脂', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('bs-sku-noise', 'BS-02-CFC-A', 'BS-02-CFC 2ml程序降温盒', 'Biosharp', '合成材料', null, null, null);
    insert.run('noise-bsa', 'SYN-BSA', 'BSA 牛血清白蛋白', 'Biosharp', '生化试剂', null, null, null);
    insert.run('tb-media', 'SYN-BL1176A', 'SYN-BL1176A TB培养基粉剂(Terrific Broth)', 'Biosharp', '化学试剂', null, null, null);
    insert.run('noise-tbe', 'SYN-TBE', 'TBE电泳缓冲液', 'Biosharp', '化学试剂', null, null, null);
    insert.run('bhi-hb', 'SYN-HB8297-1', '脑心浸液肉汤', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('ftg-hb', 'SYN-HB5190-5', '硫乙醇酸盐流体培养基', '青岛海博', '微生物学', '干粉培养基', null, null);
    insert.run('ct-smac-hb', 'SYN-HBPM08', '改良山梨醇麦康凯琼脂平板', '青岛海博', '微生物学', '即用型培养基', null, null);

    const pdaRes = await ProductSearchService.search({ keyword: 'pda', limit: 20 });
    const pdaSkus = pdaRes.products.map((product) => product.catalogNumber);
    expect(pdaSkus).toEqual(expect.arrayContaining([
      'SYN-BL3282A', 'SYN-BL3283A', 'SYN-BM0015A', 'SYN-HB0233', 'SYN-HB0233-5', 'SYN-HB9153', 'SYN-BM0104A',
    ]));
    for (const noiseSku of ['SYN-14481S', 'SYN-GNPDA1', 'SYN-PDAP1', 'SYN-CPDA1', 'SYN-YPDA', 'SYN-PPDA']) {
      expect(pdaSkus).not.toContain(noiseSku);
    }
    const pdWaterIdx = pdaSkus.indexOf('SYN-BM0104A');
    expect(pdWaterIdx).toBeGreaterThan(pdaSkus.indexOf('SYN-BL3282A'));
    expect(pdWaterIdx).toBeGreaterThan(pdaSkus.indexOf('SYN-HB0233'));

    expect((await ProductSearchService.search({ keyword: 'mPDA' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-HB9153']);
    expect((await ProductSearchService.search({ keyword: 'YPDA' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-YPDA']);
    expect((await ProductSearchService.search({ keyword: 'CPDA-1' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-CPDA1']);
    expect((await ProductSearchService.search({ keyword: 'PDB' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-BM0104A']);
    expect((await ProductSearchService.search({ keyword: 'BS-PDB' })).products.map((p) => p.catalogNumber)).toEqual(['BS-PDB-120']);
    expect((await ProductSearchService.search({ keyword: 'LB' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-BL1056A']);
    expect((await ProductSearchService.search({ keyword: 'LB-CM' })).products.map((p) => p.catalogNumber)).toEqual(['LB-CM-G18R']);
    expect((await ProductSearchService.search({ keyword: 'PCA' })).products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-HB0101', 'SYN-PCA-EN']);
    expect((await ProductSearchService.search({ keyword: 'EMB' })).products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-BM0011A', 'SYN-HB0107']);
    expect((await ProductSearchService.search({ keyword: 'SDA' })).products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-BM0094A', 'SYN-HB0235']);
    expect((await ProductSearchService.search({ keyword: 'NA' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-HB0109']);
    expect((await ProductSearchService.search({ keyword: 'BS' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-BS-AGAR']);
    expect((await ProductSearchService.search({ keyword: 'TB' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-BL1176A']);
    expect((await ProductSearchService.search({ keyword: 'BHI' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-HB8297-1']);
    expect((await ProductSearchService.search({ keyword: 'FTG' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-HB5190-5']);
    expect((await ProductSearchService.search({ keyword: 'CT-SMAC' })).products.map((p) => p.catalogNumber)).toEqual(['SYN-HBPM08']);

    // Negation isolation: searching 马铃薯葡萄糖琼脂 skips 不含琼脂 while pda/马铃薯葡萄糖培养基 includes it
    const pdaAgarRes = await ProductSearchService.search({ keyword: '马铃薯葡萄糖琼脂', limit: 20 });
    expect(pdaAgarRes.products.map((p) => p.catalogNumber)).not.toContain('SYN-BL3282A');
    expect(pdaAgarRes.products.map((p) => p.catalogNumber)).toEqual(expect.arrayContaining(['SYN-BL3283A', 'SYN-HB0233']));
    const pdaMediaRes = await ProductSearchService.search({ keyword: '马铃薯葡萄糖培养基', limit: 20 });
    expect(pdaMediaRes.products.map((p) => p.catalogNumber)).toEqual(expect.arrayContaining(['SYN-BL3282A', 'SYN-BL3283A', 'SYN-HB0233']));
  });

  it('standardizes bilingual CN/EN queries, isolates negated ingredients, and bridges cross-brand CAS names', async () => {
    const db = getTestDb();
    const insert = db.prepare(`
      INSERT INTO Product (id, catalogNumber, casNumber, name, brand, category, price, inStock, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, 100, 1, datetime('now'), datetime('now'))
    `);
    insert.run('recomb-en', 'SYN-REC-1', null, 'Recombinant Human IL-6 Protein', 'Abcam', '重组蛋白');
    insert.run('inhib-en', 'SYN-INH-1', null, 'Kinase Inhibitor Cocktail', 'CST', '生化试剂');
    insert.run('inhib-cn', 'SYN-INH-2', null, '蛋白酶抑制剂混合物', 'Biosharp', '生化试剂');
    insert.run('agarose-en', 'SYN-AGAR-EN', null, 'Low Melting Agarose', 'Sigma-Aldrich', '分子生物学');
    insert.run('agarose-cn', 'SYN-AGAR-CN', null, '电泳级琼脂糖', 'Biosharp', '分子生物学');
    insert.run('edta-real', 'SYN-EDTA-1', '60-00-4', '0.5M EDTA缓冲液 (pH 8.0)', 'Biosharp', '化学试剂');
    insert.run('edta-free-cn', 'SYN-NOEDTA-1', null, '蛋白酶抑制剂（不含EDTA）', 'Biosharp', '生化试剂');
    insert.run('edta-free-en', 'SYN-NOEDTA-2', null, 'Protease Inhibitor Cocktail (EDTA-free)', 'Roche', '生化试剂');
    // Same-CAS cross-brand bilingual bridge
    insert.run('cas-cn', 'SYN-CAS-CN', '57-50-1', '分析纯蔗糖', 'Sigma-Aldrich', '化学试剂');
    insert.run('cas-en', 'SYN-CAS-EN', '57-50-1', 'UltraPure Crystal Sugar X', 'Thermo Fisher', '化学试剂');

    // Bilingual CN <-> EN
    expect((await ProductSearchService.search({ keyword: '重组蛋白' })).products.map((p) => p.catalogNumber)).toContain('SYN-REC-1');
    expect((await ProductSearchService.search({ keyword: '抑制剂' })).products.map((p) => p.catalogNumber).sort()).toEqual(
      expect.arrayContaining(['SYN-INH-1', 'SYN-INH-2']),
    );
    expect((await ProductSearchService.search({ keyword: 'inhibitor' })).products.map((p) => p.catalogNumber).sort()).toEqual(
      expect.arrayContaining(['SYN-INH-1', 'SYN-INH-2']),
    );
    expect((await ProductSearchService.search({ keyword: '琼脂糖' })).products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-AGAR-CN', 'SYN-AGAR-EN']);
    expect((await ProductSearchService.search({ keyword: 'agarose' })).products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-AGAR-CN', 'SYN-AGAR-EN']);

    // Negation isolation
    const edtaPos = await ProductSearchService.search({ keyword: 'EDTA' });
    expect(edtaPos.products.map((p) => p.catalogNumber)).toEqual(['SYN-EDTA-1']);
    const edtaNegCn = await ProductSearchService.search({ keyword: '不含EDTA' });
    expect(edtaNegCn.products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-NOEDTA-1', 'SYN-NOEDTA-2']);
    const edtaNegEn = await ProductSearchService.search({ keyword: 'EDTA-free' });
    expect(edtaNegEn.products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-NOEDTA-1', 'SYN-NOEDTA-2']);

    // Cross-brand same-CAS enrichment bridges arbitrary names sharing CAS 57-50-1
    const sameCas = await ProductSearchService.search({ keyword: '蔗糖' });
    expect(sameCas.products.map((p) => p.catalogNumber).sort()).toEqual(['SYN-CAS-CN', 'SYN-CAS-EN']);

    // Admin FTS5 stays strict (no synonym expansion)
    const adminAgarose = await ProductSearchService.search({ keyword: 'agarose' }, { scope: 'admin' });
    expect(adminAgarose.products.map((p) => p.catalogNumber)).toEqual(['SYN-AGAR-EN']);
  });
});
