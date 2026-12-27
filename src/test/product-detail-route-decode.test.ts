import { describe, expect, it } from 'vitest';
import { decodeProductRouteParam, getProductDetailHref } from '@/lib/product-href';

describe('product route param decoding and canonical hrefs', () => {
  it('decodes percent-encoded prod: IDs and special characters safely', () => {
    expect(decodeProductRouteParam('prod%3Aa9c08c7b7b7fb076f145')).toBe('prod:a9c08c7b7b7fb076f145');
    expect(decodeProductRouteParam('prod:a9c08c7b7b7fb076f145')).toBe('prod:a9c08c7b7b7fb076f145');
    expect(decodeProductRouteParam('900-K213K')).toBe('900-K213K');
    expect(decodeProductRouteParam('AB%2F123')).toBe('AB/123');
  });

  it('falls back to the raw param when percent encoding is malformed', () => {
    expect(decodeProductRouteParam('%E0%A4%A')).toBe('%E0%A4%A');
  });

  it('builds encoded catalogNumber + brand detail URLs', () => {
    expect(getProductDetailHref('900-K213K', 'Thermo Fisher')).toBe('/products/900-K213K?brand=Thermo%20Fisher');
  });
});
