import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/products/filters/route';
import { buildDynamicFilterData, fetchProductFiltersCached, type FilterData } from '@/lib/product-filter-cache';
import { ProductSearchService } from '@/lib/product-search';
import { clearSearchDictionaryCache } from '@/lib/product-search-fuzzy';
import { buildProductSearchQuery, productSearchParamsFromUrl, type ProductSearchParams } from '@/lib/product-search-contract';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

vi.mock('@/lib/auth', () => ({ auth: async () => null }));
vi.mock('next/cache', () => ({
  unstable_cache: (build: () => unknown) => build,
  revalidateTag: vi.fn(),
}));
vi.mock('@/lib/ephemeral-store', () => ({
  isRedisEphemeralStoreConfigured: () => false,
  getEphemeralStore: vi.fn(),
}));

const productDefaults = {
  category: '一抗', subcategory: null as string | null, type: null as string | null,
  brand: 'Fixture Brand', subBrand: null as string | null, host: null as string | null,
  applications: '[]', reactivity: '[]', speciesReactivity: null as string | null,
  storageTemp: null as string | null, purity: null as string | null,
  inStock: 1, stockQuantity: -1, promotion: 0, hazardous: 0, deletedAt: null as string | null,
};

function product(id: string, values: Partial<typeof productDefaults> & { name?: string; catalogNumber?: string } = {}) {
  getTestDb().prepare(`
    INSERT INTO Product (id, name, catalogNumber, category, subcategory, type, brand, subBrand, host,
      applications, reactivity, speciesReactivity, storageTemp, purity, inStock, stockQuantity,
      promotion, hazardous, deletedAt, price, updatedAt)
    VALUES (@id, @name, @catalogNumber, @category, @subcategory, @type, @brand, @subBrand,
      @host, @applications, @reactivity, @speciesReactivity, @storageTemp, @purity, @inStock,
      @stockQuantity, @promotion, @hazardous, @deletedAt, 10, CURRENT_TIMESTAMP)
  `).run({ ...productDefaults, name: `Fixture ${id}`, catalogNumber: id, ...values, id });
}

function attribute(id: string, productId: string, key: string, value: string, normalizedValue: string | null) {
  getTestDb().prepare(`
    INSERT INTO ProductAttribute (id, productId, key, label, value, normalizedValue, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).run(id, productId, key, key, value, normalizedValue);
}

function options(data: FilterData, key: string) {
  return data.facets.find((facet) => facet.key === key)?.options ?? [];
}

function optionCounts(data: FilterData, key: string) {
  return Object.fromEntries(options(data, key).map(({ value, count }) => [value, count]));
}

async function total(params: ProductSearchParams) {
  return (await ProductSearchService.search(params, { deduplicateVariants: false })).pagination.total;
}

describe('product filter facets backed by SQLite', () => {
  beforeAll(() => { getTestDb(); });
  beforeEach(() => {
    clearSearchDictionaryCache();
    clearAllTables(getTestDb());
  });
  afterAll(() => { closeTestDb(); });

  it('merges distinct species across both fields, handles invalid JSON, and matches precise tokens across languages', async () => {
    const category = 'ELISA试剂盒';
    product('p1', { category, type: '靶标 A', reactivity: '["Human; Mouse", "人"]', speciesReactivity: '小鼠;人' });
    product('p2', { category, type: '靶标 B', speciesReactivity: '小鼠 / Human' });
    product('p3', { category, type: '靶标 A', reactivity: '["Non-Human", "Crater"]' });
    product('p4', { category, reactivity: '["Human",broken]', name: '合成细胞因子和趋化因子试剂盒' });
    product('p5', { category, speciesReactivity: '兔' });

    const data = await buildDynamicFilterData({ category });
    expect(data.resolvedContext).toMatchObject({ mode: 'explicit', profileKey: category });
    expect(data.facets.find(({ key }) => key === 'type')?.label).toBe('检测靶标');
    expect(optionCounts(data, 'type')).toMatchObject({ '靶标 A': 2, '细胞因子和趋化因子': 1 });
    expect(optionCounts(data, 'species')).toEqual({ Human: 2, Mouse: 2, Rabbit: 1, 'Non-Human': 1, Crater: 1 });
    expect(options(data, 'species').find(({ value }) => value === 'Human')?.label).toBe('人 (Human)');
    await expect(total({ category, speciesReactivities: ['Rat'] })).resolves.toBe(0);
    expect(options(await buildDynamicFilterData({ category, speciesReactivities: ['Rat'] }), 'species'))
      .toContainEqual({ value: 'Rat', label: '大鼠 (Rat)', count: 0, selected: true });
    await expect(total({ category, speciesReactivities: ['人'] })).resolves.toBe(2);
    await expect(total({ category, reactivities: ['兔'] })).resolves.toBe(1);

    const query = new URLSearchParams({ cat: category, q: 'Fixture', reactivity: '人', species: 'Human,小鼠' });
    const response = await GET(new NextRequest(`http://localhost/api/products/filters?${query}`));
    expect(response.status).toBe(200);
    const payload: FilterData = await response.json();
    expect(options(payload, 'species').filter(({ selected }) => selected).map(({ value }) => value).sort()).toEqual(['Human', 'Mouse']);
    await expect(total(productSearchParamsFromUrl(query))).resolves.toBe(2);
  });

  it('infers antibody and consumables contexts from filtered category distribution, then uses the mixed profile', async () => {
    product('antibody-1', { name: 'Fixture antibody', host: 'Rabbit' });
    product('antibody-2', { name: 'Fixture antibody', host: 'Mouse' });
    product('antibody-3', { name: 'Fixture antibody', host: 'Rabbit' });
    product('antibody-other', { name: 'Fixture antibody', category: '合成材料' });
    product('consumable-1', { name: 'Fixture consumable', category: '合成材料' });
    product('consumable-2', { name: 'Fixture consumable', category: '材料合成' });
    product('consumable-3', { name: 'Fixture consumable', category: '合成材料' });
    product('consumable-other', { name: 'Fixture consumable', category: 'ELISA试剂盒' });
    expect((await buildDynamicFilterData({ keyword: 'antibody' })).resolvedContext)
      .toMatchObject({ mode: 'inferred', profileKey: '一抗' });
    expect((await buildDynamicFilterData({ keyword: 'consumable' })).resolvedContext)
      .toMatchObject({ mode: 'inferred', profileKey: '合成材料' });
    const mixed = await fetchProductFiltersCached();
    expect(mixed.resolvedContext.mode).toBe('mixed');
    expect(optionCounts(mixed, 'category')).toEqual({ 合成材料: 4, 一抗: 3, ELISA试剂盒: 1 });
    expect(productSearchParamsFromUrl(new URLSearchParams({ cat: '材料合成' })).category).toBe('合成材料');
    expect(await total({ category: '材料合成' })).toBe(4);
    expect(await total({ category: '合成材料' })).toBe(4);
  });

  it('uses sibling host options with OR within a group and retains the other dimensions', async () => {
    product('p1', { host: 'Rabbit', applications: '["WB:validated"]' });
    product('p2', { host: 'Mouse', applications: '["WB"]' });
    product('p3', { host: 'Goat', applications: '["FC"]' });
    product('p4', { host: 'Rabbit', applications: '["IHC"]' });

    const filters = { category: '一抗', hosts: ['Rabbit', 'Missing'], applications: ['WB'] };
    const data = await buildDynamicFilterData(filters);
    expect(optionCounts(data, 'host')).toEqual({ Rabbit: 1, Mouse: 1, Missing: 0 });
    expect(options(data, 'host').filter(({ selected }) => selected).map(({ value }) => value)).toEqual(['Rabbit', 'Missing']);
    expect(optionCounts(data, 'application')).toEqual({ WB: 1, IHC: 1 });
    await expect(total({ ...filters, hosts: ['Rabbit', 'Mouse'] })).resolves.toBe(2);

    const empty = await buildDynamicFilterData({ ...filters, keyword: 'no match', inStockOnly: true });
    expect(options(empty, 'host')).toEqual([
      { value: 'Missing', label: 'Missing', count: 0, selected: true },
      { value: 'Rabbit', label: 'Rabbit', count: 0, selected: true },
    ]);
    expect(optionCounts(empty, 'availability')).toEqual({ inStock: 0 });
  });

  it('rolls IHC-P and IHC-Fr counts into IHC once per product and keeps search parity', async () => {
    product('p1', { applications: '["IHC-P"]' });
    product('p2', { applications: '["IHC-Fr"]' });
    product('p3', { applications: '["IHC-P", "IHC-Fr"]' });
    product('p4', { applications: '["IHC", "IHC-P", "IHC Leica Bond"]' });
    product('p5', { applications: '["IF", "ICC/IF", "SDS-PAGE", "eCLIP"]' });

    const data = await buildDynamicFilterData({ category: '一抗' });
    expect(optionCounts(data, 'application')).toEqual({
      IHC: 4,
      'IHC-P': 3,
      'IHC-Fr': 2,
      'IF/ICC': 1,
      eCLIP: 1,
    });
    expect(data.applications).toEqual(expect.arrayContaining(['IHC', 'IHC-P', 'IHC-Fr', 'IF/ICC', 'eCLIP']));
    expect(data.applications).not.toContain('SDS-PAGE');
    expect(data.applications).not.toContain('IF');
    expect(data.applications).not.toContain('ICC/IF');

    await expect(total({ category: '一抗', applications: ['IHC'] })).resolves.toBe(4);
    await expect(total({ category: '一抗', applications: ['IHC-P'] })).resolves.toBe(3);
    await expect(total({ category: '一抗', applications: ['IHC-Fr'] })).resolves.toBe(2);
    await expect(total({ category: '一抗', applications: ['IF/ICC'] })).resolves.toBe(1);
    await expect(total({ category: '一抗', applications: ['eCLIP'] })).resolves.toBe(1);
  });

  it('keeps an active known option removable when the inferred profile becomes mixed', async () => {
    product('p1', { host: 'Rabbit' });
    product('p2', { host: 'Rabbit' });
    product('p3', { host: 'Mouse' });
    product('p4', { host: 'Mouse', category: '合成材料' });
    expect((await fetchProductFiltersCached()).resolvedContext.profileKey).toBe('一抗');
    const filtered = await buildDynamicFilterData({ hosts: ['Mouse'] });
    expect(filtered.resolvedContext.mode).toBe('mixed');
    expect(options(filtered, 'host')).toEqual([{ value: 'Mouse', label: 'Mouse', count: 2, selected: true }]);
    const explicit = await buildDynamicFilterData({ category: '合成材料', hosts: ['Mouse'] });
    expect(options(explicit, 'host')).toEqual([]);
  });

  it('counts distinct products per registered attribute and keeps search parity for legacy and normalized values', async () => {
    product('p1', { category: '合成材料' });
    product('p2', { category: '合成材料' });
    product('p3', { category: '合成材料' });
    attribute('a1', 'p1', 'material', 'Polypropylene', 'polypropylene');
    attribute('a2', 'p1', 'material', 'PP', 'polypropylene');
    attribute('a3', 'p2', 'material', 'Polystyrene', 'polystyrene');
    attribute('a4', 'p3', 'material', 'POLYPROPYLENE', null);
    attribute('a5', 'p2', 'material', 'POLYPROPYLENE', 'special additive');
    attribute('a6', 'p1', 'volume', '1,000 µL', '1,000 µl');
    attribute('a7', 'p2', 'volume', '100 µL', '100 µl');
    attribute('a8', 'p3', 'foreign', 'Hidden attribute', null);
    const data = await buildDynamicFilterData({ category: '合成材料' });
    expect(optionCounts(data, 'attr.material')).toEqual({ polypropylene: 3, polystyrene: 1, 'special additive': 1 });
    expect(data.facets.some(({ key }) => key === 'attr.foreign')).toBe(false);

    const filter = { category: '合成材料', attributes: { material: ['polypropylene'], volume: ['1,000 µl'] } };
    const parsed = productSearchParamsFromUrl(buildProductSearchQuery(filter));
    expect(parsed.attributes).toEqual(filter.attributes);
    await expect(total(parsed)).resolves.toBe(1);
    const filtered = await buildDynamicFilterData(parsed);
    expect(optionCounts(filtered, 'attr.material')).toEqual({ polypropylene: 1 });
    expect(optionCounts(filtered, 'attr.volume')).toEqual({ '1,000 µl': 1, '100 µl': 1 });

    product('x1', { category: '二抗' });
    product('x2', { category: '二抗' });
    attribute('a9', 'x1', 'conjugate', 'Tag Q', 'tag q');
    attribute('a10', 'x2', 'conjugate', 'Tag R', null);
    expect(optionCounts(await buildDynamicFilterData({ category: '二抗' }), 'attr.conjugate')).toEqual({ 'tag q': 1, 'tag r': 1 });
  });

  it('uses normalized attribute labels across suppliers and matches both normalized and legacy rows', async () => {
    product('p1', { brand: 'Fixture Supplier A' });
    product('p2', { brand: 'Fixture Supplier B' });
    product('p3', { brand: 'Fixture Supplier C' });
    attribute('a1', 'p1', 'clonality', 'Polyclonal Antibody', '多克隆');
    attribute('a2', 'p2', 'clonality', 'Rabbit Polyclonal', '多克隆');
    attribute('a3', 'p3', 'clonality', '多克隆', null);
    attribute('a4', 'p1', 'isotype', 'Immunoglobulin G1', ' IgG1 ');
    attribute('a5', 'p2', 'isotype', 'igg1', null);

    const query = new URLSearchParams({ cat: '一抗', 'attr.clonality': '多克隆' });
    const params = productSearchParamsFromUrl(query);
    await expect(total(params)).resolves.toBe(3);
    // A single-option facet is shown once selected.
    const data = await buildDynamicFilterData(params);
    expect(options(data, 'attr.clonality')).toEqual([
      { value: '多克隆', label: '多克隆', count: 3, selected: true },
    ]);
    const isotypeData = await buildDynamicFilterData({ category: '一抗', attributes: { isotype: ['igg1'] } });
    expect(options(isotypeData, 'attr.isotype')).toEqual([
      { value: 'igg1', label: 'IgG1', count: 2, selected: true },
    ]);
  });

  it('matches the legacy type fallback, compound complement, and SQLite application patterns', async () => {
    const compound = { category: '分子生物学', subcategory: '小分子化合物' };
    product('cmp1', { ...compound, name: 'Fixture 抑制剂' });
    product('cmp2', compound);
    product('cmp3', { ...compound, type: '激动剂' });
    product('cmp4', { ...compound, type: '拮抗剂' });
    const types = await buildDynamicFilterData(compound);
    expect(optionCounts(types, 'type')).toEqual({ 抑制剂: 1, 其它化合物: 1, 激动剂: 1, 拮抗剂: 1 });
    await expect(total({ ...compound, productTypes: ['其它化合物', '激动剂'], productType: '激动剂' })).resolves.toBe(2);

    product('a1', { applications: '["WB_A"]' });
    product('a2', { applications: '["WBXA"]' });
    const applications = await buildDynamicFilterData({ category: '一抗' });
    expect(optionCounts(applications, 'application').WB_A).toBe(1);
    expect(await total({ category: '一抗', applications: ['WB_A'] })).toBe(1);
  });

  it('deduplicates casing and synonym variants across applications, host, species, purity, and attributes with search parity', async () => {
    product('r1', {
      host: 'Polyclonal, Rabbit,IgG',
      applications: '["Target/Specificity","Purification","Western Blotting","Sandwich ELISA","Dot blot"]',
      reactivity: '["Mk"]',
      purity: 'affinity purified by Protein A',
    });
    product('r2', {
      host: 'mouse',
      applications: '["WB","I-ELISA","Dot Blot","Cut&Tag"]',
      reactivity: '["Monkey"]',
      purity: 'Affinity purification Protein A',
    });
    product('r3', {
      host: 'Mouse',
      applications: '["Sandwich","sELISA","CUT&Tag","CHIP"]',
      reactivity: '["D. melanogaster"]',
      purity: '> 95% as analyzed by SDS-PAGE',
    });
    product('r4', {
      host: 'Recombinant',
      applications: '["ChIP","IF","Flow Cyt (Intra)","BL"]',
      reactivity: '["All Species Expected"]',
      purity: '> 95% as determined by Bis-Tris PAGE > 95% as determined by HPLC',
    });
    attribute('iso1', 'r1', 'isotype', 'N.T.', null);
    attribute('iso2', 'r2', 'isotype', 'IgG1', 'IgG1');
    attribute('iso3', 'r3', 'isotype', 'Antibody Reactive Against Recombinant Protein Produced in E. coli for Immunogen', null);
    attribute('iso4', 'r4', 'isotype', 'IgG2a', 'IgG2a');

    product('c1', { category: '化学试剂', purity: '>=98.0%' });
    product('c2', { category: '化学试剂', purity: '≥99.5%' });
    product('c3', { category: '化学试剂', purity: '≥85%' });
    product('c4', { category: '化学试剂', purity: '≤0.03%' });
    product('c5', { category: '化学试剂', purity: '分析纯' });
    product('pr1', { category: '蛋白和细胞系', purity: 'affinity purified by Protein A' });
    product('pr2', { category: '蛋白和细胞系', purity: 'Affinity purification Protein A' });
    product('pr3', { category: '蛋白和细胞系', purity: '> 95% as analyzed by SDS-PAGE' });
    product('pr4', { category: '蛋白和细胞系', purity: '> 95% as determined by Bis-Tris PAGE > 95% as determined by HPLC' });

    const abData = await buildDynamicFilterData({ category: '一抗' });
    expect(optionCounts(abData, 'application')).toEqual({
      ELISA: 3, WB: 2, 'Dot Blot': 2, 'CUT&Tag': 2, ChIP: 2, 'IF/ICC': 1, 'Flow Cytometry': 1,
    });
    expect(optionCounts(abData, 'host')).toEqual({ Mouse: 2, Rabbit: 1 });
    expect(optionCounts(abData, 'species')).toEqual({ Monkey: 2, Drosophila: 1, 通用: 1 });
    expect(optionCounts(abData, 'attr.isotype')).toEqual({ igg1: 1, igg2a: 1 });

    await expect(total({ category: '一抗', applications: ['ELISA'] })).resolves.toBe(3);
    await expect(total({ category: '一抗', applications: ['IF'] })).resolves.toBe(1);
    await expect(total({ category: '一抗', applications: ['CUT&Tag'] })).resolves.toBe(2);
    await expect(total({ category: '一抗', applications: ['ChIP'] })).resolves.toBe(2);
    await expect(total({ category: '一抗', hosts: ['Mouse'] })).resolves.toBe(2);
    await expect(total({ category: '一抗', hosts: ['Rabbit'] })).resolves.toBe(1);
    await expect(total({ category: '一抗', purities: ['>95%'] })).resolves.toBe(2);

    const proteinData = await buildDynamicFilterData({ category: '蛋白和细胞系' });
    expect(optionCounts(proteinData, 'purity')).toEqual({
      '≥95%': 2, '≥90%': 2, 'Protein A Affinity': 2,
    });
    await expect(total({ category: '蛋白和细胞系', purities: ['Protein A Affinity'] })).resolves.toBe(2);
    await expect(total({ category: '蛋白和细胞系', purities: ['≥95%'] })).resolves.toBe(2);

    const chemData = await buildDynamicFilterData({ category: '化学试剂' });
    expect(options(chemData, 'purity').map(({ value, label, count }) => [value, label, count])).toEqual([
      ['≥99%', '≥99%', 1],
      ['≥98%', '≥98%', 2],
      ['≥95%', '≥95%', 2],
      ['≥90%', '≥90%', 2],
      ['<90%', '90% 以下', 1],
      ['分析纯', '分析纯', 1],
    ]);
    await expect(total({ category: '化学试剂', purities: ['≥99%'] })).resolves.toBe(1);
    await expect(total({ category: '化学试剂', purities: ['≥98%'] })).resolves.toBe(2);
    await expect(total({ category: '化学试剂', purities: ['<90%'] })).resolves.toBe(1);
    await expect(total({ category: '化学试剂', purities: ['85%-90%'] })).resolves.toBe(1);
    await expect(total({ category: '化学试剂', purities: ['95%-99%'] })).resolves.toBe(1);
    await expect(total({ category: '化学试剂', purities: ['≤90%'] })).resolves.toBe(1);

    const customRangeData = await buildDynamicFilterData({ category: '化学试剂', purities: ['85%-90%'] });
    expect(options(customRangeData, 'purity')).toContainEqual({
      value: '85%-90%', label: '85%–90%', count: 1, selected: true,
    });
  });

  it('parses ordinary CSV and preserves literal commas, quotes, and attribute keys', async () => {
    product('p1');
    attribute('a1', 'p1', '__proto__', 'One "quoted", value', null);
    attribute('a2', 'p1', 'fixture.unit', 'Unit, A', null);
    const attributes = Object.fromEntries([
      ['__proto__', ['One "quoted", value']],
      ['fixture.unit', ['Unit, A']],
    ]);
    const params = buildProductSearchQuery({ productType: 'First', productTypes: ['First', 'Second'], attributes });
    params.set('attr.empty', ', ');
    expect(params.get('type')).toBe('First,Second');
    const parsed = productSearchParamsFromUrl(params);
    expect(parsed.productTypes).toEqual(['First', 'Second']);
    expect(parsed.attributes).toEqual(attributes);
    await expect(total({ attributes: parsed.attributes })).resolves.toBe(1);
  });

  it('normalizes storage and purity and counts independent fulfillment controls with their actual predicate', async () => {
    const category = '化学试剂';
    product('p1', { category, storageTemp: '–20 ℃', purity: '≥ 98％', promotion: 1, stockQuantity: 0 });
    product('p2', { category, storageTemp: '-20°C', purity: '≥98%', promotion: 1, stockQuantity: -1 });
    product('p3', { category, storageTemp: '4 ℃', purity: '分析纯', inStock: 0 });
    const data = await buildDynamicFilterData({ category });
    expect(optionCounts(data, 'storageTemp')).toEqual({ '-20°C': 2, '2-8°C': 1 });
    expect(optionCounts(data, 'purity')).toEqual({ '≥98%': 2, '≥95%': 2, '≥90%': 2, 分析纯: 1 });
    expect(optionCounts(data, 'availability')).toEqual({ inStock: 1, promotion: 2 });
    await expect(total({ category, storageTemps: ['-20°C'], purities: ['≥98%'] })).resolves.toBe(2);
    await expect(total({ category, inStockOnly: true, promotion: true })).resolves.toBe(1);
    expect(optionCounts(await buildDynamicFilterData({ category, inStockOnly: true, promotion: true }), 'availability'))
      .toEqual({ inStock: 1, promotion: 1 });
  });

  it('offers sibling brands and sub-brands and keeps legacy global fields and storefront visibility', async () => {
    product('b1', { brand: 'Fixture A', subBrand: 'invariant', subcategory: 'WB抗体', host: 'Rabbit', applications: '["WB"]', type: 'T1' });
    product('b2', { brand: 'Fixture A', subBrand: 'Invariant', subcategory: 'WB抗体', host: 'Mouse', reactivity: '["Mouse"]' });
    product('b3', { brand: 'Fixture A', subBrand: 'Sibling', subcategory: '流式抗体', host: 'Goat', speciesReactivity: '人' });
    product('b4', { brand: 'Fixture B', subBrand: 'Other', category: '合成材料', applications: 'broken' });
    product('hidden', { brand: 'Hidden', category: '排除', hazardous: 1, host: 'Rabbit', applications: '["HiddenApp"]', speciesReactivity: 'Rat' });
    product('deleted', { brand: 'Deleted', category: '已下架', deletedAt: '2026-01-01', reactivity: '["Rat"]' });

    const scoped = await fetchProductFiltersCached('一抗', 'WB抗体');
    expect(scoped).toMatchObject({
      brands: ['Fixture A'], categories: ['一抗', '合成材料'], hosts: ['Mouse', 'Rabbit'], applications: ['WB'],
      reactivities: ['Mouse'], speciesReactivities: [], types: ['T1'], brandCounts: { 'Fixture A': 2 },
      brandSubBrands: { 'Fixture A': [{ name: 'Invariant', count: 1 }, { name: 'invariant', count: 1 }] },
      subCounts: { WB抗体: 2, 流式抗体: 1 },
    });
    const data = await buildDynamicFilterData({ brands: ['Fixture A'], subBrand: 'Invariant' });
    expect(optionCounts(data, 'brand')).toEqual({ 'Fixture A': 3, 'Fixture B': 1 });
    expect(options(data, 'brand')[0].subOptions).toEqual([
      { value: 'Invariant', label: 'Invariant', count: 2, selected: true },
      { value: 'Sibling', label: 'Sibling', count: 1, selected: false },
    ]);
    await expect(total({ brands: ['Fixture A'], subBrand: 'Invariant' })).resolves.toBe(2);
    expect((await fetchProductFiltersCached()).subCounts).toEqual({});

    product('chem_probe', { brand: 'DOJINDO', category: '化学试剂', subcategory: '分子探针' });
    expect((await fetchProductFiltersCached('化学试剂')).subCounts).toMatchObject({ 分子探针: 1 });
    await expect(total({ category: '化学试剂', subcategory: '分子探针' })).resolves.toBe(1);
  });

  it('counts canonical and persisted brand aliases together in dynamic options', async () => {
    product('short', { brand: 'CST' });
    product('long', { brand: 'Cell Signaling Technology' });
    const data = await buildDynamicFilterData({ brands: ['Cell Signaling Technology'] });
    expect(options(data, 'brand')).toEqual([{ value: 'CST', label: 'CST', count: 2, selected: true }]);
    await expect(total({ brands: ['CST'] })).resolves.toBe(2);
    expect(data.brandCounts).toEqual({ CST: 1, 'Cell Signaling Technology': 1 });
  });

  it('handles >1100 distinct application and species combinations without SQLite P2029 overflow', async () => {
    const stmt = getTestDb().prepare(`
      INSERT INTO Product (id, name, catalogNumber, category, brand, host,
        applications, reactivity, speciesReactivity, inStock, stockQuantity,
        promotion, hazardous, deletedAt, price, updatedAt)
      VALUES (?, ?, ?, '一抗', ?, 'Rabbit', ?, ?, ?, 1, -1, 0, 0, NULL, 10, CURRENT_TIMESTAMP)
    `);
    const insertMany = getTestDb().transaction(() => {
      for (let i = 0; i < 1120; i += 1) {
        const appVariant = i % 3 === 0 ? 'WB' : i % 3 === 1 ? 'Western Blot' : `WB: 1:${100 + i}`;
        const extraApp = `CustomApp${i}`;
        const apps = JSON.stringify([appVariant, 'IHC', extraApp]);
        const react = i % 2 === 0 ? JSON.stringify(['Human', `SpeciesTag${i}`]) : JSON.stringify([`OtherOnly${i}`]);
        const sr = i % 2 === 0 ? `Mouse, Tag${i}` : `人, SpeciesTag${i}`;
        stmt.run(`wb-${i}`, `Abcam WB ${i}`, `AB-WB-${i}`, 'Abcam', apps, react, sr);
      }
      for (let i = 0; i < 100; i += 1) {
        stmt.run(`chip-${i}`, `Abcam ChIP ${i}`, `AB-CHIP-${i}`, 'Abcam', JSON.stringify(['ChIP', `ChipExtra${i}`]), JSON.stringify(['Non-human primate']), `Non-human primate, NHP${i}`);
      }
      for (let i = 0; i < 40; i += 1) {
        stmt.run(`ip-${i}`, `Abcam IP ${i}`, `AB-IP-${i}`, 'Abcam', JSON.stringify(['IP', `IpExtra${i}`]), JSON.stringify(['Mouse']), `Rat, MouseTag${i}`);
      }
      for (let i = 0; i < 60; i += 1) {
        stmt.run(`other-wb-${i}`, `Other WB ${i}`, `OTH-WB-${i}`, 'OtherBrand', JSON.stringify(['WB', `OtherExtra${i}`]), JSON.stringify(['Mouse']), `Mouse, Ext${i}`);
      }
    });
    insertMany();

    const wbQuery = productSearchParamsFromUrl(new URLSearchParams({ brand: 'Abcam', application: 'Western Blot,WB' }));
    const [wbSearch, wbFilters, wbFilterRes, ipTotal, humanTotal] = await Promise.all([
      ProductSearchService.search(wbQuery, { deduplicateVariants: false }),
      buildDynamicFilterData(wbQuery),
      GET(new NextRequest('http://localhost/api/products/filters?brand=Abcam&application=Western+Blot,WB')),
      total({ brands: ['Abcam'], applications: ['IP'] }),
      total({ brands: ['Abcam'], speciesReactivities: ['Human'] }),
    ]);

    expect(wbSearch.pagination.total).toBe(1120);
    expect(wbFilterRes.status).toBe(200);
    expect(optionCounts(wbFilters, 'application')).toMatchObject({ WB: 1120, IHC: 1120 });
    expect(optionCounts(wbFilters, 'brand')).toMatchObject({ Abcam: 1120, OtherBrand: 60 });
    expect(ipTotal).toBe(40);
    expect(humanTotal).toBe(1120);
  });

  it('synchronizes dynamic sidebar facet counts with typo-corrected storefront search', async () => {
    product('fbs-1', {
      name: '优级胎牛血清，巴西血源',
      brand: 'Thermo Fisher',
      subBrand: 'Gibco',
      category: '细胞生物学',
      subcategory: '细胞培养试剂',
      type: '胎牛血清',
    });
    product('other-1', {
      name: '通用蛋白缓冲液',
      brand: 'OtherBrand',
      category: '化学试剂',
    });

    const [searchResult, filterData] = await Promise.all([
      ProductSearchService.search({ keyword: 'gbico血清' }, { deduplicateVariants: false }),
      buildDynamicFilterData({ keyword: 'gbico血清' }),
    ]);

    expect(searchResult.pagination.total).toBe(1);
    expect(filterData.resolvedContext).toMatchObject({ mode: 'inferred', profileKey: '细胞生物学', category: '细胞生物学' });
    expect(optionCounts(filterData, 'brand')).toEqual({ 'Thermo Fisher': 1 });
  });
});
