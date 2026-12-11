import { describe, expect, it } from 'vitest';
import { isSecureProductImageSource } from '@/lib/product-image-source';

describe('product image sources', () => {
  it.each(['/images/synthetic-item.webp', 'https://images.example.invalid/synthetic-item.png'])('accepts a policy-compatible source %s', (source) => {
    expect(isSecureProductImageSource(source)).toBe(true);
  });
  it.each([undefined, null, '', 'http://images.example.invalid/item.png', '//images.example.invalid/item.png', '/\\images.example.invalid/item.png', 'javascript:alert(1)', 'https://user:secret@example.invalid/item.png'])('rejects a source that needs the category fallback: %s', (source) => {
    expect(isSecureProductImageSource(source)).toBe(false);
  });
});
