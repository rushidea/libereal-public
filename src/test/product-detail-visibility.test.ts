import type { ReactElement } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductDetailPage, { generateMetadata } from '@/app/products/[id]/page';
import { ProductSearchService } from '@/lib/product-search';
import { getProductFulfillmentPresentation } from '@/lib/product-fulfillment';
import { verifyAndPriceItems } from '@/lib/pricing';
import type { Product } from '@/types/Product';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const mocks = vi.hoisted(() => ({ auth: vi.fn<() => Promise<{ user: { id: string } } | null>>(async () => null) }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not-found'); } }));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/app/products/[id]/ProductDetailClient', () => ({ default: () => null }));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));

function detailProps(id: string) {
  return { params: Promise.resolve({ id }), searchParams: Promise.resolve({}) };
}

describe('storefront product detail visibility', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    mocks.auth.mockResolvedValue(null);
    db.prepare(`INSERT INTO Product (id, catalogNumber, name, brand, spec, price, originalPrice, costPrice, isListed, loginOnly, hazardous, pricingMode, updatedAt) VALUES
      ('hidden','CAT-HIDDEN','隐藏商品','示例品牌','50 mL',100,200,60,0,0,0,'fixed',datetime('now')),
      ('inquiry','CAT-INQUIRY','询价商品','示例品牌','50 mL',100,200,60,1,0,0,'inquiry',datetime('now')),
      ('memberonly','CAT-MEMBER','仅会员询价商品','示例品牌','50 mL',100,200,60,1,1,0,'fixed',datetime('now')),
      ('haz-listed','CAT-HAZ-LISTED','已上架危化品','示例品牌','500 mL',100,200,60,1,0,1,'fixed',datetime('now')),
      ('haz-unlisted','CAT-HAZ-UNLISTED','未上架管制危化品','示例品牌','500 mL',100,200,60,0,1,1,'inquiry',datetime('now'))`).run();
    db.prepare(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, costPrice, isActive) VALUES
      ('active','inquiry','CAT-INQUIRY-50','50 mL',100,50,1),
      ('inactive','inquiry','CAT-INQUIRY-99','99 mL',99,40,0)`).run();
  });

  it.each(['hidden', 'CAT-HIDDEN', 'memberonly', 'CAT-MEMBER', 'haz-listed', 'CAT-HAZ-LISTED', 'haz-unlisted', 'CAT-HAZ-UNLISTED'])('returns not found for unlisted, loginOnly or hazardous products via %s for guests', async (id) => {
    await expect(ProductDetailPage(detailProps(id))).rejects.toThrow('not-found');
    await expect(generateMetadata(detailProps(id))).rejects.toThrow('not-found');
  });

  it('serves listed hazardous products only to formal members with noindex, no canonical/OG, no JSON-LD, while keeping unlisted hazardous hidden and unapproved users blocked', async () => {
    const db = getTestDb();
    db.prepare(`INSERT INTO User (id, email, name, role, approvalStatus, isNewUser, isFrozen, isBlacklisted, registrationStage, updatedAt)
      VALUES
        ('new-1', 'new@example.com', '待审核用户', 'USER', 'pending', 1, 0, 0, 'profile_complete', datetime('now')),
        ('formal-haz', 'formal-haz@example.com', '正式会员', 'USER', 'approved', 0, 0, 0, 'profile_complete', datetime('now'))`).run();

    mocks.auth.mockResolvedValue({ user: { id: 'new-1' } });
    await expect(ProductDetailPage(detailProps('haz-listed'))).rejects.toThrow('not-found');
    await expect(generateMetadata(detailProps('haz-listed'))).rejects.toThrow('not-found');

    mocks.auth.mockResolvedValue({ user: { id: 'formal-haz' } });
    await expect(ProductDetailPage(detailProps('haz-unlisted'))).rejects.toThrow('not-found');
    await expect(generateMetadata(detailProps('haz-unlisted'))).rejects.toThrow('not-found');

    const meta = await generateMetadata(detailProps('haz-listed'));
    expect(meta.robots).toEqual({
      index: false,
      follow: false,
      googleBot: { index: false, follow: false, noimageindex: true },
    });
    expect(meta.alternates).toBeUndefined();
    expect(meta.openGraph).toBeUndefined();
    expect(meta.twitter).toBeUndefined();

    const page = await ProductDetailPage(detailProps('haz-listed')) as ReactElement<{ children: Array<ReactElement | null> }>;
    const [productLd, breadcrumbLd, clientEl] = page.props.children;
    expect(productLd).toBeNull();
    expect(breadcrumbLd).toBeNull();
    expect(clientEl?.props).toMatchObject({
      product: { id: 'haz-listed', hazardous: true },
    });
  });

  it('serves loginOnly products to formal members with strict noindex, no canonical/OG, no JSON-LD, and forced inquiry', async () => {
    const db = getTestDb();
    db.prepare(`INSERT INTO User (id, email, name, role, approvalStatus, isNewUser, isFrozen, isBlacklisted, registrationStage, updatedAt)
      VALUES ('formal-1', 'formal@example.com', '正式会员', 'USER', 'approved', 0, 0, 0, 'profile_complete', datetime('now'))`).run();
    mocks.auth.mockResolvedValue({ user: { id: 'formal-1' } });

    const meta = await generateMetadata(detailProps('memberonly'));
    expect(meta.robots).toEqual({
      index: false,
      follow: false,
      googleBot: { index: false, follow: false, noimageindex: true },
    });
    expect(meta.alternates).toBeUndefined();
    expect(meta.openGraph).toBeUndefined();
    expect(meta.twitter).toBeUndefined();

    const page = await ProductDetailPage(detailProps('memberonly')) as ReactElement<{ children: Array<ReactElement | null> }>;
    const [productLd, breadcrumbLd, clientEl] = page.props.children;
    expect(productLd).toBeNull();
    expect(breadcrumbLd).toBeNull();
    expect(clientEl?.props).toMatchObject({
      product: { loginOnly: true, pricingMode: 'inquiry', displayPrice: { hasPrice: false } },
    });
  });

  it('passes inquiry mode and active packages without leaking raw price fields', async () => {
    const page = await ProductDetailPage(detailProps('inquiry')) as ReactElement<{ children: ReactElement[] }>;
    const clientProps = page.props.children.at(-1)?.props;
    expect(clientProps).toMatchObject({
      product: { pricingMode: 'inquiry', displayPrice: { hasPrice: false } },
      variants: [{ id: 'inquiry', variantId: 'active', catalogNumber: 'CAT-INQUIRY-50', pricingMode: 'inquiry' }],
      includesBasePackage: false,
    });
    const wire = JSON.stringify(clientProps);
    for (const field of ['price', 'originalPrice', 'promotionalPrice', 'costPrice']) {
      expect(wire).not.toContain(`"${field}"`);
    }
    expect(wire).not.toContain('CAT-INQUIRY-99');
  });

  it('uses the same supplier-only package on the search card and detail page without exposing private lot data', async () => {
    getTestDb().exec(`
      UPDATE Product SET inStock=0, stockQuantity=0 WHERE id='inquiry';
      INSERT INTO InventoryAccount(id,productId,variantId,supplierLeadTime,supplierSyncSource,updatedAt)
        VALUES ('sku','inquiry','active','3天','internal-feed',CURRENT_TIMESTAMP);
    `);
    const page = await ProductDetailPage(detailProps('inquiry')) as ReactElement<{ children: ReactElement<{ variants?: Product[] }>[] }>;
    const selected = page.props.children.at(-1)?.props.variants?.[0];
    const [row] = (await ProductSearchService.search({ keyword: 'CAT-INQUIRY' })).products;
    const card = row.variants?.[0];
    const expected = { inStock: true, stockMode: 'supplier_sync', stockQuantity: 0, supplierLeadTime: '3天' };
    expect(card).toMatchObject(expected);
    expect(selected).toMatchObject(expected);
    expect(getProductFulfillmentPresentation(selected!)).toMatchObject({ label: '有货', detail: '预计 3天' });
    expect(JSON.stringify([card, selected])).not.toContain('internal-feed');
  });

  it('prices the exact parent and package IDs emitted for the detail cart and checkout', async () => {
    const db = getTestDb();
    db.prepare("UPDATE Product SET pricingMode = 'fixed' WHERE id = 'inquiry'").run();
    db.prepare('UPDATE ProductVariant SET price = 175 WHERE id = ?').run('active');
    const page = await ProductDetailPage(detailProps('inquiry')) as ReactElement<{ children: ReactElement<{ variants?: Product[] }>[] }>;
    const selected = page.props.children.at(-1)?.props.variants?.[0];
    expect(selected).toMatchObject({ id: 'inquiry', variantId: 'active' });
    const line = { productId: selected?.id, variantId: selected?.variantId, catalogNumber: selected?.catalogNumber,
      brand: selected?.brand, name: '询价商品', price: 100, quantity: 2 };
    await expect(verifyAndPriceItems([line], { allowClientFallback: false, requireCatalogAvailability: true, strictQuantity: true }))
      .resolves.toMatchObject({ verifiedSubtotal: 350, verifiedItems: [{ productId: 'inquiry', variantId: 'active', unitPrice: 175 }] });
  });
});
