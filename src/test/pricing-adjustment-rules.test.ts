import { describe, expect, it } from 'vitest';
import {
  rulePredicate,
  computeAdjustedPrice,
  parseCatalogMatchRequest,
  parsePriceAdjustmentRequest,
  shouldSkipInquiryAdjustment,
} from '@/lib/pricing-adjustment-rules';

describe('price adjustment rules', () => {
  it('requires an explicit valid brand default and rejects an unknown target', () => {
    const body = { target: 'brand_default_discount', brand: 'Fixture', reason: '核实资料', brandDefaultDiscountRate: 0.8 };
    expect(parsePriceAdjustmentRequest(body)).toMatchObject({ ok: true, value: { target: 'brand_default_discount', brandDefaultDiscountRate: 0.8, brand: 'Fixture' } });
    for (const brandDefaultDiscountRate of [null, undefined, '', '0.8', 0, -1, 1.1, NaN]) {
      expect(parsePriceAdjustmentRequest({ ...body, brandDefaultDiscountRate }).ok).toBe(false);
    }
    expect(parsePriceAdjustmentRequest({ ...body, brand: '' }).ok).toBe(false);
    expect(parsePriceAdjustmentRequest({ ...body, target: 'customer_default' }).ok).toBe(false);
  });
  it('raises, lowers and sets public prices without going below zero', () => {
    expect(computeAdjustedPrice(100, { mode: 'percent', direction: 'increase', amount: 10 })).toBe(110);
    expect(computeAdjustedPrice(100, { mode: 'percent', direction: 'decrease', amount: 10 })).toBe(90);
    expect(computeAdjustedPrice(100, { mode: 'amount', direction: 'decrease', amount: 150 })).toBe(0);
    expect(computeAdjustedPrice(null, { mode: 'set', direction: 'increase', amount: 88.888 })).toBe(88.89);
    expect(computeAdjustedPrice(null, { mode: 'percent', direction: 'increase', amount: 10 })).toBeNull();
  });

  it('requires an explicit site-wide confirmation even for the all scope', () => {
    const rule = { scope: 'category', mode: 'percent', amount: 5, reason: '全站调价' };
    expect(parsePriceAdjustmentRequest(rule).ok).toBe(false);
    expect(parsePriceAdjustmentRequest({ ...rule, scope: 'all', confirmSiteWide: 'true' }).ok).toBe(false);
    expect(parsePriceAdjustmentRequest({ ...rule, confirmSiteWide: true }).ok).toBe(true);
  });

  it('rejects invalid amounts and retired promotion inputs', () => {
    for (const amount of [-1, null, '', NaN, Infinity, 'bad', true, '=1+1']) {
      expect(parsePriceAdjustmentRequest({ mode: 'set', brand: 'Mock', amount }).ok).toBe(false);
    }
    for (const field of ['promotionalPrice', 'promotion']) {
      const parsed = parsePriceAdjustmentRequest({ mode: 'file', catalogItems: [{ catalogNumber: 'A', [field]: 0 }] });
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.error).toContain('/admin/promotions');
    }
  });

  it('matches the intersection of filters and preserves manual choices', () => {
    const rule = parsePriceAdjustmentRequest({ mode: 'set', amount: 70, brands: ['MOCK'], categories: ['Alpha'], specs: ['Box'], skus: ['A'] });
    expect(rule.ok).toBe(true);
    if (!rule.ok) return;
    const match = rulePredicate(rule.value);
    const row = { brand: ' mock ', category: 'alpha', subcategory: null, spec: 'box', catalogNumber: ' A ' };
    expect(match(row)).toBe(true);
    for (const field of ['brand', 'category', 'spec', 'catalogNumber']) expect(match({ ...row, [field]: 'Other' })).toBe(false);
    const input = { catalogItems: [{ catalogNumber: 'A', manuallyResolved: true, price: 0 }] };
    expect(parseCatalogMatchRequest(input)).toMatchObject({ items: [{ manuallyResolved: true }] });
    expect(parsePriceAdjustmentRequest({ mode: 'import', ...input })).toMatchObject({ value: input });
  });

  it('accepts an explicit brand or a file scope', () => {
    const parsed = parsePriceAdjustmentRequest({
      brand: 'CST',
      scope: 'category',
      priceField: 'price',
      mode: 'percent',
      direction: 'increase',
      amount: 5,
      includeVariants: false,
      reason: '年度调价',
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.includeVariants).toBe(false);

    const fileParsed = parsePriceAdjustmentRequest({
      scope: 'catalog',
      mode: 'file',
      reason: '按表格调价',
      catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }],
    });
    expect(fileParsed.ok).toBe(true);
  });

  it('skips inquiry products for percent or amount changes, but allows setting a public price', () => {
    expect(shouldSkipInquiryAdjustment('inquiry', 'percent')).toBe(true);
    expect(shouldSkipInquiryAdjustment('inquiry', 'amount')).toBe(true);
    expect(shouldSkipInquiryAdjustment('inquiry', 'set')).toBe(false);
    expect(shouldSkipInquiryAdjustment('inquiry', 'file')).toBe(false);
    expect(shouldSkipInquiryAdjustment('fixed', 'percent')).toBe(false);
  });

  it('accepts file-mode catalog items without a uniform amount', () => {
    const parsed = parsePriceAdjustmentRequest({
      brand: 'CST',
      scope: 'catalog',
      mode: 'file',
      reason: '按表格调价',
      catalogItems: [
        { catalogNumber: 'CAT-1', price: 110, costPrice: 40, minimumSalePrice: 90 },
      ],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.mode).toBe('file');
    expect(parsed.value.catalogItems?.[0]).toMatchObject({ catalogNumber: 'CAT-1', price: 110, costPrice: 40 });
    expect(parsed.value.catalogNumbers).toEqual(['CAT-1']);
  });

  it('rejects blank long target values in JSON and preserves row details for chunks', () => {
    const parsed = parsePriceAdjustmentRequest({
      scope: 'catalog',
      mode: 'file',
      catalogItems: [{ catalogNumber: 'CAT-1', targetField: 'price', value: '' }],
    });
    expect(parsed).toMatchObject({
      ok: false,
      rowErrors: [{ row: 1, column: 'value', code: 'MISSING_TARGET_VALUE' }],
    });
    const targetValueAlias = parsePriceAdjustmentRequest({
      scope: 'catalog',
      mode: 'file',
      chunkIndex: 0,
      chunkCount: 1,
      catalogItems: [{ catalogNumber: 'CAT-1', targetField: 'price', targetValue: '  ' }],
    });
    expect(targetValueAlias).toMatchObject({
      ok: false,
      rowErrors: [{ row: 1, column: 'targetValue', code: 'MISSING_TARGET_VALUE' }],
    });
  });

  it('loads file-mode products by the imported catalog, not by spec text', () => {
    const parsed = parsePriceAdjustmentRequest({
      brand: 'CST',
      scope: 'catalog',
      mode: 'file',
      reason: '按表格调价',
      catalogItems: [{ catalogNumber: 'CAT-1', spec: 'CAT-3', price: 110 }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.catalogNumbers).toEqual(['CAT-1']);
  });

  it('accepts a catalog match request without a brand', () => {
    const parsed = parseCatalogMatchRequest({
      catalogItems: [{ catalogNumber: 'CAT-1', spec: '100ul', brand: 'CST' }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.brand).toBe('');
    expect(parsed.items).toEqual([
      { catalogNumber: 'CAT-1', spec: '100ul', brand: 'CST' },
    ]);
  });

  it('accepts a catalog match request without prices or a reason', () => {
    const parsed = parseCatalogMatchRequest({
      brand: 'CST',
      catalogItems: [{ catalogNumber: 'CAT-1', spec: '100ul' }, { catalogNumber: 'CAT-2' }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.brand).toBe('CST');
    expect(parsed.items).toEqual([
      { catalogNumber: 'CAT-1', spec: '100ul' },
      { catalogNumber: 'CAT-2' },
    ]);
  });

  it('keeps the imported product name on a catalog match request', () => {
    const parsed = parseCatalogMatchRequest({
      brand: 'CST',
      catalogItems: [{ catalogNumber: 'CAT-1', name: '另一商品' }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.items).toEqual([{ catalogNumber: 'CAT-1', name: '另一商品' }]);
  });

  it('keeps imported names on a formula catalog request', () => {
    const parsed = parsePriceAdjustmentRequest({
      brand: 'CST',
      scope: 'catalog',
      catalogNumbers: ['CAT-1'],
      catalogItems: [{ catalogNumber: 'CAT-1', name: '另一商品' }],
      priceField: 'price',
      mode: 'percent',
      direction: 'increase',
      amount: 10,
      includeVariants: false,
      reason: '年度调价',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.catalogItems?.[0]).toMatchObject({ catalogNumber: 'CAT-1', name: '另一商品' });
  });

  it('deduplicates imported catalog numbers without regard to letter case', () => {
    const parsed = parsePriceAdjustmentRequest({
      brand: 'CST',
      scope: 'catalog',
      catalogNumbers: ['Ab-1', 'ab-1', 'AB-1'],
      priceField: 'price',
      mode: 'percent',
      direction: 'increase',
      amount: 5,
      includeVariants: false,
      reason: '年度调价',
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.catalogNumbers).toEqual(['Ab-1']);
  });
});
