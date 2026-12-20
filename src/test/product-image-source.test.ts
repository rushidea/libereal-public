import { describe, expect, it } from 'vitest';
import { isSecureProductImageSource } from '@/lib/product-image-source';
import { isValidProductImageUrl } from '@/lib/productImage';

describe('product image sources', () => {
  it.each(['/images/synthetic-item.webp', ' https://images.example.invalid/synthetic-item.png '])('accepts a policy-compatible source %s', (source) => {
    expect(isSecureProductImageSource(source)).toBe(true);
    expect(isValidProductImageUrl(source)).toBe(true);
  });
  it.each([
    undefined, null, '', 'http://images.example.invalid/item.png', '//images.example.invalid/item.png',
    '/\t/images.example.invalid/item.png', '/\\images.example.invalid/item.png',
    'javascript:void(0)', 'https://fixture:fixture@example.invalid/item.png',
  ])('rejects a source that needs the category fallback: %j', (source) => {
    expect(isSecureProductImageSource(source)).toBe(false);
    expect(isValidProductImageUrl(source)).toBe(false);
  });

  it('rejects ASCII controls before, inside and after a source', () => {
    const source = '/images/synthetic-item.webp';
    for (const code of [...Array.from({ length: 32 }, (_, index) => index), 127]) {
      const control = String.fromCharCode(code);
      expect(isSecureProductImageSource(`${control}${source}`)).toBe(false);
      expect(isSecureProductImageSource(`${source}${control}`)).toBe(false);
      expect(isSecureProductImageSource(`/images/${control}synthetic-item.webp`)).toBe(false);
    }
  });
});
