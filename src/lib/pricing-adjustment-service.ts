import { Prisma } from '@prisma/client';
import { adjustmentWarnings, loadActivePromotions } from './pricing-adjustment-risks';
import { prisma } from './prisma';
import type { PricingActor } from './admin-pricing-step-up';
import { assessImportedProductName } from './pricing-adjustment-import';
import {
  rulePredicate, computeAdjustedPrice, FILE_PRICE_FIELDS, normalizeCatalogNumber as key, shouldSkipInquiryAdjustment,
  type CatalogMatchResult, type CatalogPriceItem, type FilePriceField, type PriceAdjustmentRequest,
} from './pricing-adjustment-rules';
import { AdjustmentError, costDenied, type Change, type Input, type Prices } from './pricing-adjustment-contract';
import { savePlan, type OtherRow } from './pricing-adjustment-plans';

export {
  PriceAdjustmentApprovalChangedError,
  PriceAdjustmentPlanMissingError,
  catalogRecordPriceSelect,
  previewCatalogRecordPrice,
  readPriceAdjustmentDetails,
  type PriceAdjustmentPreview,
} from './pricing-adjustment-brand-discount';

const recordSelect = {
  id: true, catalogNumber: true, spec: true, price: true, originalPrice: true, costPrice: true, minimumSalePrice: true,
};
const productSelect = {
  ...recordSelect, name: true, brand: true, category: true, subcategory: true, pricingMode: true,
  variants: { select: recordSelect, orderBy: { id: 'asc' } },
} satisfies Prisma.ProductSelect;

type Product = Prisma.ProductGetPayload<{ select: typeof productSelect }>;
type Target = { product: Product; record: Product | Product['variants'][number]; variantId: string | null };
type Patch = Partial<Record<FilePriceField, number>>;
type Index = Map<string, Set<Product>>;

async function catalogProducts(catalogs: string[]) {
  const keys = [...new Set(catalogs.map(key))];
  const ids = new Set<string>();
  for (let start = 0; start < keys.length; start += 400) {
    const values = Prisma.join(keys.slice(start, start + 400));
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM Product WHERE deletedAt IS NULL AND LOWER(TRIM(catalogNumber)) IN (${values})
      UNION SELECT productId AS id FROM ProductVariant WHERE LOWER(TRIM(catalogNumber)) IN (${values})`;
    for (const row of rows) ids.add(row.id);
  }
  const all = [...ids].sort();
  const products: Product[] = [];
  for (let start = 0; start < all.length; start += 400) {
    products.push(...await prisma.product.findMany({
      where: { id: { in: all.slice(start, start + 400) }, deletedAt: null }, select: productSelect, orderBy: { id: 'asc' },
    }));
  }
  return products;
}

function indexProducts(products: Product[]): Index {
  const index: Index = new Map();
  for (const product of products) {
    for (const row of [product, ...product.variants]) {
      const token = key(row.catalogNumber);
      if (!index.has(token)) index.set(token, new Set());
      index.get(token)!.add(product);
    }
  }
  return index;
}

function nameConflict(item: CatalogPriceItem, product: Product) {
  return !item.manuallyResolved && assessImportedProductName(item.name ?? '', product.name, { brand: product.brand }).identity === 'conflict';
}

// A variant catalog may identify only that variant. A parent catalog may be
// qualified by a primary spec, a nested spec, or a nested catalog number.
function resolve(index: Index, brand: string, item: CatalogPriceItem): { match: CatalogMatchResult; target?: Target } {
  const token = key(item.catalogNumber);
  const qualifier = key(item.spec ?? '');
  const candidates: Target[] = [];
  for (const product of index.get(token) ?? []) {
    if ([brand, item.brand].some(filter => filter && key(filter) !== key(product.brand))) continue;
    const parent = key(product.catalogNumber) === token;
    if (parent && (!qualifier || qualifier === key(product.spec ?? '') || qualifier === token)) {
      candidates.push({ product, record: product, variantId: null });
      if (!qualifier) continue;
    }
    for (const record of product.variants) {
      if (!parent && key(record.catalogNumber) !== token) continue;
      if (qualifier && ![key(record.catalogNumber), key(record.spec)].includes(qualifier)) continue;
      candidates.push({ product, record, variantId: record.id });
    }
  }
  const base = { catalogNumber: item.catalogNumber, spec: item.spec ?? '', ...(item.manuallyResolved ? { manuallyResolved: true } : {}) };
  if (!candidates.length) return { match: { ...base, matched: false, name: null, productName: null } };
  if (candidates.length > 1) {
    const candidateBrands = [...new Set(candidates.map(row => row.product.brand))];
    const name = candidateBrands.join('、');
    return { match: { ...base, matched: false, name, productName: name, ambiguous: true, candidateBrands } };
  }
  const target = candidates[0];
  const productName = target.product.name;
  if (nameConflict(item, target.product)) {
    return { match: { ...base, matched: false, name: productName, productName, nameConflict: true } };
  }
  const name = target.variantId ? productName + ' / ' + target.record.spec : productName;
  return { target, match: { ...base, matched: true, name, productName } };
}

export async function matchCatalogItems(brand: string, items: CatalogPriceItem[]) {
  const index = indexProducts(await catalogProducts(items.map(item => item.catalogNumber)));
  return items.map(item => resolve(index, brand, item).match);
}

function unmatched(item: CatalogPriceItem, productName?: string | null): OtherRow {
  return {
    status: productName ? 'review' : 'unmatched', catalogNumber: item.catalogNumber, spec: item.spec ?? '',
    brand: item.brand, importedName: item.name ?? '', productName: productName ?? '', fields: item,
  };
}

function snapshot({ price, originalPrice, costPrice, minimumSalePrice }: Prices): Prices {
  return { price, originalPrice, costPrice, minimumSalePrice };
}

function planFile(products: Product[], request: PriceAdjustmentRequest, other: OtherRow[]) {
  const index = indexProducts(products);
  const inScope = rulePredicate({ ...request, catalogNumbers: [] });
  const merged = new Map<string, { target: Target; patch: Patch; manuallyResolved: boolean }>();
  for (const item of request.catalogItems ?? []) {
    const { match, target } = resolve(index, request.brand, item);
    if (!target) {
      other.push(unmatched(item, match.productName));
      continue;
    }
    if (!inScope({ ...target.product, ...target.record })) {
      other.push(unmatched(item, target.product.name));
      continue;
    }
    const id = JSON.stringify([target.product.id, target.variantId]);
    const row = merged.get(id) ?? { target, patch: {} as Patch, manuallyResolved: false };
    row.manuallyResolved ||= !!item.manuallyResolved;
    for (const field of FILE_PRICE_FIELDS) {
      const value = item[field];
      if (value == null) continue;
      if (row.patch[field] !== undefined && row.patch[field] !== value) {
        throw new AdjustmentError('同一货号的同一价格字段存在冲突', 400, 'CONFLICTING_PRICE', {
          sku: target.record.catalogNumber, field,
        });
      }
      row.patch[field] = value;
    }
    merged.set(id, row);
  }
  return merged.values();
}

export function checkCostAccess(actor: PricingActor, request: PriceAdjustmentRequest) {
  if (!actor.canEditCostPrice && (request.priceField === 'costPrice' || request.catalogItems?.some(row => row.costPrice != null))) costDenied();
}

async function* productPages(catalogs: string[]) {
  if (catalogs.length) {
    yield await catalogProducts(catalogs);
    return;
  }
  let lastId: string | undefined;
  while (true) {
    const rows: Product[] = await prisma.product.findMany({
      where: { deletedAt: null, ...(lastId ? { id: { gt: lastId } } : {}) },
      select: productSelect, orderBy: { id: 'asc' }, take: 400,
    });
    yield rows;
    if (rows.length < 400) return;
    lastId = rows[rows.length - 1].id;
  }
}

export async function previewPriceAdjustment(actor: PricingActor, request: PriceAdjustmentRequest, metadata: Input = {}, page: Input = {}) {
  checkCostAccess(actor, request);
  const changes: Change[] = [];
  const other: OtherRow[] = [];
  const matched = new Set<string>();
  const promotions = await loadActivePromotions(prisma);
  function add({ product, record, variantId }: Target, patch: Patch, manuallyResolved: boolean) {
    matched.add(product.id);
    const beforePrices = snapshot(record);
    const afterPrices = { ...beforePrices, ...patch };
    const changedFields = FILE_PRICE_FIELDS.filter(field => beforePrices[field] !== afterPrices[field]);
    const base = { catalogNumber: record.catalogNumber, spec: record.spec ?? '', brand: product.brand, productName: product.name };
    if (!changedFields.length) {
      other.push({ ...base, status: Object.keys(patch).length ? 'unchanged' : 'missing' });
      return;
    }
    const change: Change = {
      ...base, productId: product.id, variantId, spec: record.spec, pricingMode: product.pricingMode,
      category: product.category, subcategory: product.subcategory,
      manuallyResolved, changedFields, beforePrices, afterPrices, warnings: [],
    };
    change.warnings = adjustmentWarnings(change, promotions);
    changes.push(change);
  }

  if (request.mode === 'file') {
    const products = await catalogProducts(request.catalogNumbers ?? []);
    for (const { target, patch, manuallyResolved } of planFile(products, request, other)) add(target, patch, manuallyResolved);
  } else {
    const catalogs = request.catalogNumbers ?? [];
    const missing = new Map(catalogs.map(token => [key(token), token]));
    const imported = new Map(request.catalogItems?.map(item => [key(item.catalogNumber), item]));
    const listed = new Set(missing.keys());
    const matches = rulePredicate({ ...request, catalogNumbers: [] });
    for await (const products of productPages(catalogs)) {
      for (const product of products) {
        const parentKey = key(product.catalogNumber);
        const parentListed = !listed.size || listed.has(parentKey);
        for (const record of [product, ...product.variants]) {
          const variantId = record === product ? null : record.id;
          if (!matches({ ...product, ...record })) continue;
          const token = key(record.catalogNumber);
          missing.delete(token);
          // A listed parent controls its entire family. A standalone variant
          // SKU remains directly addressable even when cascading is disabled.
          if (parentListed) {
            if (variantId && !request.includeVariants) continue;
            // A spec filter can match a child but not the listed parent itself.
            missing.delete(parentKey);
          } else if (!variantId || !listed.has(token)) continue;
          const item = imported.get(token) ?? (parentListed ? imported.get(parentKey) : undefined);
          if (item && nameConflict(item, product)) {
            other.push(unmatched(item, product.name));
            continue;
          }
          if (shouldSkipInquiryAdjustment(product.pricingMode, request.mode)) {
            matched.add(product.id);
            other.push({ status: 'inquiry', catalogNumber: record.catalogNumber, spec: record.spec ?? '' });
            continue;
          }
          const value = computeAdjustedPrice(record[request.priceField], request);
          if (value !== null && (!Number.isFinite(value) || value < 0 || value > 1_000_000_000)) throw new AdjustmentError('计算后的价格超出范围');
          add({ record, product, variantId }, value === null ? {} : { [request.priceField]: value }, !!item?.manuallyResolved);
        }
      }
    }
    for (const catalogNumber of missing.values()) other.push(unmatched({ catalogNumber }));
  }
  return savePlan(actor, request, changes, other, matched.size, metadata, page);
}
