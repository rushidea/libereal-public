import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/wechat-articles', () => ({ getAllWechatArticleMetas: () => [] }));
import {
  assertCatalogLinesAvailable,
  getStorefrontOrderableProductWhere,
  getStorefrontProductWhere,
  isStorefrontProductOrderable,
  isStorefrontProductVisible,
  STOREFRONT_HIDDEN_HAZARDOUS,
  STOREFRONT_MEMBER_ORDERABLE_WHERE,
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
      isListed: true,
      deletedAt: null,
    });
    expect(STOREFRONT_MEMBER_ORDERABLE_WHERE).toEqual({
      hazardous: false,
      isListed: true,
      deletedAt: null,
    });
    expect(getStorefrontProductWhere(false)).toEqual(STOREFRONT_HIDDEN_HAZARDOUS);
    expect(getStorefrontProductWhere(true)).toEqual(STOREFRONT_MEMBER_VISIBLE_WHERE);
    expect(getStorefrontOrderableProductWhere(false)).toEqual(STOREFRONT_HIDDEN_HAZARDOUS);
    expect(getStorefrontOrderableProductWhere(true)).toEqual(STOREFRONT_MEMBER_ORDERABLE_WHERE);
  });

  it('gates loginOnly and listed hazardous products strictly to formal members for viewing, while blocking hazardous ordering', () => {
    const restricted = { isListed: true, deletedAt: null, hazardous: false, loginOnly: true };
    const listedHaz = { isListed: true, deletedAt: null, hazardous: true, loginOnly: false };
    const listedHazLoginOnly = { isListed: true, deletedAt: null, hazardous: true, loginOnly: true };
    const hazAndUnlisted = { isListed: false, deletedAt: null, hazardous: true, loginOnly: true };
    const unlistedNotFound = { isListed: false, deletedAt: null, hazardous: false, loginOnly: true };

    expect(isStorefrontProductVisible(restricted)).toBe(false);
    expect(isStorefrontProductVisible(restricted, { canViewLoginOnly: false })).toBe(false);
    expect(isStorefrontProductVisible(restricted, { canViewLoginOnly: true })).toBe(true);
    expect(isStorefrontProductOrderable(restricted, { canViewLoginOnly: true })).toBe(true);

    // Listed hazardous is viewable by formal members only, never orderable
    expect(isStorefrontProductVisible(listedHaz, { canViewLoginOnly: false })).toBe(false);
    expect(isStorefrontProductVisible(listedHaz, { canViewLoginOnly: true })).toBe(true);
    expect(isStorefrontProductOrderable(listedHaz, { canViewLoginOnly: true })).toBe(false);
    expect(isStorefrontProductVisible(listedHazLoginOnly, { canViewLoginOnly: false })).toBe(false);
    expect(isStorefrontProductVisible(listedHazLoginOnly, { canViewLoginOnly: true })).toBe(true);
    expect(isStorefrontProductOrderable(listedHazLoginOnly, { canViewLoginOnly: true })).toBe(false);

    // Unlisted stays hidden even for formal members
    expect(isStorefrontProductVisible(hazAndUnlisted, { canViewLoginOnly: true })).toBe(false);
    expect(isStorefrontProductVisible(unlistedNotFound, { canViewLoginOnly: true })).toBe(false);
  });

  it('blocks hazardous lines in assertCatalogLinesAvailable with customer-facing contact message', async () => {
    const tx = {
      productVariant: { findMany: vi.fn().mockResolvedValue([]) },
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p-haz',
            catalogNumber: 'HZ-100',
            spec: '500 mL',
            name: 'Hazardous Reagent',
            brand: 'Sigma-Aldrich',
            isListed: true,
            deletedAt: null,
            hazardous: true,
            loginOnly: false,
          },
        ]),
      },
    } as unknown as Parameters<typeof assertCatalogLinesAvailable>[0];

    await expect(
      assertCatalogLinesAvailable(
        tx,
        [{ productId: 'p-haz', name: 'Hazardous Reagent' }],
        { canViewLoginOnly: true },
      ),
    ).rejects.toMatchObject({
      isHazardous: true,
      customerMessage: '该产品无法订购，请联系客服',
    });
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
    expect(memberWhere).toMatchObject({ isListed: true, deletedAt: null });
    expect(memberWhere).not.toHaveProperty('loginOnly');
    expect(memberWhere).not.toHaveProperty('hazardous');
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
