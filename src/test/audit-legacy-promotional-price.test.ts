// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLegacyPromotionalPrice } from '../../scripts/audit-legacy-promotional-price';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const path = process.env.DATABASE_PATH!;
const merge = ['--merge-zero-price', '--confirm'];

function seedPrices() {
  getTestDb().exec(`
    INSERT INTO Product (id, catalogNumber, brand, name, price, pricingMode, originalPrice, costPrice,
      minimumSalePrice, promotionalPrice, promotion, updatedAt) VALUES
      ('a', 'A', 'Test', 'Sample A', 0, 'fixed', 10, 0, 1, 8, 1, CURRENT_TIMESTAMP),
      ('b', 'B', 'Test', 'Sample B', 10, 'fixed', 0, NULL, NULL, 8, 1, CURRENT_TIMESTAMP),
      ('c', 'C', 'Test', 'Sample C', 9, 'fixed', NULL, NULL, NULL, 9, 0, CURRENT_TIMESTAMP),
      ('d', 'D', 'Test', 'Sample D', 0, 'inquiry', NULL, NULL, NULL, 0, 0, CURRENT_TIMESTAMP);
    INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, promotionalPrice) VALUES
      ('v1', 'a', 'A1', 'small', 0, 5), ('v2', 'a', 'A2', 'large', 18, 16);
    INSERT INTO ProductPrice (id, productId, kind, amount) VALUES
      ('p1', 'a', 'list', 10), ('p2', 'b', 'list', 10), ('p3', 'c', 'sale', 9);
    INSERT INTO ProductPriceBreak (id, productId, kind, label, updatedAt) VALUES ('pb', 'a', 'box', 'Box', CURRENT_TIMESTAMP);
    INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, updatedAt) VALUES
      ('m1', 'Test 1', 'fixed_price', 5, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
      ('m2', 'Test 2', 'fixed_price', 6, 'draft', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
    INSERT INTO PromotionProduct (id, promotionId, productId) VALUES ('link', 'm1', 'a');
  `);
}

describe('legacy promotional price audit', () => {
  beforeAll(() => getTestDb());
  beforeEach(() => clearAllTables(getTestDb()));
  afterAll(() => closeTestDb());

  it('does not create a missing database even when migration is requested', () => {
    const missing = path + '.missing';
    expect(auditLegacyPromotionalPrice(missing, merge)).toMatchObject({ mode: 'dry-run', message: expect.stringContaining('不存在') });
    expect(existsSync(missing)).toBe(false);
  });

  it('reports empty tables with zero counts and a message', () => {
    const report = auditLegacyPromotionalPrice(path, []);
    expect(report.message).toContain('Product 表为空');
    expect(report.before).toMatchObject({
      products: { total: 0, pricingMode: { fixed: 0, inquiry: 0 }, examples: [] },
      variants: { total: 0 }, productPrices: { total: 0, byKind: {} }, promotions: { total: 0, byStatus: {} },
    });
  });

  it('outputs all counts and only the requested example fields as JSON from the CLI', () => {
    seedPrices();
    const json = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/audit-legacy-promotional-price.ts', '--json'], {
      encoding: 'utf8', env: { ...process.env, DATABASE_PATH: path },
    });
    expect(JSON.parse(json)).toMatchObject({
      mode: 'dry-run', merged: null,
      before: {
        products: {
          total: 4, pricingMode: { fixed: 3, inquiry: 1 }, zeroPrice: 2, originalPriceNotNull: 2,
          costPriceNotNull: 1, minimumSalePriceNotNull: 1, promotionEnabled: 2, positivePromotionalPrice: 3,
          zeroPriceWithPromotion: 1, differentPromotionalPrice: 2,
          examples: [
            { id: 'a', brand: 'Test', catalogNumber: 'A', name: 'Sample A', price: 0, promotionalPrice: 8 },
            { id: 'b', brand: 'Test', catalogNumber: 'B', name: 'Sample B', price: 10, promotionalPrice: 8 },
          ],
        },
        variants: { total: 2, positivePromotionalPrice: 2, zeroPriceWithPromotion: 1 },
        productPrices: { total: 3, byKind: { list: 2, sale: 1 } }, productPriceBreaks: 1,
        promotions: { total: 2, byStatus: { active: 1, draft: 1 } }, promotionProducts: 1,
      },
    });
    expect(json).not.toContain('"costPrice":');
  });

  it('limits differing-price examples to the first 20 IDs', () => {
    const insert = getTestDb().prepare(`INSERT INTO Product (id, catalogNumber, brand, name, price, promotionalPrice, updatedAt)
      VALUES (?, ?, 'Test', 'Sample', 10, 8, CURRENT_TIMESTAMP)`);
    for (let id = 22; id > 0; id--) insert.run(String(id), String(id));
    const products = auditLegacyPromotionalPrice(path, []).before?.products;
    expect(products).toMatchObject({ differentPromotionalPrice: 22 });
    expect(products?.examples).toHaveLength(20);
    expect(products?.examples[0]).toMatchObject({ id: '1' });
  });

  it('requires both flags and lets dry-run veto a write', () => {
    seedPrices();
    for (const args of [[], ['--dry-run'], ['--confirm'], ['--merge-zero-price'], [...merge, '--dry-run']]) {
      expect(auditLegacyPromotionalPrice(path, args)).toMatchObject({ mode: 'dry-run', merged: null });
    }
    expect(auditLegacyPromotionalPrice(path, []).before).toMatchObject({
      products: { zeroPriceWithPromotion: 1 }, variants: { zeroPriceWithPromotion: 1 },
    });
  });

  it('merges only positive promotions on zero-price rows and is idempotent', () => {
    seedPrices();
    expect(auditLegacyPromotionalPrice(path, merge)).toMatchObject({ mode: 'merge', merged: { products: 1, variants: 1 } });
    expect(getTestDb().prepare('SELECT price, promotionalPrice, promotion FROM Product ORDER BY id').raw().all())
      .toEqual([[8, null, 0], [10, 8, 1], [9, 9, 0], [0, 0, 0]]);
    expect(getTestDb().prepare('SELECT price, promotionalPrice FROM ProductVariant ORDER BY id').raw().all())
      .toEqual([[5, null], [18, 16]]);
    expect(auditLegacyPromotionalPrice(path, merge).merged).toEqual({ products: 0, variants: 0 });
  });

  it('rolls back the product update if the variant update fails', () => {
    seedPrices();
    const db = getTestDb();
    db.exec("CREATE TRIGGER fail_variant BEFORE UPDATE ON ProductVariant BEGIN SELECT RAISE(ABORT, 'test rollback'); END");
    try {
      expect(() => auditLegacyPromotionalPrice(path, merge)).toThrow('test rollback');
      expect(db.prepare("SELECT price, promotionalPrice, promotion FROM Product WHERE id = 'a'").raw().get()).toEqual([0, 8, 1]);
    } finally {
      db.exec('DROP TRIGGER fail_variant');
    }
  });
});
