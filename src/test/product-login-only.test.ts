import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/wechat-articles', () => ({ getAllWechatArticleMetas: () => [] }));
import {
  assertCatalogLinesAvailable,
  getStorefrontProductWhere,
  isStorefrontProductVisible,
  STOREFRONT_HIDDEN_HAZARDOUS,
  STOREFRONT_MEMBER_VISIBLE_WHERE,
} from '@/lib/product-visibility';
import { attachDisplayPrice } from '@/lib/product-display';
import { buildProductSearchWhere } from '@/lib/product-search';
import { STOREFRONT_SITEMAP_PRODUCT_WHERE } from '@/lib/seo/public-urls';
import { buildProductSitemapEntries, listProductSitemapShardIds } from '@/lib/seo/sitemap-entries';
import { prisma } from '@/lib/prisma';

describe('Product.loginOnly visibility core', () => {
  it('excludes loginOnly products from the default guest storefront baseline', () => {
    expect(STOREFRONT_HIDDEN_HAZARDOUS).toEqual({
      hazardous: false,
      isListed: true,
      deletedAt: null,
      loginOnly: false,
    });
    expect(STOREFRONT_MEMBER_VISIBLE_WHERE).toEqual({
      hazardous: false,
      isListed: true,
      deletedAt: null,
    });
    expect(getStorefrontProductWhere(false)).toEqual(STOREFRONT_HIDDEN_HAZARDOUS);
    expect(getStorefrontProductWhere(true)).toEqual(STOREFRONT_MEMBER_VISIBLE_WHERE);
  });

  it('gates loginOnly products strictly to callers with canViewLoginOnly=true', () => {
    const restricted = { isListed: true, deletedAt: null, hazardous: false, loginOnly: true };
    const hazAndLoginOnly = { isListed: false, deletedAt: null, hazardous: true, loginOnly: true };
    const unlistedNotFound = { isListed: false, deletedAt: null, hazardous: false, loginOnly: true };

    expect(isStorefrontProductVisible(restricted)).toBe(false);
    expect(isStorefrontProductVisible(restricted, { canViewLoginOnly: false })).toBe(false);
    expect(isStorefrontProductVisible(restricted, { canViewLoginOnly: true })).toBe(true);

    // Hazardous and unlisted stay hidden even for formal members
    expect(isStorefrontProductVisible(hazAndLoginOnly, { canViewLoginOnly: true })).toBe(false);
    expect(isStorefrontProductVisible(unlistedNotFound, { canViewLoginOnly: true })).toBe(false);
  });

  it('enforces canViewLoginOnly in assertCatalogLinesAvailable', async () => {
    const tx = {
      productVariant: { findMany: vi.fn().mockResolvedValue([]) },
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p-login',
            catalogNumber: 'S-036-1ML',
            spec: '1 mL',
            name: 'Restricted item',
            brand: 'Sigma-Aldrich',
            isListed: true,
            deletedAt: null,
            hazardous: false,
            loginOnly: true,
          },
        ]),
      },
    } as unknown as Parameters<typeof assertCatalogLinesAvailable>[0];

    await expect(
      assertCatalogLinesAvailable(tx, [{ productId: 'p-login', name: 'Restricted item' }]),
    ).rejects.toThrow();

    await expect(
      assertCatalogLinesAvailable(
        tx,
        [{ productId: 'p-login', name: 'Restricted item' }],
        { canViewLoginOnly: true },
      ),
    ).resolves.toEqual([
      { productId: 'p-login', variantId: null, spec: '1 mL', inventoryExempt: false },
    ]);
  });
});

describe('Product.loginOnly display & inquiry enforcement', () => {
  it('forces inquiry-only display even if fixed prices exist on a loginOnly product', () => {
    const result = attachDisplayPrice(
      {
        id: 'p1',
        brand: 'Sigma-Aldrich',
        pricingMode: 'fixed',
        loginOnly: true,
        price: 500,
        originalPrice: 600,
        promotionalPrice: 400,
      },
      true,
    );
    expect(result.displayPrice.hasPrice).toBe(false);
    expect(result.displayPrice.salePrice).toBe(0);
  });
});

describe('Product.loginOnly search and sitemap gating', () => {
  it('applies loginOnly: false only for guest storefront searches', () => {
    const guestWhere = buildProductSearchWhere({ keyword: 'D2650' }, 'storefront', undefined, undefined, false);
    const memberWhere = buildProductSearchWhere({ keyword: 'D2650' }, 'storefront', undefined, undefined, true);
    const adminWhere = buildProductSearchWhere({ keyword: 'D2650' }, 'admin', undefined, undefined, false);

    expect(guestWhere).toMatchObject({ isListed: true, hazardous: false, deletedAt: null, loginOnly: false });
    expect(memberWhere).toMatchObject({ isListed: true, hazardous: false, deletedAt: null });
    expect(memberWhere).not.toHaveProperty('loginOnly');
    expect(adminWhere).not.toHaveProperty('loginOnly');
  });

  it('excludes loginOnly=1 products from sitemap SQL and storefront where filter', async () => {
    const querySpy = vi.spyOn(prisma, '$queryRaw')
      .mockResolvedValueOnce([{ n: 10 }])
      .mockResolvedValueOnce([
        { brand: 'CST', catalogNumber: '9272S', updatedAt: '2026-12-20T00:00:00.000Z' },
      ]);

    await listProductSitemapShardIds();
    const entries = await buildProductSitemapEntries(0);

    expect(querySpy).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(querySpy.mock.calls[0])).toContain('loginOnly = 0');
    expect(JSON.stringify(querySpy.mock.calls[1])).toContain('loginOnly = 0');
    expect(entries.map((entry) => entry.loc)).toEqual(['https://libereal.cn/products/9272S?brand=CST']);
    expect(STOREFRONT_SITEMAP_PRODUCT_WHERE).toMatchObject({
      loginOnly: false,
      hazardous: false,
      isListed: true,
      deletedAt: null,
    });

    querySpy.mockRestore();
  });
});
