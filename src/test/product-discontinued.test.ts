import { describe, expect, it } from 'vitest';
import { getProductDiscontinuedInfo } from '@/lib/product-discontinued';

describe('getProductDiscontinuedInfo', () => {
  it('returns inactive when attributes are absent or normal', () => {
    expect(getProductDiscontinuedInfo(undefined)).toEqual({
      isDiscontinued: false,
      replacementCatalogNumber: null,
    });
    expect(
      getProductDiscontinuedInfo([
        { key: 'product_line', value: 'PeproTech' },
        { key: 'product_status', value: '在售' },
      ]),
    ).toEqual({
      isDiscontinued: false,
      replacementCatalogNumber: null,
    });
  });

  it('detects Chinese and English discontinued markers with replacement SKU', () => {
    expect(
      getProductDiscontinuedInfo([
        { key: 'product_status', value: '已下架' },
        { key: 'replacement_catalog_number', value: '100-35B' },
      ]),
    ).toEqual({
      isDiscontinued: true,
      replacementCatalogNumber: '100-35B',
    });

    expect(
      getProductDiscontinuedInfo([
        { key: 'product_status', value: 'Discontinued' },
        { key: 'replacement_catalog_number', value: '500-P82BT' },
      ]),
    ).toEqual({
      isDiscontinued: true,
      replacementCatalogNumber: '500-P82BT',
    });
  });
});
