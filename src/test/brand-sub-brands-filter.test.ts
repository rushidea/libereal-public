import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  brandDisablesSubBrands,
  isAllowedSubBrand,
  mergeBrandSubBrands,
} from '@/lib/brand-sub-brands';
import { buildDynamicFilterData, fetchProductFiltersCached } from '@/lib/product-filter-cache';
import { clearSearchDictionaryCache } from '@/lib/product-search-fuzzy';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

vi.mock('next/cache', () => ({
  unstable_cache: (build: () => unknown) => build,
  revalidateTag: vi.fn(),
}));
vi.mock('@/lib/ephemeral-store', () => ({
  isRedisEphemeralStoreConfigured: () => false,
  getEphemeralStore: vi.fn(),
}));

function insertProduct(id: string, brand: string, subBrand: string | null) {
  getTestDb().prepare(`
    INSERT INTO Product (id, name, catalogNumber, category, brand, subBrand, applications, reactivity,
      inStock, stockQuantity, promotion, hazardous, deletedAt, price, updatedAt)
    VALUES (?, ?, ?, '一抗', ?, ?, '[]', '[]', 1, -1, 0, 0, NULL, 10, CURRENT_TIMESTAMP)
  `).run(id, `Fixture ${id}`, id, brand, subBrand);
}

describe('brand sub-brand filter helpers', () => {
  it('disables all sub-brands for brands configured with subBrands: []', () => {
    expect(brandDisablesSubBrands('CST')).toBe(true);
    expect(brandDisablesSubBrands('Abcam')).toBe(true);
    expect(isAllowedSubBrand('CST', 'CST')).toBe(false);
    expect(isAllowedSubBrand('CST', 'LegacyLine')).toBe(false);
    expect(mergeBrandSubBrands('CST', [
      { name: 'CST', count: 12 },
      { name: 'LegacyLine', count: 3 },
    ])).toEqual([]);
  });

  it('suppresses self-referential sub-brands while keeping configured sub-brands', () => {
    expect(brandDisablesSubBrands('Thermo Fisher')).toBe(false);
    expect(brandDisablesSubBrands('Sigma-Aldrich')).toBe(false);
    expect(isAllowedSubBrand('Thermo Fisher', 'Thermo Fisher')).toBe(false);
    expect(isAllowedSubBrand('Thermo Fisher', 'thermo fisher')).toBe(false);
    expect(isAllowedSubBrand('Thermo Fisher', 'Gibco')).toBe(true);
    expect(isAllowedSubBrand('Sigma-Aldrich', 'Sigma®')).toBe(true);
    expect(isAllowedSubBrand('Fixture Brand', 'fixture brand')).toBe(false);
    expect(isAllowedSubBrand('Fixture Brand', 'Series A')).toBe(true);

    expect(mergeBrandSubBrands('Thermo Fisher', [
      { name: 'Thermo Fisher', count: 5 },
      { name: 'Gibco', count: 10 },
    ])).toEqual([{ name: 'Gibco', count: 10 }]);

    expect(mergeBrandSubBrands('Sigma-Aldrich', [
      { name: 'Sigma-Aldrich', count: 4 },
      { name: 'Sigma®', count: 7 },
    ])).toEqual([{ name: 'Sigma®', count: 7 }]);
  });
});

describe('product filter cache sub-brand suppression backed by SQLite', () => {
  beforeAll(() => { getTestDb(); });
  beforeEach(() => {
    clearSearchDictionaryCache();
    clearAllTables(getTestDb());
  });
  afterAll(() => { closeTestDb(); });

  it('never exposes sub-brands for CST even with legacy self-referential DB rows', async () => {
    insertProduct('cst-1', 'CST', 'CST');
    insertProduct('cst-2', 'CST', 'LegacySub');
    insertProduct('tf-1', 'Thermo Fisher', 'Thermo Fisher');
    insertProduct('tf-2', 'Thermo Fisher', 'Gibco');
    insertProduct('sig-1', 'Sigma-Aldrich', 'Sigma-Aldrich');
    insertProduct('sig-2', 'Sigma-Aldrich', 'Sigma®');

    const legacy = await fetchProductFiltersCached();
    expect(legacy.brandSubBrands.CST).toEqual([]);
    expect(legacy.brandSubBrands['Thermo Fisher']).toEqual([{ name: 'Gibco', count: 1 }]);
    expect(legacy.brandSubBrands['Sigma-Aldrich']).toEqual([{ name: 'Sigma®', count: 1 }]);

    const cstData = await buildDynamicFilterData({ brands: ['CST'] });
    const cstOption = cstData.facets.find((facet) => facet.key === 'brand')?.options.find((opt) => opt.value === 'CST');
    expect(cstOption?.selected).toBe(true);
    expect(cstOption?.subOptions).toBeUndefined();

    const tfData = await buildDynamicFilterData({ brands: ['Thermo Fisher'] });
    const tfOption = tfData.facets.find((facet) => facet.key === 'brand')?.options.find((opt) => opt.value === 'Thermo Fisher');
    expect(tfOption?.subOptions).toEqual([{ value: 'Gibco', label: 'Gibco', count: 1, selected: false }]);

    const sigData = await buildDynamicFilterData({ brands: ['Sigma-Aldrich'] });
    const sigOption = sigData.facets.find((facet) => facet.key === 'brand')?.options.find((opt) => opt.value === 'Sigma-Aldrich');
    expect(sigOption?.subOptions).toEqual([{ value: 'Sigma®', label: 'Sigma®', count: 1, selected: false }]);
  });
});
