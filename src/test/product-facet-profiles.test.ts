import { describe, expect, it } from 'vitest';
import { productCategories } from '@/data/categories';
import { canonicalizeCategoryName, getCategoryQueryValues } from '@/data/category-aliases';
import {
  FACET_PROFILES,
  expandSpeciesQueryTokens,
  formatPurityLabel,
  formatSpeciesLabel,
  getAllowedFilterKeysForProfile,
  matchesPurityFilter,
  normalizeApplicationToken,
  normalizeHostToken,
  normalizePurityFilterToken,
  normalizePurityToken,
  normalizeSpeciesToken,
  normalizeStorageTempBucket,
  parsePurityPercentage,
  resolveFacetProfile,
  safeParseStringArray,
  splitApplicationValues,
  splitSpeciesValues,
} from '@/lib/product-facet-profiles';

describe('product facet profiles', () => {
  it.each([
    ['default-mixed', 'category brand availability', []],
    ['一抗', 'application species host brand availability', ['clonality', 'conjugate', 'isotype']],
    ['二抗', 'host species application brand availability', ['conjugate', 'targetSpecies']],
    ['ELISA试剂盒', 'type species brand storageTemp availability', ['sampleType']],
    ['蛋白和细胞系', 'species purity storageTemp application brand availability', ['expressionSystem', 'tag']],
    ['生化和细胞检测试剂盒', 'type application species storageTemp brand availability', ['detectionMethod']],
    ['样本制备和检测试剂盒', 'type application storageTemp brand availability', ['sampleType']],
    ['分子生物学::小分子化合物', 'type purity storageTemp brand availability', ['pathway', 'grade']],
    ['分子生物学', 'type application storageTemp brand availability', ['grade']],
    ['化学试剂', 'purity storageTemp brand availability', ['grade']],
    ['细胞生物学', 'type storageTemp brand availability', ['sterility']],
    ['合成材料', 'type brand availability', ['material', 'volume', 'sterility']],
    ['仪器设备', 'type brand availability', ['equipmentType', 'tempRange']],
    ['抗体偶联试剂盒', 'type application storageTemp brand availability', ['conjugate']],
    ['新产品', 'category brand availability', []],
  ] as const)('defines the ordered groups and attributes for %s', (key, order, attributeKeys) => {
    const profile = FACET_PROFILES[key];
    expect(profile.dimensions.map(({ kind }) => kind)).toEqual(order.split(' '));
    expect(profile.attributeKeys).toEqual(attributeKeys);
  });

  it('uses the catalog taxonomy and gives the explicit L2 override priority', () => {
    for (const { name } of productCategories) expect(FACET_PROFILES).toHaveProperty(name);
    expect(productCategories.find(({ name }) => name === '化学试剂')?.sub.map(({ name }) => name))
      .toEqual(['常规化学试剂', '标准品', '实验用药品', '分子探针']);
    expect(canonicalizeCategoryName('材料合成')).toBe('合成材料');
    expect(getCategoryQueryValues('材料合成')).toEqual(['合成材料', '材料合成']);
    expect(resolveFacetProfile({ category: '材料合成' })).toMatchObject({
      mode: 'explicit', profileKey: '合成材料', profileLabel: '合成材料', category: '合成材料',
    });
    expect(resolveFacetProfile({ category: '分子生物学', subcategory: '小分子化合物' })).toMatchObject({
      mode: 'explicit', profileKey: '分子生物学::小分子化合物', profileLabel: '小分子化合物',
    });
    expect(resolveFacetProfile({ subcategory: '小分子化合物' }).profileKey).toBe('分子生物学::小分子化合物');
    expect(resolveFacetProfile({ category: '分子生物学', subcategory: 'PCR试剂' }).profileKey).toBe('分子生物学');
    expect(resolveFacetProfile({ category: 'ELISA试剂盒', categoryDistribution: [{ category: '一抗', count: 40 }] }).profileKey).toBe('ELISA试剂盒');
  });

  it('infers at three quarters and accounts for uncategorized results', () => {
    expect(resolveFacetProfile({ categoryDistribution: [
      { category: '材料合成', count: 3 }, { category: null, count: 1 },
    ] })).toMatchObject({ mode: 'inferred', profileKey: '合成材料' });
    expect(resolveFacetProfile({ categoryDistribution: [
      { category: '一抗', count: 7 }, { category: 'ELISA试剂盒', count: 3 },
    ] })).toMatchObject({ mode: 'mixed', profileKey: 'default-mixed' });
    expect(resolveFacetProfile({ categoryDistribution: [
      { category: '新产品', count: 3 },
    ] })).toMatchObject({ mode: 'inferred', profileKey: '新产品' });
    expect(resolveFacetProfile({ categoryDistribution: [{ category: '一抗', count: 0 }] }).mode).toBe('mixed');
  });

  it('allows the profile URL keys including independent availability and configured attributes', () => {
    expect([...getAllowedFilterKeysForProfile(FACET_PROFILES.合成材料)]).toEqual([
      'type', 'brand', 'subBrand', 'inStock', 'promotion', 'attr.material', 'attr.volume', 'attr.sterility',
    ]);
    expect(getAllowedFilterKeysForProfile(FACET_PROFILES['分子生物学::小分子化合物'])).not.toContain('application');
    expect(getAllowedFilterKeysForProfile(FACET_PROFILES.一抗)).toContain('species');
    expect(getAllowedFilterKeysForProfile(FACET_PROFILES['default-mixed'])).toContain('category');
  });

  it('canonicalizes species strings across delimiters and languages with exact tokens', () => {
    expect(splitSpeciesValues(['人，MOUSE / 小鼠；Rat', '猪; Swine、牛/Cow', '兔, ', '6折', '42', 'Non-Human'])).toEqual([
      'Human', 'Mouse', 'Rat', 'Pig', 'Bovine', 'Rabbit', 'Non-Human',
    ]);
    expect(splitSpeciesValues('猴/斑马鱼;鸡；羊,仓鼠，犬、通用')).toEqual([
      'Monkey', 'Zebrafish', 'Chicken', 'Goat', 'Hamster', 'Dog', '通用',
    ]);
    expect(expandSpeciesQueryTokens(['猪', 'Human', '犬'])).toEqual(expect.arrayContaining(['Swine', '人', 'Canine']));
    expect(normalizeSpeciesToken('human (rat)')).not.toBe('Human');
    expect(normalizeSpeciesToken('20%')).toBeNull();
    expect(splitSpeciesValues(['Mk', 'Guinea pig', 'S. cerevisiae', 'D. melanogaster', 'Escherichia coli', 'All Species Expected', 'Species independent']))
      .toEqual(['Monkey', 'Guinea Pig', 'Yeast', 'Drosophila', 'E. coli', '通用']);
    expect(formatSpeciesLabel('Monkey')).toBe('猴 (Monkey)');
    expect(formatSpeciesLabel('Human')).toBe('人 (Human)');
  });

  it('normalizes storage and keeps useful purity values', () => {
    expect(['–80 ℃', ' -20 °C ', '2 ℃–8 ℃', '4℃', 'RT', ' 常温 ', '干燥处', '6折'].map(normalizeStorageTempBucket))
      .toEqual(['-80°C', '-20°C', '2-8°C', '2-8°C', '室温', '室温', null, null]);
    expect([
      ' ≥ 98％ ', '>=98.0%', '≥98.0%', '<=0.03%', '>95%',
      '> 95% as analyzed by SDS-PAGE',
      '> 95% as analyzed by SDS-PAGE > 95% as analyzed by HPLC',
      '> 95% as determined by Bis-Tris PAGE > 95% as determined by HPLC',
      'Affinity purification Protein A', 'affinity purified by Protein A',
      'Affinity-chromatography', 'Affinity Chromatography',
      'Affinity purification Protein A/G', 'The antibody was purified by Protein A/G affinity chromatography.',
      'HPLC', '分析纯', ' 123 ', '6折', '未知', 'X'.repeat(29), '',
    ].map(normalizePurityToken)).toEqual([
      '≥98%', '≥98%', '≥98%', null, '>95%',
      '>95%', '>95%', '>95%',
      'Protein A Affinity', 'Protein A Affinity',
      'Affinity Purified', 'Affinity Purified',
      'Protein A/G Affinity', 'Protein A/G Affinity',
      'HPLC', '分析纯', null, null, null, null, null,
    ]);

    expect(['>=98.0%', '≥99.5%', '≤0.03%', '> 95% as analyzed by SDS-PAGE', 'Affinity purification Protein A'].map(parsePurityPercentage))
      .toEqual([98, 99.5, null, 95, null]);
    expect(['>=95%', '99%+', '90% 以下', '85-90%', '99%-95%', '≤90%', 'Protein A Affinity', '6折'].map(normalizePurityFilterToken))
      .toEqual(['≥95%', '≥99%', '<90%', '85%-90%', '95%-99%', '≤90%', 'Protein A Affinity', null]);
    expect(['≥99%', '<90%', '85%-90%', '≤90%'].map(formatPurityLabel))
      .toEqual(['≥99%', '90% 以下', '85%–90%', '≤90%']);
    expect(matchesPurityFilter('≥99.5%', '≥95%')).toBe(true);
    expect(matchesPurityFilter('≥98%', '≥99%')).toBe(false);
    expect(matchesPurityFilter('≥85%', '<90%')).toBe(true);
    expect(matchesPurityFilter('≥90%', '<90%')).toBe(false);
    expect(matchesPurityFilter('≥88%', '85%-90%')).toBe(true);
    expect(matchesPurityFilter('≤0.03%', '<90%')).toBe(false);
    expect(matchesPurityFilter('≤0.03%', '≤90%')).toBe(false);
    expect(matchesPurityFilter('affinity purified by Protein A', 'Protein A Affinity')).toBe(true);
  });

  it('canonicalizes experimental applications and hosts while stripping scraped noise', () => {
    expect(splitApplicationValues([
      'Target/Specificity', 'Purification', 'Description', 'Epitope Specificity',
      'Background Descriptions', 'Shipping Condition', 'Shipping',
      'Post-translational modifications', 'Packing Specification', 'Conjugation',
      'Detection Principle', 'Antibody Specificity', 'BL', 'ID', 'IM', 'Ie', 'DID', 'IA', 'Agg', 'AP',
      'Western Blotting', 'Western Blot', 'WB:1:1000', 'Dot blot', 'Dot Blot',
      'Cut&Tag', 'CUT&Tag', 'CHIP', 'ChIP', 'Simple Western™',
      'Sandwich', 'Sandwich ELISA', 'I-ELISA', 'Indirect ELISA', 'sELISA',
      'Competitive ELISA', 'In-Cell ELISA', 'Peptide ELISA (DELFIA)', 'ELISA and/or ELISA-like Assays',
      'Flow Cyt (Intra)', 'FC', 'ChIC/CUT&RUN-seq', 'Immunofluorescence (Immunocytochemistry)',
      "Single Cell Analysis - InTraSeq™ 3'", 'ELISPOT', 'eCLIP', 'SDS-PAGE',
      'IHC Leica Bond', 'IHC-DISCOVERY', 'Immunofluorescence (Frozen)',
    ])).toEqual([
      'WB', 'Dot Blot', 'CUT&Tag', 'ChIP', 'Simple Western', 'ELISA',
      'Flow Cytometry', 'CUT&RUN', 'IF/ICC', 'Single Cell Analysis', 'ELISPOT', 'eCLIP', 'IHC-P',
    ]);
    expect(normalizeApplicationToken('SDS-PAGE')).toBeNull();
    expect(normalizeApplicationToken('Purification')).toBeNull();
    expect(normalizeApplicationToken('50%')).toBeNull();

    expect([
      'mouse', 'Monoclonal, Mouse', 'rabbit', 'Rabblt', 'Polyclonal, Rabbit,IgG',
      'Rat Lewis', 'Armenian hamster', 'Recombinant', 'Ga', 'CHO Cells',
    ].map(normalizeHostToken)).toEqual([
      'Mouse', 'Mouse', 'Rabbit', 'Rabbit', 'Rabbit',
      'Rat', 'Armenian Hamster', null, null, null,
    ]);
  });

  it('ignores malformed or non-string list storage', () => {
    expect(safeParseStringArray('["WB", false, 17, {"text":"IHC"}]')).toEqual(['WB']);
    expect(safeParseStringArray('["WB",broken]')).toEqual([]);
    expect(safeParseStringArray('"IHC"')).toEqual([]);
  });
});
