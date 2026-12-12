// node --import tsx scripts/audit-legacy-promotional-price.ts [--json] [--dry-run]
// 仅 --merge-zero-price --confirm 允许写入。统计和示例均为执行前快照。
import { existsSync } from 'node:fs';
import Database from 'better-sqlite3';
import { getDatabasePath } from '../src/lib/databasePath';

const zeroWithPromotion = 'price = 0 AND promotionalPrice > 0';
const differentPrice = 'promotionalPrice > 0 AND promotionalPrice != price';
const tables = ['Product', 'ProductVariant', 'ProductPrice', 'ProductPriceBreak', 'Promotion', 'PromotionProduct'] as const;

function snapshot(db: Database.Database) {
  const existing = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all());
  const missingTables = tables.filter((table) => !existing.has(table));
  const counts = (sql: string) => db.prepare<[], { total: number } & Record<string, number>>(sql).get()!;
  function grouped(table: 'Product' | 'ProductPrice' | 'Promotion', column: 'pricingMode' | 'kind' | 'status') {
    const rows = db.prepare<[], { label: string; total: number }>(
      `SELECT ${column} AS label, COUNT(*) AS total FROM ${table} GROUP BY ${column} ORDER BY ${column}`,
    ).all();
    return Object.fromEntries(rows.map(({ label, total }) => [label, total]));
  }

  const products = existing.has('Product') ? {
    ...counts(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE price = 0) AS zeroPrice,
      COUNT(originalPrice) AS originalPriceNotNull, COUNT(costPrice) AS costPriceNotNull,
      COUNT(minimumSalePrice) AS minimumSalePriceNotNull, COUNT(*) FILTER (WHERE promotion = 1) AS promotionEnabled,
      COUNT(*) FILTER (WHERE promotionalPrice > 0) AS positivePromotionalPrice,
      COUNT(*) FILTER (WHERE ${zeroWithPromotion}) AS zeroPriceWithPromotion,
      COUNT(*) FILTER (WHERE ${differentPrice}) AS differentPromotionalPrice FROM Product`),
    pricingMode: { fixed: 0, inquiry: 0, ...grouped('Product', 'pricingMode') },
    examples: db.prepare(`SELECT id, brand, catalogNumber, name, price, promotionalPrice
      FROM Product WHERE ${differentPrice} ORDER BY id LIMIT 20`).all(),
  } : null;
  const variants = existing.has('ProductVariant') ? counts(`SELECT COUNT(*) AS total,
    COUNT(*) FILTER (WHERE promotionalPrice > 0) AS positivePromotionalPrice,
    COUNT(*) FILTER (WHERE ${zeroWithPromotion}) AS zeroPriceWithPromotion FROM ProductVariant`) : null;

  return {
    missingTables, products, variants,
    productPrices: existing.has('ProductPrice') ? {
      ...counts('SELECT COUNT(*) AS total FROM ProductPrice'), byKind: grouped('ProductPrice', 'kind'),
    } : null,
    productPriceBreaks: existing.has('ProductPriceBreak') ? counts('SELECT COUNT(*) AS total FROM ProductPriceBreak').total : null,
    promotions: existing.has('Promotion') ? {
      ...counts('SELECT COUNT(*) AS total FROM Promotion'), byStatus: grouped('Promotion', 'status'),
    } : null,
    promotionProducts: existing.has('PromotionProduct') ? counts('SELECT COUNT(*) AS total FROM PromotionProduct').total : null,
  };
}

export function auditLegacyPromotionalPrice(path: string, args: string[]) {
  const unknown = args.filter((arg) => !['--json', '--dry-run', '--merge-zero-price', '--confirm'].includes(arg));
  if (unknown.length) throw new Error(`不支持的参数 ${unknown.join(' ')}`);
  const merge = args.includes('--merge-zero-price') && args.includes('--confirm') && !args.includes('--dry-run');
  if (!existsSync(path)) {
    return { mode: 'dry-run', message: '数据库文件不存在，未创建文件，未执行迁移。', before: null, merged: null };
  }

  const db = new Database(path, { readonly: !merge, fileMustExist: true });
  try {
    return db.transaction(() => {
      const before = snapshot(db);
      const messages: string[] = [];
      if (before.missingTables.length) messages.push(`缺少表 ${before.missingTables.join('、')}，仅统计已有表。`);
      if (before.products?.total === 0) messages.push('Product 表为空。');
      if (before.variants?.total === 0) messages.push('ProductVariant 表为空。');
      let merged = null;
      if (merge && before.products && before.variants) {
        merged = {
          products: db.prepare(`UPDATE Product SET price = promotionalPrice, promotionalPrice = NULL, promotion = 0
            WHERE ${zeroWithPromotion}`).run().changes,
          variants: db.prepare(`UPDATE ProductVariant SET price = promotionalPrice, promotionalPrice = NULL
            WHERE ${zeroWithPromotion}`).run().changes,
        };
      } else if (args.includes('--merge-zero-price')) {
        messages.push('未执行迁移。需同时提供 --merge-zero-price 和 --confirm，不带 --dry-run，且两张价格来源表均存在。');
      }
      return { mode: merged ? 'merge' : 'dry-run', message: messages.join(''), before, merged };
    })();
  } finally {
    db.close();
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  try {
    const report = auditLegacyPromotionalPrice(getDatabasePath(), args);
    if (args.includes('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(report.mode === 'merge' ? '已执行迁移，以下为迁移前统计' : '只读排查，未执行迁移');
      if (report.message) console.log(report.message);
      if (report.before) {
        const { products, variants, productPrices, productPriceBreaks, promotions, promotionProducts } = report.before;
        if (products) {
          const { pricingMode, examples, ...totals } = products;
          console.log('Product', totals, 'pricingMode', pricingMode);
          if (examples.length) console.table(examples);
        }
        console.log('ProductVariant', variants);
        console.log('ProductPrice', productPrices, 'ProductPriceBreak', productPriceBreaks);
        console.log('Promotion', promotions, 'PromotionProduct', promotionProducts);
        if (report.merged) console.log('实际补齐条数', report.merged);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(args.includes('--json') ? JSON.stringify({ error: message }) : `排查失败：${message}`);
    process.exitCode = 1;
  }
}
