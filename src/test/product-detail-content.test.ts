import { describe, expect, it, vi } from 'vitest';
import {
  buildProductLegacyUsageGroups,
  buildProductQuickSpecs,
  buildProductStorageGroup,
  categorizeProductAttributes,
  formatProductAttributeValue,
  getProductDetailCopy,
  getProductDocumentLinks,
  isFullSpanAttributeField,
  partitionAttributeFields,
  summarizeStorageTemp,
  getSafeProductDocumentUrl,
  groupProductAttributes,
  parseProductAttributeTable,
  splitProductAliases,
} from '@/lib/product-detail-content';
import { buildProductSearchWhere } from '@/lib/product-search';
import type { Product, ProductAttributeItem } from '@/types/Product';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

describe('product aliases', () => {
  it('adds trimmed aliases to the product keyword search alternatives', () => {
    expect(buildProductSearchWhere({ keyword: '  示例别名甲  ', category: '示例类别' })).toMatchObject({
      category: '示例类别',
      AND: [{ OR: expect.arrayContaining([
        { name: { contains: '示例别名甲' } },
        { aliases: { contains: '示例别名甲' } },
      ]) }],
    });
    expect(buildProductSearchWhere({ keyword: '  ' }).AND).toBeUndefined();
  });

  it('trims and deduplicates aliases across both forms of commas and semicolons', () => {
    expect(splitProductAliases(' 示例甲, 示例乙；示例甲，示例丙; ；')).toEqual(['示例甲', '示例乙', '示例丙']);
    expect(splitProductAliases(null)).toEqual([]);
  });
});

function attribute(id: string, label: string, value: string, unit?: string): ProductAttributeItem {
  return { id, key: id, label, value, unit };
}

describe('product technical attributes', () => {
  it('groups by the first delimiter, merges matching fields, and omits ungrouped attributes', () => {
    const groups = groupProductAttributes([
      attribute('a', ' 测量 :: 范围::起点 ', ' 2 ', ' cm '),
      attribute('b', '颜色', '蓝'),
      attribute('c', '测量::范围::起点', '2', 'cm'),
      attribute('d', '测量::范围::起点', '2', 'mm'),
      attribute('e', '测量::范围::起点', '5', 'cm'),
      attribute('f', '测量::', '第一行\n第二行'),
      attribute('g', ':: 形状', '方形'),
      attribute('h', '忽略::空白项', '   '),
    ]);

    expect(groups.map(({ name }) => name)).toEqual(['测量']);
    expect(groups[0].fields).toEqual([
      { label: '范围::起点', values: [
        { id: 'a', value: '2', unit: 'cm' },
        { id: 'd', value: '2', unit: 'mm' },
        { id: 'e', value: '5', unit: 'cm' },
      ] },
      { label: '', values: [{ id: 'f', value: '第一行\n第二行', unit: undefined }] },
    ]);
  });

  it('localizes known labels and collects custom columns across every object row', () => {
    expect(parseProductAttributeTable(`[
      {"application":"示例测试","species":"示例类别","dilution":"1:4","notes":"示例备注"},
      {"application":"示例另测","自定义":0,"constructor":false}
    ]`)).toEqual({
      columns: [
        { key: 'application', label: '应用' },
        { key: 'species', label: '物种' },
        { key: 'dilution', label: '稀释比例' },
        { key: 'notes', label: '备注' },
        { key: '自定义', label: '自定义' },
        { key: 'constructor', label: 'constructor' },
      ],
      rows: [
        ['示例测试', '示例类别', '1:4', '示例备注', '—', '—'],
        ['示例另测', '—', '—', '—', '0', 'false'],
      ],
    });
  });

  it('keeps an empty object row in the structured layout', () => {
    expect(parseProductAttributeTable('[{}]')).toEqual({
      columns: [{ key: '', label: '值' }],
      rows: [['—']],
    });
  });

  it.each(['说明文字', '[]', '{}', '[null]', '[[]]', '[{}, 1]', '[{]'])('keeps %s as plain text', (value) => {
    expect(parseProductAttributeTable(value)).toBeNull();
  });
});

describe('product document links', () => {
  it.each([
    '/manual.pdf',
    '//example.invalid/manual.pdf',
    'javascript:void(0)',
    'data:text/plain,example',
    'ftp://example.invalid/manual.pdf',
    'https:example.invalid/manual.pdf',
    'https:///example.invalid/manual.pdf',
    'https://',
    'https://user@example.invalid/manual.pdf',
  ])('rejects %s as a document URL', (url) => {
    expect(getSafeProductDocumentUrl(url)).toBeNull();
  });

  it('lists valid datasheets and manuals with a title or localized fallback', () => {
    expect(getProductDocumentLinks([
      { id: 'a', type: 'datasheet', title: ' 示例数据表 ', url: 'https://example.invalid/data.pdf' },
      { id: 'b', type: 'manual', title: '  ', url: ' http://example.invalid/manual.pdf ' },
      { id: 'c', type: 'manual', title: '示例文档', url: '/manual.pdf' },
      { id: 'd', type: 'other', title: '示例附件', url: 'https://example.invalid/other.pdf' },
      { id: 'e', type: 'datasheet', title: '', url: 'https://example.invalid/extra.pdf' },
    ])).toEqual([
      { id: 'a', label: '示例数据表', href: 'https://example.invalid/data.pdf' },
      { id: 'b', label: '使用说明书', href: 'http://example.invalid/manual.pdf' },
      { id: 'e', label: '产品数据表', href: 'https://example.invalid/extra.pdf' },
    ]);
  });
});

describe('categorized product detail', () => {
  it('merges recognized groups with Chinese headings, keeps custom groups, and removes duplicate descriptions', () => {
    const categorized = categorizeProductAttributes([
      attribute('usage-note', ' PRODUCT USAGE INFORMATION :: 适用条件', '通用说明'),
      attribute('usage-key', 'Species Cross-Reactivity Key::反应键', '示例符号'),
      attribute('usage-duplicate', '反应性数据::适用条件', '通用说明'),
      attribute('description', '关键信息::Description', '示例导语'),
      attribute('distinct-description', 'Product Specifications::Description', '补充描述'),
      attribute('spec', '产品参数::尺寸', '2', 'cm'),
      attribute('storage', 'STORAGE::Storage', '干燥处保存'),
      attribute('lot', '性能和储存信息::批号', '批次示例'),
      attribute('background', 'Background::BACKGROUND', '示例背景'),
      attribute('background-duplicate', '补充信息::补充信息', '示例背景'),
      attribute('extra', '测量::范围', '示例范围'),
    ], '  示例导语  ');

    expect(categorized.usage?.name).toBe('应用与推荐稀释比例');
    expect(categorized.usage?.fields.map(({ label }) => label)).toEqual(['适用条件', '反应键']);
    expect(categorized.usage?.fields[0].values).toHaveLength(1);
    expect(categorized.specs?.name).toBe('产品规格与特性');
    expect(categorized.specs?.fields[0].values.map(({ value }) => value)).toEqual(['补充描述']);
    expect(categorized.specs?.fields[1].label).toBe('尺寸');
    expect(categorized.storage?.name).toBe('性能与储存运输');
    expect(categorized.storage?.fields.map(({ label }) => label)).toEqual(['储存条件', '批号']);
    expect(categorized.background).toMatchObject({
      name: '靶点背景与补充信息',
      fields: [{ label: '', values: [{ value: '示例背景' }] }],
    });
    expect(categorized.extraSpecGroups.map(({ name }) => name)).toEqual(['测量']);
    expect(categorizeProductAttributes([attribute('storage', 'storage::Storage', '干燥处保存')]).storage?.name).toBe('储存与运输');
  });

  it('orders structured tables before text and identifies all ways a field can require a full row', () => {
    const { fields } = groupProductAttributes([
      attribute('short', '测量::尺寸', '2', 'cm'),
      attribute('label', '测量::免疫原', '示例值'),
      attribute('lines', '测量::说明', '第一行\n第二行'),
      attribute('length', '测量::描述', '例'.repeat(65)),
      attribute('boundary', '测量::备注', '例'.repeat(64)),
      attribute('table', '测量::反应数据', '[{"application":"示例应用"}]'),
    ])[0];

    const { tableFields, textFields } = partitionAttributeFields(fields);
    expect([...tableFields, ...textFields].map(({ label }) => label)).toEqual([
      '反应数据', '尺寸', '免疫原', '说明', '描述', '备注',
    ]);
    expect(fields.map(isFullSpanAttributeField)).toEqual([false, true, true, true, false, true]);
  });
});

const exampleProduct: Product = {
  id: 'synthetic-item',
  name: '合成占位产品',
  catalogNumber: 'SYNTHETIC-PLACEHOLDER',
  brand: '示例品牌',
  inStock: true,
};

describe('product summary and legacy fallback data', () => {
  it('prioritizes antibody fields, reads validated usage from structured attributes, and shortens storage', () => {
    const product: Product = {
      ...exampleProduct,
      category: '一抗',
      target: '示例靶点',
      host: '示例宿主',
      type: '示例类型',
      cloneNumber: '示例克隆',
      molecularWeight: 24,
      spec: '示例规格',
      storageTemp: 'Ship under controlled conditions. Store at −20 °C. Do not aliquot the sample.',
      attributes: [
        attribute('usage', '反应性数据::推荐稀释比例', JSON.stringify([
          { application: '示例方法甲', species: '示例物种甲' },
          { application: '示例方法乙', species: '示例物种甲' },
          { application: '示例方法乙', species: '示例物种乙' },
        ])),
      ],
    };

    expect(buildProductQuickSpecs(product, product)).toEqual([
      { label: '靶点', value: '示例靶点' },
      { label: '宿主 / 类型', value: '示例宿主 / 示例类型' },
      { label: '克隆号', value: '示例克隆' },
      { label: '验证物种', value: '示例物种甲、示例物种乙' },
      { label: '验证应用', value: '示例方法甲、示例方法乙' },
      { label: '储存温度', value: '-20°C（请勿分装）' },
    ]);
    const uncloned = { ...product, cloneNumber: undefined };
    expect(buildProductQuickSpecs(uncloned, uncloned)[2]).toEqual({ label: '分子量', value: '24 kDa' });
  });

  it('uses the active variant’s specification and lead time for general products', () => {
    const product = {
      ...exampleProduct,
      category: '示例分类',
      spec: '示例旧规格',
      type: '示例类型',
      molecularWeight: 30,
      purity: '示例纯度',
      concentration: '示例浓度',
      leadTime: '示例原货期',
    };
    expect(buildProductQuickSpecs(product, { ...product, spec: '示例新规格', leadTime: '示例新货期' })).toEqual([
      { label: '规格', value: '示例新规格' },
      { label: '类型', value: '示例类型' },
      { label: '分子量', value: '30 kDa' },
      { label: '纯度', value: '示例纯度' },
      { label: '浓度', value: '示例浓度' },
      { label: '货期', value: '示例新货期' },
    ]);
    expect(buildProductQuickSpecs(exampleProduct, exampleProduct)).toEqual([]);
  });

  it.each([
    ['低温运输，储存于 2–8 ℃。', '2–8°C'],
    ['Store at room temperature.', '室温'],
    ['Ship at 2°C. Store at -20.5°C. Do not aliquot.', '-20.5°C（请勿分装）'],
    ['Ship at 2°C. Store at room temperature.', '室温'],
    ['Ship at 2°C. Storage: -20.5°C.', '-20.5°C'],
    ['保护性气氛下保存', '保护性气氛下保存'],
    ['  ', undefined],
  ])('summarizes %s for the storage card', (value, expected) => {
    expect(summarizeStorageTemp(value)).toBe(expected);
  });

  it('adds only missing quality fields to enriched storage and keeps full legacy storage text', () => {
    const product: Product = {
      ...exampleProduct,
      lotNumber: '示例批号',
      expiryDate: '示例有效期',
      isoelectricPoint: 7,
      storageTemp: '冷藏运输，储存于 2–8°C，避光保存。',
      storageBuffer: '示例缓冲液',
      attributes: [attribute('lot', '测量::LOT NUMBER', '示例既有批号')],
    };
    const { storage } = categorizeProductAttributes([attribute('storage', 'Storage::Storage', '室温保存')]);

    expect(buildProductStorageGroup(product, storage, [])?.fields.map(({ label }) => label)).toEqual([
      '储存条件', '有效期', '等电点',
    ]);
    const fallback = buildProductStorageGroup(product, undefined, [{ label: '储存温度', value: '2–8°C' }]);
    expect(fallback?.fields[0]).toMatchObject({ label: '储存温度', values: [{ value: product.storageTemp }] });
    expect(fallback?.fields.map(({ label }) => label)).toContain('储存缓冲液');
  });

  it('uses category-aware copy and releases deduplicated flat attributes without duplicate units for physical items', () => {
    const pipettor: Product = {
      ...exampleProduct,
      category: '合成材料',
      subcategory: '吸头与移液',
      type: '示例移液设备',
      spec: '0.1-2.5 μL',
      productUsage: '通用仪器 / 样品移液',
      attributes: [
        { id: 'r1', key: 'range', label: '量程范围', value: '0.1-2.5 μL', unit: 'μL' },
        { id: 's1', key: '系列', label: '所属系列', value: 'Series-S' },
        { id: 's2', key: 'series', label: '所属系列', value: 'Series-S' },
        { id: 'm1', key: '最大量程', label: '最大量程', value: '2.5μl' },
        { id: 'm2', key: 'maxVolume', label: '最大量程', value: '2.5 μL', unit: 'μL' },
        { id: 'w1', key: 'netWeight', label: '净重', value: '0.18 kg', unit: 'kg' },
        { id: 'n1', key: 'pkgArea', label: '面积', value: 'NA' },
        { id: 'b1', key: 'erpCode', label: '厂商物料号', value: 'ERP-001' },
        { id: 'b2', key: 'hsCode', label: 'HS 编码', value: '99990000' },
        { id: 'b3', key: 'official_url', label: '官方产品页', value: 'https://example.invalid/item' },
        { id: 'b4', key: 'promo_category', label: '促销主分类', value: '合成材料' },
      ],
    };

    const copy = getProductDetailCopy(pipettor);
    expect(copy).toMatchObject({
      profile: 'physical',
      usageHeading: '适用场景',
      usageSubtitle: undefined,
      usageNavLabel: '适用场景',
      legacyUsageGroupName: '',
      legacyUsageFieldLabel: '适用范围',
      specsHeading: '产品规格与参数',
    });

    expect(formatProductAttributeValue('0.1-2.5 μL', 'μL')).toBe('0.1-2.5 μL');
    expect(formatProductAttributeValue('0.18 kg', 'kg')).toBe('0.18 kg');
    expect(formatProductAttributeValue('2', 'cm')).toBe('2 cm');

    expect(buildProductQuickSpecs(pipettor, pipettor)).toEqual([
      { label: '规格', value: '0.1-2.5 μL' },
      { label: '类型', value: '示例移液设备' },
    ]);

    const categorized = categorizeProductAttributes(pipettor.attributes, undefined, pipettor);
    expect(categorized.specs?.name).toBe('产品规格与参数');
    expect(categorized.specs?.fields.map(({ label }) => label)).toEqual(['量程范围', '所属系列', '最大量程', '净重']);
    const maxVol = categorized.specs?.fields.find(({ label }) => label === '最大量程');
    expect(maxVol?.values).toHaveLength(1);
    expect(formatProductAttributeValue(maxVol!.values[0].value, maxVol!.values[0].unit)).toBe('2.5 μL');

    const legacyUsage = buildProductLegacyUsageGroups(pipettor);
    expect(legacyUsage).toEqual([
      { name: '', fields: [{ label: '适用范围', values: [{ id: '适用范围', value: '通用仪器 / 样品移液', unit: undefined }] }] },
    ]);
  });

  it('surfaces CAS number, translates flat English attributes, and keeps antibody flat attributes hidden', () => {
    const reagent: Product = {
      ...exampleProduct,
      category: '化学试剂',
      casNumber: '1234-56-7',
      spec: '100 g',
      attributes: [
        { id: 'g1', key: 'grade', label: '试剂级别', value: '分析纯' },
        { id: 'c1', key: 'official_url', label: '官方产品页', value: 'https://example.invalid/chem' },
      ],
    };
    expect(buildProductQuickSpecs(reagent, reagent)).toEqual([
      { label: '规格', value: '100 g' },
      { label: 'CAS 号', value: '1234-56-7' },
    ]);
    expect(categorizeProductAttributes(reagent.attributes, undefined, reagent).specs?.fields.map(({ label }) => label)).toEqual([
      '试剂级别',
    ]);

    const protein: Product = {
      ...exampleProduct,
      category: '蛋白和细胞系',
      productUsage: '细胞培养活性测定',
      attributes: [
        { id: 'p1', key: 'endotoxin_level', label: 'Endotoxin Level', value: '< 0.1 EU/μg' },
        { id: 'p2', key: 'storage_stability', label: 'Storage & Stability', value: '-20°C' },
        { id: 'p3', key: 'target_background', label: 'Target Background', value: '示例蛋白背景说明' },
        { id: 'p4', key: 'gene_id', label: 'Gene ID', value: '10001' },
      ],
    };
    const proteinCopy = getProductDetailCopy(protein);
    expect(proteinCopy).toMatchObject({
      profile: 'general',
      usageHeading: '适用范围与实验应用',
      usageNavLabel: '适用应用',
      legacyUsageGroupName: '',
      backgroundHeading: '产品背景与补充信息',
      backgroundNavLabel: '背景说明',
    });
    const proteinCat = categorizeProductAttributes(protein.attributes, undefined, protein);
    expect(proteinCat.specs?.fields.map(({ label }) => label)).toEqual(['内毒素水平']);
    expect(proteinCat.storage?.fields.map(({ label }) => label)).toEqual(['储存与稳定性']);
    expect(proteinCat.background).toMatchObject({
      name: '产品背景与补充信息',
      fields: [{ label: '', values: [{ value: '示例蛋白背景说明' }] }],
    });

    const antibody: Product = {
      ...exampleProduct,
      category: '一抗',
      attributes: [
        { id: 'ab1', key: 'dilution', label: 'Dilution', value: 'WB 1:1000' },
        { id: 'ab2', key: '验证标签', label: '验证标签', value: '示例标签' },
      ],
    };
    expect(getProductDetailCopy(antibody).profile).toBe('antibody');
    expect(categorizeProductAttributes(antibody.attributes, undefined, antibody).specs).toBeUndefined();
  });

  it('classifies antibodies under broader categories to antibody profile while excluding kits, buffers, and consumables', () => {
    expect(getProductDetailCopy({
      category: '免疫检测',
      subcategory: '单克隆抗体',
      name: 'Synthetic Target Protein',
    }).profile).toBe('antibody');

    expect(getProductDetailCopy({
      category: '流式细胞术',
      subcategory: '流式试剂',
      name: 'eBioscience Anti-Rat IgM FITC 100 ug',
    }).profile).toBe('antibody');

    expect(getProductDetailCopy({
      category: '科研试剂',
      subcategory: '免疫荧光',
      host: 'Rabbit',
      target: 'AKT',
    }).profile).toBe('antibody');

    expect(getProductDetailCopy({
      category: 'ELISA试剂盒',
      subcategory: '人 ELISA 试剂盒',
      name: 'Human Anti-Sample ELISA Kit',
    }).profile).toBe('general');

    expect(getProductDetailCopy({
      category: '生化试剂',
      subcategory: '抗体稀释液',
      name: 'Primary Antibody Dilution Buffer',
    }).profile).toBe('general');

    expect(getProductDetailCopy({
      category: '材料合成',
      subcategory: '实验室耗材',
      name: 'Synthetic Dish',
    }).profile).toBe('physical');
  });
});
