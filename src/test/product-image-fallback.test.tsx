import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductImage from '@/components/ProductImage';
import {
  getFallbackProductImageUrl,
  getProductImageUrl,
  isValidProductImageUrl,
} from '@/lib/productImage';

describe('productImage external host & fallback chain', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    cleanup();
  });

  it('校验可信扩展名图与受控无后缀 CDN 图并拦截无效来源', () => {
    vi.stubEnv('PRODUCT_IMAGE_HOSTS', 'cdn.example.invalid');
    expect(isValidProductImageUrl('https://cdn.example.invalid/assets/object-123')).toBe(true);
    expect(isValidProductImageUrl('https://bucket.oss-cn-hangzhou.aliyuncs.com/2026/12/01/abcdef0123456789')).toBe(true);
    expect(isValidProductImageUrl('https://media.example.invalid/cdn-cgi/imagedelivery/abc/def/public')).toBe(true);
    expect(isValidProductImageUrl('https://media.example.invalid/products/123')).toBe(false);
    expect(isValidProductImageUrl('https://www.abcepta.com.cn/photo.jpg')).toBe(false);
    expect(isValidProductImageUrl('http://cdn.example.invalid/photo.jpg')).toBe(false);
    expect(
      getProductImageUrl({ imageUrl: 'https://www.abcepta.com.cn/photo.jpg', category: '一抗' }),
    ).toBe(getFallbackProductImageUrl({ category: '一抗' }));
  });

  it('主图加载失败时降级到分类兜底图，全部失败时渲染 fallback 占位', () => {
    const { container } = render(
      <div className="relative h-24 w-24">
        <ProductImage
          product={{
            imageUrl: 'https://cdn.example.invalid/primary.webp',
            category: '一抗',
          }}
          alt="Sample Product"
          fallback={<span data-testid="placeholder-fallback">fallback</span>}
        />
      </div>,
    );

    const img = () => container.querySelector('img') as HTMLImageElement | null;
    expect(img()).not.toBeNull();
    expect(img()?.getAttribute('src')).toContain('cdn.example.invalid');

    fireEvent.error(img()!);
    const fallbackUrl = getFallbackProductImageUrl({ category: '一抗' })!;
    expect(img()?.getAttribute('src')).toContain(encodeURIComponent(fallbackUrl));

    fireEvent.error(img()!);
    expect(img()).toBeNull();
    expect(screen.getByTestId('placeholder-fallback')).toBeInTheDocument();
  });
});
