import { describe, expect, it } from 'vitest';
import {
  extractSpecFromCatalogNumber,
  getVariantOptionCopy,
  mergeProductPackageOptions,
  resolveProductDisplaySpec,
  sortProductVariants,
} from '@/lib/product-variants';

describe('mergeProductPackageOptions', () => {
  it('keeps the unit product alongside a multipack package variant', () => {
    const merged = mergeProductPackageOptions(
      { catalogNumber: 'SV30303.01', spec: '500mL', price: 55 },
      [{ id: 'v-case', catalogNumber: 'SV30303.01', spec: '500mL × 10瓶', price: 480 }],
    );

    expect(merged).toEqual([
      { catalogNumber: 'SV30303.01', spec: '500mL', price: 55 },
      { id: 'v-case', catalogNumber: 'SV30303.01', spec: '500mL × 10瓶', price: 480 },
    ]);
  });

  it('does not duplicate a base spec already present in package variants', () => {
    const merged = mergeProductPackageOptions(
      { catalogNumber: 'AM1981a', spec: '400 µl', price: 4550 },
      [
        { id: 'v-400', catalogNumber: 'AM1981a', spec: '400 µl', price: 4550 },
        { id: 'v-50', catalogNumber: 'AM1981a', spec: '50 µl', price: 1250 },
      ],
    );

    expect(merged).toEqual([
      { id: 'v-400', catalogNumber: 'AM1981a', spec: '400 µl', price: 4550 },
      { id: 'v-50', catalogNumber: 'AM1981a', spec: '50 µl', price: 1250 },
    ]);
  });

  it('deduplicates equivalent micro-sign variants across µ, μ, and u', () => {
    const merged = mergeProductPackageOptions(
      { catalogNumber: 'ab16667', spec: '20 µL', price: 914.4 },
      [
        { id: 'v-20', catalogNumber: 'ab16667-20uL', spec: '20μl', price: 914.4 },
        { id: 'v-100', catalogNumber: 'ab16667-100uL', spec: '100µL', price: 2679.12 },
      ],
    );
    expect(merged).toEqual([
      { id: 'v-20', catalogNumber: 'ab16667-20uL', spec: '20μl', price: 914.4 },
      { id: 'v-100', catalogNumber: 'ab16667-100uL', spec: '100µL', price: 2679.12 },
    ]);
  });

  it('preserves the package id when it is the only distinct option', () => {
    const merged = mergeProductPackageOptions(
      { catalogNumber: 'X-1', spec: '500mL', price: 55 },
      [{ id: 'v-1', catalogNumber: 'X-1', spec: '500mL', price: 55 }],
    );
    expect(merged).toEqual([{ id: 'v-1', catalogNumber: 'X-1', spec: '500mL', price: 55 }]);
  });
});

describe('getVariantOptionCopy', () => {
  it('shows packaging spec once without repeating the same line', () => {
    expect(getVariantOptionCopy({ catalogNumber: 'SV30303.01', spec: '500mL' })).toEqual({
      title: '500mL',
    });
    expect(getVariantOptionCopy({ catalogNumber: 'SV30303.01', spec: '500mL × 10瓶' })).toEqual({
      title: '500mL × 10瓶',
    });
  });

  it('does not mislabel Abcam uL/mL catalog numbers as 大包装', () => {
    expect(getVariantOptionCopy({ catalogNumber: 'ab16667-20uL', spec: '20µL', brand: 'Abcam' })).toEqual({
      title: '20µL',
    });
    expect(getVariantOptionCopy({ catalogNumber: 'ab16667-1mL', spec: '1mL', brand: 'Abcam' })).toEqual({
      title: '1mL',
    });
  });

  it('keeps a distinct CST size label as subtitle when it differs from spec', () => {
    expect(getVariantOptionCopy({ catalogNumber: '12345T', spec: '20 µl' })).toEqual({
      title: '20 µl',
      subtitle: '试验装',
    });
  });

  it('falls back to size suffix label when spec is missing', () => {
    expect(getVariantOptionCopy({ catalogNumber: '12345S' })).toEqual({
      title: '标准装',
    });
  });
});

describe('extractSpecFromCatalogNumber and resolveProductDisplaySpec', () => {
  it('extracts canonical specs from delimited catalog number suffixes including Sigma/Merck tails', () => {
    expect(extractSpecFromCatalogNumber('10104159001-100MG')).toBe('100 mg');
    expect(extractSpecFromCatalogNumber('A8056-10G')).toBe('10 g');
    expect(extractSpecFromCatalogNumber('AB1234-500UL')).toBe('500 µL');
    expect(extractSpecFromCatalogNumber('AB1234-500µL')).toBe('500 µL');
    expect(extractSpecFromCatalogNumber('KIT-96T')).toBe('96T');
    expect(extractSpecFromCatalogNumber('BUF-5x10ML')).toBe('5×10 mL');
    expect(extractSpecFromCatalogNumber('475870-25MGCN')).toBe('25 mg');
    expect(extractSpecFromCatalogNumber('53048-1MG-F')).toBe('1 mg');
    expect(extractSpecFromCatalogNumber('251010-1GM')).toBe('1 g');
    expect(extractSpecFromCatalogNumber('C8546-5KU')).toBe('5 kU');
    expect(extractSpecFromCatalogNumber('R8759-500UN')).toBe('500 U');
    expect(extractSpecFromCatalogNumber('N8035-15VL')).toBe('15 vials');
    expect(extractSpecFromCatalogNumber('N5514-10TAB')).toBe('10 tabs');
  });

  it('returns null for catalog numbers without delimited unit specs', () => {
    expect(extractSpecFromCatalogNumber('SC-9042')).toBeNull();
    expect(extractSpecFromCatalogNumber('11-0990-82')).toBeNull();
    expect(extractSpecFromCatalogNumber('9999S')).toBeNull();
    expect(extractSpecFromCatalogNumber('10104159001')).toBeNull();
    expect(extractSpecFromCatalogNumber('13358-U')).toBeNull();
    expect(extractSpecFromCatalogNumber('Fxxx-1A-G')).toBeNull();
    expect(extractSpecFromCatalogNumber('31310')).toBeNull();
    expect(extractSpecFromCatalogNumber('100T')).toBeNull();
  });

  it('prefers explicit non-placeholder spec over catalog extraction', () => {
    expect(resolveProductDisplaySpec({ catalogNumber: 'A8056-10G', spec: '10 g / 瓶' })).toBe('10 g / 瓶');
    expect(resolveProductDisplaySpec({ catalogNumber: 'A8056-10G', spec: '  ' })).toBe('10 g');
    expect(resolveProductDisplaySpec({ catalogNumber: 'A8056-10G', spec: '标准规格' })).toBe('10 g');
    expect(resolveProductDisplaySpec({ catalogNumber: 'SC-9042', spec: '' })).toBeNull();
  });

  it('uses extracted catalog spec in getVariantOptionCopy when spec is missing', () => {
    expect(getVariantOptionCopy({ catalogNumber: 'A8056-10G', spec: '' })).toEqual({ title: '10 g' });
    expect(getVariantOptionCopy({ catalogNumber: '475870-25MGCN', spec: null })).toEqual({ title: '25 mg' });
  });
});

describe('sortProductVariants', () => {
  it('sorts Abcam liquid specs by volume ascending even when catalogNumber order differs', () => {
    const sorted = sortProductVariants(
      [
        { catalogNumber: 'ab16667-100uL', spec: '100µL', price: 2679.12 },
        { catalogNumber: 'ab16667-1mL', spec: '1mL', price: 5865.27 },
        { catalogNumber: 'ab16667-20uL', spec: '20µL', price: 914.4 },
        { catalogNumber: 'ab16667-500uL', spec: '500µL', price: 3878.27 },
      ],
      'Abcam',
    );
    expect(sorted.map((item) => item.spec)).toEqual(['20µL', '100µL', '500µL', '1mL']);
  });

  it('sorts mass specs (µg -> mg) and multipack kits ascending', () => {
    const sorted = sortProductVariants([
      { catalogNumber: 'ab100-1mg', spec: '1mg', price: 2000 },
      { catalogNumber: 'ab100-20ug', spec: '20µg', price: 500 },
      { catalogNumber: 'ab100-100ug', spec: '100µg', price: 1100 },
    ]);
    expect(sorted.map((item) => item.spec)).toEqual(['20µg', '100µg', '1mg']);

    const kitSorted = sortProductVariants([
      { catalogNumber: 'ab112128-100x96Tests', spec: '100 x 96 Tests', price: 50617.22 },
      { catalogNumber: 'ab112128-1x96Tests', spec: '1 x 96 Tests', price: 1953.77 },
      { catalogNumber: 'ab112128-10x96Tests', spec: '10 x 96 Tests', price: 6835.37 },
    ]);
    expect(kitSorted.map((item) => item.spec)).toEqual(['1 x 96 Tests', '10 x 96 Tests', '100 x 96 Tests']);
  });

  it('sorts CST size siblings in T -> S -> L order', () => {
    const sorted = sortProductVariants(
      [
        { catalogNumber: '2118L', spec: '300µL', price: 10280 },
        { catalogNumber: '2118S', spec: '100µL', price: 4250 },
        { catalogNumber: '2118T', spec: '20µL', price: 2030 },
      ],
      'CST',
    );
    expect(sorted.map((item) => item.catalogNumber)).toEqual(['2118T', '2118S', '2118L']);
  });
});
