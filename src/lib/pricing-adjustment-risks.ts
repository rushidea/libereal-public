import { Prisma } from '@prisma/client';
import { promotionSkuKey } from '@/data/promotion-foundation';
import type { Change } from './pricing-adjustment-contract';

// SQLite can contain both Prisma timestamp formats and datetime() text.
const active = Prisma.sql`p.status = 'active'
  AND (CASE WHEN typeof(p.startsAt) IN ('integer', 'real')
      THEN julianday(p.startsAt / 1000.0, 'unixepoch')
      ELSE julianday(p.startsAt) END) <= julianday('now')
  AND (CASE WHEN typeof(p.endsAt) IN ('integer', 'real')
      THEN julianday(p.endsAt / 1000.0, 'unixepoch')
      ELSE julianday(p.endsAt) END) >= julianday('now')`;

export async function countActivePromotions(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<{ total: bigint }[]>`SELECT count(*) AS total FROM Promotion p WHERE ${active}`;
  return Number(row.total);
}

const selectors = {
  brand: 'brands', category: 'categories', subcategory: 'subcategories', spec: 'specs',
  catalogNumber: 'catalogNumbers', productId: 'productIds', variantId: 'variantIds',
} as const;
type Dimension = keyof typeof selectors;
type Scope = (change: Change) => boolean;

// Explicit scope metadata can identify additional conflicts. A missing or
// unrecognized definition never turns a linked promotion into a site-wide one.
function promotionScope(raw: string | null): Scope | null {
  if (!raw) return null;
  let definition;
  try { definition = JSON.parse(raw); } catch { return null; }
  if (!definition || typeof definition !== 'object') return null;
  const scope = definition.scope ?? definition;
  const type = typeof scope === 'string' ? scope : scope.type ?? scope.scopeType;
  if (scope.global === true || scope.siteWide === true || ['all', 'global', 'sitewide'].includes(type)) return () => true;
  const checks: Scope[] = [];
  for (const field of Object.keys(selectors) as Dimension[]) {
    const plural = selectors[field];
    const singular = field === 'catalogNumber' ? 'sku' : field.replace(/Id$/, '');
    const byType = [field, plural, singular, singular + 's'].includes(type);
    const values = scope[plural] ?? scope[field] ?? (field === 'catalogNumber' ? scope.skus : undefined)
      ?? (byType ? scope.targets ?? scope.values ?? definition.scopeTargets : undefined);
    if (values == null) continue;
    const normalize = (value: string) => field.endsWith('Id') ? value.trim() : value.trim().toLocaleLowerCase();
    const keys = new Set((Array.isArray(values) ? values : [values])
      .filter((value): value is string => typeof value === 'string' && !!value.trim()).map(normalize));
    checks.push(change => keys.has(normalize(change[field] ?? '')));
  }
  return checks.length ? change => checks.every(matches => matches(change)) : null;
}

export async function loadActivePromotions(tx: Prisma.TransactionClient): Promise<Scope> {
  const rows = await tx.$queryRaw<{
    id: string; ruleDefinition: string | null; productId: string | null; variantId: string | null;
  }[]>`SELECT p.id, p.ruleDefinition, l.productId, l.variantId
    FROM Promotion p LEFT JOIN PromotionProduct l ON p.id = l.promotionId WHERE ${active}`;
  const bindings = new Set<string>();
  const scopes: Scope[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.productId) bindings.add(promotionSkuKey({ productId: row.productId, variantId: row.variantId }));
    if (!row.ruleDefinition || seen.has(row.id)) continue;
    seen.add(row.id);
    const matches = promotionScope(row.ruleDefinition);
    if (matches) scopes.push(matches);
  }
  return change => bindings.has(promotionSkuKey(change))
    || scopes.some(matches => matches(change));
}

export function adjustmentWarnings(change: Change, hasPromotion: Scope): string[] {
  const warnings: string[] = [];
  const { price, originalPrice, minimumSalePrice } = change.afterPrices;
  if (originalPrice != null && price > originalPrice) warnings.push('PRICE_EXCEEDS_ORIGINAL');
  if (minimumSalePrice != null && price < minimumSalePrice) warnings.push('BELOW_MINIMUM_SALE_PRICE');
  if (change.changedFields.some(field => {
    const before = change.beforePrices[field];
    const after = change.afterPrices[field];
    if (before == null || after == null) return false;
    const delta = Math.abs(after - before);
    return delta > Math.abs(before) * 0.3 + Number.EPSILON * Math.max(Math.abs(before), Math.abs(after));
  })) warnings.push('LARGE_PRICE_SWING');
  if (price <= 0 || change.changedFields.some(field => (change.afterPrices[field] ?? Infinity) <= 0)) {
    warnings.push('ZERO_OR_NEGATIVE_PRICE');
  }
  if ((change.changedFields.includes('price') || change.changedFields.includes('originalPrice')) && hasPromotion(change)) {
    warnings.push('ACTIVE_PROMOTION_CONFLICT');
  }
  return warnings;
}
