import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AMBIGUOUS_PRODUCT_CATALOG_NUMBER, CustomerUnavailableProductError, getVerifiedInventoryError, verifyAndPriceItems } from '@/lib/pricing';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

function seedProduct() {
  getTestDb().prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, price, minimumSalePrice, applications, reactivity, createdAt, updatedAt)
    VALUES ('product_1', 'CAT-1', '测试产品', 'CST', 1000, 700, '[]', '[]', datetime('now'), datetime('now'))
  `).run();
}

describe('pricing service', () => {
  it.each([0, -1, 1.5, NaN, Infinity])('rejects invalid quantity %s', async (quantity) => {
    await expect(verifyAndPriceItems([{ productId: 'product_1', name: '测试', price: 1, quantity }], { strictQuantity: true })).rejects.toThrow('INVALID_QUANTITY');
  });

  it('uses canonical identity and base price for marked promotion lines', async () => {
    getTestDb().prepare("UPDATE Product SET promotionalPrice = 800, spec = '1mL' WHERE id = 'product_1'").run();
    const result = await verifyAndPriceItems([{
      productId: 'product_1', brand: 'CST', catalogNumber: 'CAT-1', name: '伪造名称', price: 0,
      promoMark: { ruleId: 'synthetic-addon-rule', price: 50 },
    }], { userId: 'user_1' });
    expect(result.verifiedItems[0]).toMatchObject({
      brand: 'CST', catalogNumber: 'CAT-1', unitPrice: 1000, source: 'db',
    });
  });
  beforeAll(() => getTestDb());
  afterAll(() => closeTestDb());
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedUser(db, { id: 'user_1', email: 'buyer@test.com', tier: 'standard' });
    seedProduct();
  });

  it('rejects stale storefront checkout lines for unlisted products and inactive packages', async () => {
    const db = getTestDb();
    const item = { productId: 'product_1', name: '合成商品', price: 1000, quantity: 1 };
    db.prepare('UPDATE Product SET isListed = 0 WHERE id = ?').run('product_1');
    await expect(verifyAndPriceItems([item], { requireCatalogAvailability: true })).rejects.toBeInstanceOf(CustomerUnavailableProductError);
    expect((await verifyAndPriceItems([item])).verifiedItems[0]).toMatchObject({ delisted: true, unitPrice: 1000 });
    db.prepare('UPDATE Product SET isListed = 1 WHERE id = ?').run('product_1');
    db.prepare(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, isActive) VALUES ('inactive', 'product_1', 'PACK-1', '箱', 1300, 0)`).run();
    await expect(verifyAndPriceItems([{ ...item, variantId: 'inactive' }], { requireCatalogAvailability: true })).rejects.toBeInstanceOf(CustomerUnavailableProductError);
    db.prepare('UPDATE ProductVariant SET isActive = 1 WHERE id = ?').run('inactive');
    expect((await verifyAndPriceItems([{ ...item, variantId: 'inactive' }], { requireCatalogAvailability: true })).verifiedItems[0]).toMatchObject({ variantId: 'inactive' });
  });

  it('uses an active promotion and stores calculation evidence', async () => {
    const db = getTestDb();
    db.prepare(`INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, priority, exclusive, updatedAt) VALUES ('promo_1', '限时活动', 'fixed_price', 800, 'active', datetime('now', '-1 day'), datetime('now', '+1 day'), 1, 1, datetime('now'))`).run();
    db.prepare(`INSERT INTO PromotionProduct (id, promotionId, productId) VALUES ('link_1', 'promo_1', 'product_1')`).run();

    const result = await verifyAndPriceItems([{ catalogNumber: 'CAT-1', name: '测试产品', price: 999 }], { userId: 'user_1' });
    expect(result.verifiedItems[0].unitPrice).toBe(800);
    const snapshot = JSON.parse(result.verifiedItems[0].pricingSnapshot);
    expect(snapshot.appliedSource).toBe('promotion:promo_1');
    expect(snapshot.steps.some((step: { stage: string; applied: boolean }) => step.stage === 'promotion' && step.applied)).toBe(true);
  });

  it('ignores an expired promotion', async () => {
    const db = getTestDb();
    db.prepare("UPDATE User SET discountRate = 0.995 WHERE id = 'user_1'").run();
    db.prepare(`INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, updatedAt) VALUES ('promo_1', '过期活动', 'fixed_price', 500, 'active', datetime('now', '-2 day'), datetime('now', '-1 day'), datetime('now'))`).run();
    db.prepare(`INSERT INTO PromotionProduct (id, promotionId, productId) VALUES ('link_1', 'promo_1', 'product_1')`).run();
    const result = await verifyAndPriceItems([{ catalogNumber: 'CAT-1', name: '测试产品', price: 999 }], { userId: 'user_1' });
    expect(result.verifiedItems[0].unitPrice).toBe(995);
  });

  it('enforces minimum sale price after an authorized manual adjustment', async () => {
    const result = await verifyAndPriceItems([{ catalogNumber: 'CAT-1', name: '测试产品', price: 999 }], {
      userId: 'user_1', allowManualAdjustment: true,
      manualAdjustments: { 'CAT-1': { type: 'fixed_price', value: 600, reason: '人工报价' } },
    });
    expect(result.verifiedItems[0].unitPrice).toBe(700);
    expect(JSON.parse(result.verifiedItems[0].pricingSnapshot).minimumPriceApplied).toBe(true);
  });

  it('finds products by internal id', async () => {
    getTestDb().prepare("UPDATE User SET discountRate = 0.995 WHERE id = 'user_1'").run();
    const result = await verifyAndPriceItems([{ productId: 'product_1', name: '测试产品', price: 999 }], { userId: 'user_1' });
    expect(result.verifiedItems[0]).toMatchObject({ productId: 'product_1', catalogNumber: 'CAT-1', unitPrice: 995 });
  });

  it('uses brand and catalog number together when catalog numbers are shared', async () => {
    getTestDb().prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, applications, reactivity, createdAt, updatedAt)
      VALUES ('product_2', 'CAT-1', '同货号产品', 'MultiSciences', 1200, '[]', '[]', datetime('now', '+1 second'), datetime('now'))
    `).run();

    const result = await verifyAndPriceItems([{
      catalogNumber: 'CAT-1', brand: 'MultiSciences', name: '同货号产品', price: 1,
    }]);

    expect(result.verifiedItems[0]).toMatchObject({ productId: 'product_2', catalogNumber: 'CAT-1', unitPrice: 1200 });
  });

  it('prioritizes an internal product id when a submitted catalog number is shared', async () => {
    getTestDb().prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, applications, reactivity, createdAt, updatedAt)
      VALUES ('product_2', 'CAT-1', '同货号产品', 'MultiSciences', 1200, '[]', '[]', datetime('now', '+1 second'), datetime('now'))
    `).run();

    const result = await verifyAndPriceItems([{
      productId: 'product_2', catalogNumber: 'CAT-1', name: '同货号产品', price: 1,
    }]);

    expect(result.verifiedItems[0]).toMatchObject({ productId: 'product_2', catalogNumber: 'CAT-1', unitPrice: 1200 });
  });

  it('rejects shared catalog numbers without a brand or internal product id', async () => {
    getTestDb().prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, applications, reactivity, createdAt, updatedAt)
      VALUES ('product_2', 'CAT-1', '同货号产品', 'MultiSciences', 1200, '[]', '[]', datetime('now', '+1 second'), datetime('now'))
    `).run();

    await expect(verifyAndPriceItems([{
      catalogNumber: 'CAT-1', name: '同货号产品', price: 1,
    }])).rejects.toThrow(AMBIGUOUS_PRODUCT_CATALOG_NUMBER);
  });

  it('uses a same-catalog package variant only when variantId is supplied', async () => {
    getTestDb().prepare("UPDATE User SET discountRate = 0.995 WHERE id = 'user_1'").run();
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice)
      VALUES ('variant_case', 'product_1', 'CAT-1', '整箱（6瓶）', 954, 3342)
    `).run();

    const base = await verifyAndPriceItems([{ catalogNumber: 'CAT-1', name: '测试产品', price: 999 }], { userId: 'user_1' });
    const packaged = await verifyAndPriceItems([{
      catalogNumber: 'CAT-1', variantId: 'variant_case', name: '测试产品', price: 954,
    }], { userId: 'user_1' });

    expect(base.verifiedItems[0].unitPrice).toBe(995);
    expect(packaged.verifiedItems[0].unitPrice).toBe(949.23);
  });

  it('keeps the base promotional price out of package pricing while honoring variant prices and campaigns', async () => {
    const db = getTestDb();
    db.exec(`
      UPDATE Product SET promotionalPrice = 800 WHERE id = 'product_1';
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price)
      VALUES ('case', 'product_1', 'CASE-1', '整箱', 5000);
    `);
    const base = { productId: 'product_1', name: '测试产品', price: 800 };
    const packaged = { ...base, variantId: 'case', catalogNumber: 'CASE-1' };
    const result = await verifyAndPriceItems([base, packaged]);
    expect(result.verifiedItems.map((item) => item.unitPrice)).toEqual([800, 5000]);

    db.exec("UPDATE ProductVariant SET promotionalPrice = 4500 WHERE id = 'case'");
    expect((await verifyAndPriceItems([packaged])).verifiedSubtotal).toBe(4500);
    db.exec(`
      INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, updatedAt)
      VALUES ('promo', '活动', 'fixed_price', 4000, 'active', datetime('now', '-1 day'), datetime('now', '+1 day'), datetime('now'));
      INSERT INTO PromotionProduct (id, promotionId, productId, variantId) VALUES ('link', 'promo', 'product_1', 'case');
    `);
    expect((await verifyAndPriceItems([packaged])).verifiedSubtotal).toBe(4000);
  });

  it('rejects inquiry-only products even when the client submits a positive price', async () => {
    getTestDb().prepare("UPDATE Product SET price = -1, pricingMode = 'inquiry' WHERE id = 'product_1'").run();

    await expect(verifyAndPriceItems([
      { catalogNumber: 'CAT-1', name: '测试产品', price: 1 },
    ], { userId: 'user_1' })).rejects.toThrow('PRODUCT_REQUIRES_INQUIRY');
  });

  it('uses variant inventory accounts for checkout stock validation', async () => {
    const db = getTestDb();
    db.prepare('UPDATE Product SET stockQuantity = -1, inStock = 1 WHERE id = ?').run('product_1');
    db.prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice)
      VALUES ('variant_stock', 'product_1', 'CAT-1-V', '100 µL', 100, 100)
    `).run();
    db.prepare(`
      INSERT INTO InventoryAccount (stockMode, id, productId, variantId, actualQuantity, availableQuantity, reservedQuantity, shippedQuantity, inboundQuantity, createdAt, updatedAt) VALUES ('own_only', 'acc_variant', 'product_1', 'variant_stock', 1, 1, 0, 0, 0, datetime('now'), datetime('now'))
    `).run();

    const result = await verifyAndPriceItems([{
      productId: 'product_1', catalogNumber: 'CAT-1-V', variantId: 'variant_stock', name: '测试产品', price: 100, quantity: 2,
    }], { userId: 'user_1', allowClientFallback: false, strictQuantity: true });

    expect(result.verifiedItems[0].stockQuantity).toBe(1);
    expect(result.verifiedItems[0].variantId).toBe('variant_stock');
    expect(getVerifiedInventoryError(result.verifiedItems[0])).toBe('INSUFFICIENT_STOCK');
  });

  it('keeps product stock validation when the line has no variant', async () => {
    getTestDb().prepare('UPDATE Product SET stockQuantity = 1, inStock = 1 WHERE id = ?').run('product_1');
    const result = await verifyAndPriceItems([{
      productId: 'product_1', catalogNumber: 'CAT-1', name: '测试产品', price: 100, quantity: 2,
    }], { userId: 'user_1', allowClientFallback: false, strictQuantity: true });
    expect(result.verifiedItems[0].variantId).toBeNull();
    expect(result.verifiedItems[0].stockQuantity).toBe(1);
    expect(getVerifiedInventoryError(result.verifiedItems[0])).toBe('INSUFFICIENT_STOCK');
  });
});
