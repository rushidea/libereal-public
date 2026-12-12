import { describe, expect, it } from 'vitest';
import {
  parsePricingAdjustmentImport,
  importedRowHasFilePrices,
  applyCatalogMatchResults,
  applyImportedReviewDecision,
  confirmNameConflictReviewRows,
  assessImportedProductName,
  getPricingPreviewReadiness,
  groupMissingCatalogProducts,
  importedRowIsMatched,
  importedRowsNeedCatalogRematch,
  summarizeImportedAdjustmentRows,
  toCatalogMatchItem,
  toCatalogPriceItem,
} from '@/lib/pricing-adjustment-import';

const WIDE_HEADERS = [
  '商品名', '货号', '目录价格', '市场价格', '进货价', '最低成交价',
  '规格2', '目录价格', '市场价格', '进货价', '最低成交价',
  '规格3', '目录价格', '市场价格', '进货价', '最低成交价',
  '规格4', '目录价格', '市场价格', '进货价', '最低成交价',
  '规格5', '目录价格', '市场价格', '进货价', '最低成交价',
];

describe('pricing adjustment import', () => {
  it('reads the wide template into primary and extra specs', () => {
    const parsed = parsePricingAdjustmentImport([
      WIDE_HEADERS,
      ['SynBio', 'CAT-1', 120, 100, 40, 80, '100ul', 220, 180, 70, 150, '', '', '', '', '', ''],
    ], { selectedBrand: 'SynBio' });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.wide).toBe(true);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      catalogNumber: 'CAT-1',
      name: 'SynBio',
      spec: '',
      specIndex: 1,
      originalPrice: 120,
      price: 100,
      promotionalPrice: null,
      costPrice: 40,
      minimumSalePrice: 80,
      status: 'ready',
    });
    expect(parsed.rows[1]).toMatchObject({
      catalogNumber: 'CAT-1',
      spec: '100ul',
      specIndex: 2,
      originalPrice: 220,
      price: 180,
      promotionalPrice: null,
      costPrice: 70,
      minimumSalePrice: 150,
    });
    expect(importedRowHasFilePrices(parsed.rows[0])).toBe(true);
  });

  it('keeps the legacy three-column sheet working', () => {
    const parsed = parsePricingAdjustmentImport([
      ['品牌', '货号', '当前价格'],
      ['SynBio', 'CAT-1', 88],
    ], { selectedBrand: 'SynBio' });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      catalogNumber: 'CAT-1',
      spec: '',
      price: 88,
      originalPrice: null,
      costPrice: null,
      status: 'ready',
    });
  });

  it('skips empty extra spec groups and flags priced groups without a spec', () => {
    const parsed = parsePricingAdjustmentImport([
      WIDE_HEADERS,
      ['SynBio', 'CAT-1', 100, '', '', '', '', 200, '', '', '', ''],
    ], { selectedBrand: 'SynBio' });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows.map((row) => row.status)).toEqual(['ready', 'invalid']);
    expect(parsed.rows[1].note).toContain('规格2');
  });

  it('rejects a sheet without a catalog column', () => {
    const parsed = parsePricingAdjustmentImport([['品牌', '名称'], ['SynBio', '抗体']]);
    expect(parsed.ok).toBe(false);
  });

  it('marks unmatched catalogs as missing after the match pass', () => {
    const parsed = parsePricingAdjustmentImport([
      ['品牌', '货号', '市场价格'],
      ['SynBio', 'CAT-1', 88],
      ['SynBio', 'MISSING', 99],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows.every((row) => row.note === '待核对货号')).toBe(true);

    const matched = applyCatalogMatchResults(parsed.rows, [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体' },
      { catalogNumber: 'MISSING', spec: '', matched: false, name: null },
    ]);
    expect(matched[0]).toMatchObject({ status: 'ready', note: '已匹配：测试抗体' });
    expect(matched[1]).toMatchObject({ status: 'invalid', note: '未找到商品' });
    expect(summarizeImportedAdjustmentRows(matched)).toMatchObject({
      matched: 1,
      unmatched: 1,
      pending: 0,
      usable: 1,
      pricedUsable: 1,
    });
    expect(groupMissingCatalogProducts(matched)).toEqual([
      expect.objectContaining({
        catalogNumber: 'MISSING',
        name: 'MISSING',
        price: 99,
        variants: [],
      }),
    ]);

    const recovered = applyCatalogMatchResults(matched, [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体' },
      { catalogNumber: 'MISSING', spec: '', matched: true, name: '新抗体' },
    ]);
    expect(recovered[1]).toMatchObject({ status: 'ready', note: '已匹配：新抗体' });
  });

  it('lets file-mode preview skip adjustment amount and use the table prices', () => {
    const rows = [{
      rowNumber: 2,
      brand: 'SynBio',
      name: '测试抗体',
      catalogNumber: 'CAT-1',
      spec: '',
      specIndex: 1,
      originalPrice: 120,
      price: 100,
      promotionalPrice: null,
      costPrice: 40,
      minimumSalePrice: 80,
      status: 'ready' as const,
      note: '已匹配：测试抗体',
    }];

    const skippedStepTwo = getPricingPreviewReadiness({
      brand: 'SynBio',
      scope: 'catalog',
      category: '',
      mode: 'file',
      amount: '',
      reason: '',
      rows,
    });
    expect(skippedStepTwo.ok).toBe(true);
    expect(skippedStepTwo.missing).toEqual([]);
    expect(skippedStepTwo.effectiveReason).toBe('按导入表格更新价格');

    const formulaWithoutAmount = getPricingPreviewReadiness({
      brand: 'SynBio',
      scope: 'catalog',
      category: '',
      mode: 'percent',
      amount: '',
      reason: '年度调价',
      rows,
    });
    expect(formulaWithoutAmount.ok).toBe(false);
    expect(formulaWithoutAmount.missing).toContain('填写调价数值');
  });

  it('lets file and category previews run without a brand or category', () => {
    const rows = [{
      rowNumber: 2,
      brand: '',
      name: '测试抗体',
      catalogNumber: 'CAT-1',
      spec: '',
      specIndex: 1,
      originalPrice: 120,
      price: 100,
      promotionalPrice: null,
      costPrice: 40,
      minimumSalePrice: 80,
      status: 'ready' as const,
      note: '已匹配：测试抗体',
    }];
    expect(getPricingPreviewReadiness({
      brand: '',
      scope: 'catalog',
      category: '',
      mode: 'file',
      amount: '',
      reason: '',
      rows,
    }).ok).toBe(true);
    expect(getPricingPreviewReadiness({
      brand: '',
      scope: 'category',
      category: '',
      mode: 'percent',
      amount: '5',
      reason: '全站调价',
      rows: [],
    }).ok).toBe(true);
  });

  it('matches by catalog even when the first column is a product name or another brand label', () => {
    const byName = parsePricingAdjustmentImport([
      ['商品名', '货号', '市场价格'],
      ['Phospho-Akt Antibody', 'CAT-1', 88],
    ], { selectedBrand: 'SynBio' });
    expect(byName.ok).toBe(true);
    if (!byName.ok) return;
    expect(byName.rows[0]).toMatchObject({
      name: 'Phospho-Akt Antibody',
      catalogNumber: 'CAT-1',
      status: 'ready',
      note: '待核对货号',
    });

    const legacyBrandColumn = parsePricingAdjustmentImport([
      ['品牌', '货号', '市场价格'],
      ['MockLab', 'CAT-1', 88],
    ], { selectedBrand: 'SynBio' });
    expect(legacyBrandColumn.ok).toBe(true);
    if (!legacyBrandColumn.ok) return;
    expect(legacyBrandColumn.rows[0]).toMatchObject({
      brand: 'MockLab',
      name: '',
      catalogNumber: 'CAT-1',
      status: 'ready',
    });
    expect(legacyBrandColumn.rows[0].note).not.toContain('品牌');
  });

  it('keeps a matching legacy brand column as brand, not as product name', () => {
    const parsed = parsePricingAdjustmentImport([
      ['品牌', '货号', '市场价格'],
      ['SynBio', 'CAT-1', 88],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows[0]).toMatchObject({
      brand: 'SynBio',
      name: '',
      catalogNumber: 'CAT-1',
      status: 'ready',
    });
  });

  it('sends name-conflict rows to review instead of writing them', () => {
    const parsed = parsePricingAdjustmentImport([
      ['商品名', '货号', '市场价格'],
      ['另一商品', 'CAT-1', 88],
      ['测试抗体', 'CAT-2', 99],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const matched = applyCatalogMatchResults(parsed.rows, [
      { catalogNumber: 'CAT-1', spec: '', matched: false, name: '测试抗体', nameConflict: true },
      { catalogNumber: 'CAT-2', spec: '', matched: true, name: '测试抗体' },
    ]);
    expect(matched[0]).toMatchObject({
      status: 'review',
      note: '货号重合但商品不一致（站内：测试抗体）',
      siteName: '测试抗体',
    });
    expect(matched[1]).toMatchObject({
      status: 'ready',
      note: '已匹配：测试抗体',
    });
    expect(summarizeImportedAdjustmentRows(matched)).toMatchObject({
      matched: 1,
      review: 1,
      unmatched: 0,
      usable: 1,
    });

    const clientReviewed = applyCatalogMatchResults(parsed.rows.slice(0, 1), [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体' },
    ]);
    expect(clientReviewed[0].status).toBe('review');
  });

  it('lets a reviewer confirm or skip name-conflict rows so they can finish the batch', () => {
    const parsed = parsePricingAdjustmentImport([
      ['商品名', '货号', '市场价格'],
      ['另一商品', 'CAT-1', 88],
      ['第三商品', 'CAT-2', 99],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const matched = applyCatalogMatchResults(parsed.rows, [
      { catalogNumber: 'CAT-1', spec: '', matched: false, name: '测试抗体', nameConflict: true },
      {
        catalogNumber: 'CAT-2',
        spec: '',
        matched: false,
        name: 'SynBio、MockLab',
        productName: 'SynBio、MockLab',
        ambiguous: true,
        candidateBrands: ['SynBio', 'MockLab'],
      },
    ]);
    const confirmed = applyImportedReviewDecision(matched, matched[0], { action: 'confirm' });
    expect(confirmed[0]).toMatchObject({
      status: 'ready',
      note: '已匹配（人工确认）：测试抗体',
    });
    expect(importedRowIsMatched(confirmed[0])).toBe(true);

    const skipped = applyImportedReviewDecision(matched, matched[1], { action: 'skip' });
    expect(skipped[1]).toMatchObject({
      status: 'invalid',
      note: '已跳过，不改价',
    });

    const branded = applyImportedReviewDecision(matched, matched[1], { action: 'confirm', brand: 'MockLab' });
    expect(branded[1]).toMatchObject({
      status: 'ready',
      brand: 'MockLab',
    });

    const allNameConflicts = confirmNameConflictReviewRows(matched);
    expect(allNameConflicts[0].status).toBe('ready');
    expect(allNameConflicts[1].status).toBe('review');
  });

  it('keeps a catalog match when names overlap or keywords align', () => {
    const parsed = parsePricingAdjustmentImport([
      ['商品名', '货号', '市场价格'],
      ['Phospho-Akt Antibody', 'CAT-1', 88],
      ['测试抗体 一抗', 'CAT-2', 99],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const matched = applyCatalogMatchResults(parsed.rows, [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: 'Phospho-Akt (Rabbit mAb)' },
      { catalogNumber: 'CAT-2', spec: '', matched: true, name: '测试抗体' },
    ]);
    expect(matched[0]).toMatchObject({
      status: 'ready',
      note: '已匹配：Phospho-Akt (Rabbit mAb)',
    });
    expect(matched[1]).toMatchObject({
      status: 'ready',
      note: '已匹配：测试抗体',
    });
  });

  it('matches by catalog when the imported name is empty', () => {
    const parsed = parsePricingAdjustmentImport([
      ['品牌', '货号', '市场价格'],
      ['SynBio', 'CAT-1', 88],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const matched = applyCatalogMatchResults(parsed.rows, [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体' },
    ]);
    expect(matched[0]).toMatchObject({
      status: 'ready',
      note: '已匹配：测试抗体',
    });
  });

  it('classifies imported names by overlap and keywords', () => {
    expect(assessImportedProductName('另一商品', '测试抗体').identity).toBe('conflict');
    expect(assessImportedProductName('测试抗体 一抗', '测试抗体').identity).toBe('align');
    expect(assessImportedProductName('Phospho-Akt Antibody', 'Phospho-Akt (Rabbit mAb)').identity).toBe('align');
    expect(assessImportedProductName('Beta Catenin', 'Catenin Beta').identity).toBe('keyword');
    expect(assessImportedProductName('', '测试抗体').identity).toBe('skip');
    expect(assessImportedProductName('MockLab p53', 'MockLab GAPDH', { brand: 'MockLab' }).identity).toBe('conflict');
    expect(assessImportedProductName('SynBio 一抗', 'SynBio 二抗', { brand: 'SynBio' }).identity).toBe('conflict');
    expect(assessImportedProductName('CD3抗体', 'CD4抗体').identity).toBe('conflict');
    expect(assessImportedProductName('p53', 'p51').identity).toBe('conflict');
    expect(assessImportedProductName('Mouse / Rat IgG Antibody', 'Mouse / Rat IgG').identity).toBe('align');
  });

  it('uses the full site product name when a spec suffix is present', () => {
    const parsed = parsePricingAdjustmentImport([
      ['商品名', '货号', '市场价格'],
      ['Mouse / Rat IgG Antibody', 'CAT-1', 88],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const withProductName = applyCatalogMatchResults(parsed.rows, [
      {
        catalogNumber: 'CAT-1',
        spec: '',
        matched: true,
        name: 'Mouse / Rat IgG / 100ul',
        productName: 'Mouse / Rat IgG',
      },
    ]);
    expect(withProductName[0]).toMatchObject({
      status: 'ready',
      note: '已匹配：Mouse / Rat IgG / 100ul',
    });

    const specRow = { ...parsed.rows[0], spec: '100ul' };
    const strippedBySpec = applyCatalogMatchResults([specRow], [
      { catalogNumber: 'CAT-1', spec: '100ul', matched: true, name: 'Mouse / Rat IgG / 100ul' },
    ]);
    expect(strippedBySpec[0].status).toBe('ready');
  });

  it('skips catalog rematch after rows are already matched and none are missing', () => {
    const parsed = parsePricingAdjustmentImport([
      ['品牌', '货号', '市场价格'],
      ['SynBio', 'CAT-1', 88],
      ['SynBio', 'MISSING', 99],
    ], { selectedBrand: 'SynBio' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(importedRowsNeedCatalogRematch(parsed.rows)).toBe(true);
    expect(parsed.rows.every((row) => row.note === '待核对货号')).toBe(true);

    const matched = applyCatalogMatchResults(parsed.rows, [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体' },
      { catalogNumber: 'MISSING', spec: '', matched: false, name: null },
    ]);
    expect(importedRowsNeedCatalogRematch(matched)).toBe(true);
    expect(matched[1]).toMatchObject({ status: 'invalid', note: '未找到商品' });

    const recovered = applyCatalogMatchResults(matched, [
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体' },
      { catalogNumber: 'MISSING', spec: '', matched: true, name: '新抗体' },
    ]);
    expect(importedRowsNeedCatalogRematch(recovered)).toBe(false);
    expect(recovered.every((row) => row.note.startsWith('已匹配'))).toBe(true);
  });

  it('keeps names for server-side review and omits blank prices', () => {
    const row = {
      rowNumber: 2,
      brand: 'SynBio',
      name: '测试抗体',
      catalogNumber: 'CAT-1',
      spec: '',
      specIndex: 1,
      originalPrice: 120,
      price: 100,
      promotionalPrice: null,
      costPrice: 40,
      minimumSalePrice: null,
      status: 'ready' as const,
      note: '已匹配：测试抗体',
    };
    expect(toCatalogMatchItem(row)).toEqual({ catalogNumber: 'CAT-1', brand: 'SynBio' });
    expect(toCatalogMatchItem({ ...row, spec: '100ul' })).toEqual({
      catalogNumber: 'CAT-1',
      spec: '100ul',
      brand: 'SynBio',
    });
    expect(toCatalogMatchItem({ ...row, brand: '' })).toEqual({ catalogNumber: 'CAT-1' });
    expect(toCatalogPriceItem(row)).toEqual({
      name: '测试抗体',
      catalogNumber: 'CAT-1',
      brand: 'SynBio',
      originalPrice: 120,
      price: 100,
      costPrice: 40,
    });
  });
});

describe('strict pricing rows', () => {
  it.each([
    ['货号,货号,售价', ['A', 'B']],
    ['catalog,货号,售价', ['A', 'B']],
    ['品牌,货号,brand,售价', ['A', 'C']],
    ['货号,售价,price', ['B', 'C']],
    ['货号,规格2,售价,规格2,成本价', ['B', 'D']],
    ['货号,Spec_2,售价,包装规格2,成本价', ['B', 'D']],
    ['货号,目标字段,field,目标值', ['B', 'C']],
    ['货号,目标字段,目标值,value', ['C', 'D']],
  ] as const)('rejects duplicate semantic headers in %s at both physical columns', (header, columns) => {
    const result = parsePricingAdjustmentImport([[], header.split(','), ['A', 'A', 10]]);
    expect(result).toMatchObject({
      ok: false, code: 'INVALID_HEADERS',
      rowErrors: columns.map(physicalColumn => ({ row: 2, physicalColumn, code: 'DUPLICATE_HEADER' })),
    });
  });

  it.each(['Spec2', 'Specification2', 'Spec_2', 'Pack2', 'Package2', '包装规格2', '主规格2'])(
    'rejects %s combined with long-format columns', header => {
      expect(parsePricingAdjustmentImport([
        [], ['SKU', header, 'field', 'value'], ['A', 'Box', 'price', 90],
      ])).toMatchObject({
        ok: false, code: 'MIXED_FORMAT',
        rowErrors: expect.arrayContaining([expect.objectContaining({
          row: 2, physicalColumn: 'B', column: header, code: 'MIXED_FORMAT',
        })]),
      });
    },
  );

  it('assigns prices to the correct primary and numbered spec aliases', () => {
    expect(parsePricingAdjustmentImport([
      ['SKU', '主规格', '成本价', 'Specification_12', '售价'],
      ['A', 'Single', 10, 'Box', 90],
    ])).toMatchObject({
      ok: true, rows: [
        { spec: 'Single', specIndex: 1, costPrice: 10, price: null },
        { spec: 'Box', specIndex: 12, costPrice: null, price: 90 },
      ],
    });
  });

  it.each(['规格2', 'Spec2'])('rejects a primary spec after %s', header => {
    expect(parsePricingAdjustmentImport([
      [], ['货号', header, '售价', '主规格', '成本价'], ['A', 'Box', 90, 'Single', 10],
    ])).toMatchObject({
      ok: false, code: 'INVALID_HEADERS',
      rowErrors: [{ row: 2, physicalColumn: 'D', column: '主规格' }],
    });
  });

  it('keeps sparse columns aligned during detection and explicit header parsing', () => {
    const header = ['货号'];
    header[2] = '售价';
    expect(parsePricingAdjustmentImport([header, ['A', null, 90]])).toMatchObject({
      ok: true, rows: [{ catalogNumber: 'A', price: 90 }],
    });
    header.splice(2, 0, 'SKU');
    expect(parsePricingAdjustmentImport([[], header], { headerRow: 2 })).toMatchObject({
      ok: false, code: 'INVALID_HEADERS',
      rowErrors: ['A', 'C'].map(physicalColumn => ({ row: 2, physicalColumn, code: 'DUPLICATE_HEADER' })),
    });
  });

  it('rejects unpaired long headers and long/wide mixtures before reading rows', () => {
    expect(parsePricingAdjustmentImport([
      ['货号', '售价', '目标字段'],
      ['A', 10, 'price'],
    ])).toMatchObject({ ok: false, code: 'INVALID_HEADERS', rowErrors: [{ row: 1, code: 'UNPAIRED_LONG_HEADER' }] });
    expect(parsePricingAdjustmentImport([
      ['货号', '目标字段', '目标值', '规格2'],
      ['A', 'price', 10, '100ul'],
    ])).toMatchObject({ ok: false, code: 'MIXED_FORMAT', rowErrors: expect.arrayContaining([expect.objectContaining({ row: 1, physicalColumn: 'D', code: 'MIXED_FORMAT' })]) });
    expect(parsePricingAdjustmentImport([
      ['货号', '规格2'],
      ['A', '100ul'],
    ])).toMatchObject({ ok: false, code: 'INVALID_HEADERS', rowErrors: [{ row: 1, code: 'ORPHAN_SPEC_HEADER' }] });
  });

  it('rejects blank long target values while retaining blank wide cells', () => {
    expect(parsePricingAdjustmentImport([
      ['货号', '目标字段', '目标值'],
      ['A', 'price', ''],
    ])).toMatchObject({
      ok: false,
      code: 'MISSING_TARGET_VALUE',
      rowErrors: [{ row: 2, column: '目标值', code: 'MISSING_TARGET_VALUE' }],
    });
    expect(parsePricingAdjustmentImport([
      ['货号', '售价', '成本价'],
      ['A', '', 10],
    ])).toMatchObject({ ok: true, rows: [{ price: null, costPrice: 10 }] });
  });

  it('keeps long and wide edits to different fields and distinguishes zero from blank', () => {
    const long = parsePricingAdjustmentImport([['title'], ['货号', '字段', '值'], ['0001', '原价', 123], ['0001', '售价', 0]]);
    expect(long).toMatchObject({ ok: true, rows: [{ rowNumber: 3, originalPrice: 123, price: null }, { price: 0 }] });
    const wide = parsePricingAdjustmentImport([['售价', '货号', '成本价'], [12, 'A', ''], ['', 'A', 4]]);
    expect(wide).toMatchObject({ ok: true, rows: [{ status: 'ready', price: 12 }, { status: 'ready', costPrice: 4 }] });
  });

  it('returns physical row and column errors for all invalid values', () => {
    for (const value of ['text', -1, NaN, '=A1+1', '1,2', '￥', true, { formula: 'A1+1', result: 5 }]) {
      const result = parsePricingAdjustmentImport([[], ['货号', '售价'], ['0001', value]]);
      expect(result).toMatchObject({ ok: false, rowErrors: [{ row: 3, column: '售价', code: expect.any(String), message: expect.any(String) }] });
    }
    for (const header of ['促销价格', 'promotion', 'promotionalPrice']) {
      expect(parsePricingAdjustmentImport([['货号', header], ['A', 0]])).toMatchObject({ ok: false, error: expect.stringContaining('/admin/promotions') });
    }
  });

  it('keeps manually confirmed identities across rematching', () => {
    const result = parsePricingAdjustmentImport([['货号', '售价', '商品名'], ['A', 10, 'Different']]);
    if (!result.ok) throw new Error(result.error);
    const conflict = [{ catalogNumber: 'A', spec: '', matched: false, name: 'Other', nameConflict: true }];
    const rows = confirmNameConflictReviewRows(applyCatalogMatchResults(result.rows, conflict));
    const [confirmed] = applyCatalogMatchResults(rows, conflict);
    expect(confirmed).toMatchObject({ status: 'ready', manuallyResolved: true });
    expect(toCatalogPriceItem(confirmed).manuallyResolved).toBe(true);
    expect(toCatalogMatchItem(confirmed).manuallyResolved).toBe(true);
  });
});

it('issues a text-catalog template with only editable fields', async () => {
  const { buildPricingAdjustmentTemplate } = await import('@/lib/pricing-adjustment-template');
  const { default: ExcelJS } = await import('exceljs');
  for (const canEdit of [true, false]) {
    const template = await buildPricingAdjustmentTemplate(canEdit);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(template.buffer).buffer);
    const sheet = workbook.worksheets[0];
    expect((sheet.getRow(1).values as string[]).slice(1)).toEqual([
      '品牌', '商品名', '货号', '主规格', '原价', '售价', ...(canEdit ? ['成本价'] : []), '最低限价',
    ]);
    expect(sheet.getColumn(3).numFmt).toBe('@');
  }
});
