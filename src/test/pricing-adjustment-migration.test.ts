// @vitest-environment node
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';

it('adds pricing plans and independent history without rewriting existing prices', () => {
  const db = new Database(':memory:');
  try {
    // Local migration drill supplies the full DDL generated from f74519e.
    // Keep the affected pre-migration columns as a fixture for shallow CI checkouts.
    db.exec(process.env.PRICING_BASELINE_SQL ? readFileSync(process.env.PRICING_BASELINE_SQL, 'utf8') : `
      CREATE TABLE Product (id TEXT PRIMARY KEY, catalogNumber TEXT, name TEXT, brand TEXT,
        price REAL, costPrice REAL, deletedAt DATETIME, updatedAt DATETIME);
      CREATE TABLE ProductVariant (id TEXT PRIMARY KEY, productId TEXT, catalogNumber TEXT, spec TEXT, price REAL);
    `);
    db.exec(`
      INSERT INTO Product(id, catalogNumber, name, brand, price, costPrice, updatedAt)
        VALUES ('parent', ' 0001 ', 'Example', 'Mock', 50, 20, CURRENT_TIMESTAMP);
      INSERT INTO ProductVariant(id, productId, catalogNumber, spec, price)
        VALUES ('child', 'parent', '0002', 'Box', 60);
    `);
    db.exec(readFileSync('prisma/migrations/20261212130000_add_pricing_adjustment_batches/migration.sql', 'utf8'));
    expect(db.prepare('SELECT price, costPrice, catalogNumber FROM Product').get())
      .toEqual({ price: 50, costPrice: 20, catalogNumber: ' 0001 ' });
    expect(db.prepare('SELECT price FROM ProductVariant').get()).toEqual({ price: 60 });
    expect(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name LIKE 'PricingAdjustment%'").get()).toEqual({ n: 4 });
    db.exec(`
      INSERT INTO PricingAdjustmentPlan VALUES ('plan','import','{}','{}',1,'owner',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
      INSERT INTO PricingAdjustmentPlanItem(id,planId,rowIndex,status,payloadJson) VALUES ('i','plan',0,'changed','{}');
    `);
    expect(() => db.exec("INSERT INTO PricingAdjustmentPlanItem(id,planId,rowIndex,status,payloadJson) VALUES ('j','plan',0,'changed','{}')")).toThrow(/UNIQUE/);
    db.exec("DELETE FROM PricingAdjustmentPlan WHERE id='plan'");
    expect(db.prepare('SELECT * FROM PricingAdjustmentPlanItem').all()).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  } finally {
    db.close();
  }
});
