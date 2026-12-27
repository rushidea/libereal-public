import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { decodeProductRouteParam, getProductDetailHref } from '@/lib/product-href';

const wishlistDeleteMany = vi.hoisted(() => vi.fn(async () => ({ count: 1 })));
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'user-decode-test' } }) }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    wishlist: { deleteMany: wishlistDeleteMany },
  },
}));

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

  it('decodes percent-encoded prod: productId in DELETE /api/wishlist/[productId]', async () => {
    const { DELETE } = await import('@/app/api/wishlist/[productId]/route');
    const req = new NextRequest('https://example.test/api/wishlist/prod%3Aa9c08c7b7b7fb076f145', { method: 'DELETE' });
    const res = await DELETE(req, { params: Promise.resolve({ productId: 'prod%3Aa9c08c7b7b7fb076f145' }) });
    expect(res.status).toBe(200);
    expect(wishlistDeleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-decode-test', productId: 'prod:a9c08c7b7b7fb076f145' },
    });
  });
});
