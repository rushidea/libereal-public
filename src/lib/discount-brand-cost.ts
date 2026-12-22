import type { PrismaClient } from '@prisma/client';
import {
  brandMatchKey,
  formatBrandDiscountKey,
  normalizeBrandToken,
} from '@/lib/discount-brand-catalog';

export type BrandCostDiscountSummary = {
  /** 最低成本折扣（含税进货价 / 基准价） */
  minCostRate: number;
  /** 最高成本折扣（最严下限，防止任意 SKU 低于进价） */
  maxCostRate: number;
  /** 参与核算的有效 SKU / 变体数量 */
  pricedSkuCount: number;
  /** 核算基准：优先 originalPrice（目录价），缺失时回退 price */
  basis: 'originalPrice' | 'price' | 'mixed';
};

export type BelowCostDiscountViolation = {
  brand: string;
  rate: number;
  floorRate: number;
  source: 'brand' | 'unified';
  basis: BrandCostDiscountSummary['basis'];
  pricedSkuCount: number;
};

type CostAccumulator = {
  key: string;
  minCostRate: number;
  maxCostRate: number;
  pricedSkuCount: number;
  usedOriginal: boolean;
  usedPrice: boolean;
};

const SUB_BRAND_SEPARATOR = ' > ';
const RATE_EPSILON = 1e-9;

function roundRate(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function effectiveCostPrice(
  costPrice: number | null | undefined,
  costTaxBasis: string | null | undefined,
  costVatRate: number | null | undefined,
): number | null {
  if (typeof costPrice !== 'number' || !Number.isFinite(costPrice) || costPrice <= 0) {
    return null;
  }
  if (costTaxBasis === 'excluded') {
    if (typeof costVatRate !== 'number' || !Number.isFinite(costVatRate) || costVatRate < 0 || costVatRate > 1) {
      return null;
    }
    return costPrice * (1 + costVatRate);
  }
  return costPrice;
}

function resolveBasePrice(
  originalPrice: number | null | undefined,
  price: number | null | undefined,
): { value: number; basis: 'originalPrice' | 'price' } | null {
  if (typeof originalPrice === 'number' && Number.isFinite(originalPrice) && originalPrice > 0) {
    return { value: originalPrice, basis: 'originalPrice' };
  }
  if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
    return { value: price, basis: 'price' };
  }
  return null;
}

function pushSample(
  accumulators: Map<string, CostAccumulator>,
  rawKey: string,
  ratio: number,
  basis: 'originalPrice' | 'price',
): void {
  const key = normalizeBrandToken(rawKey);
  if (!key || !Number.isFinite(ratio) || ratio <= 0) return;
  const matchKey = brandMatchKey(key);
  const rounded = roundRate(ratio);
  const current = accumulators.get(matchKey);
  if (!current) {
    accumulators.set(matchKey, {
      key,
      minCostRate: rounded,
      maxCostRate: rounded,
      pricedSkuCount: 1,
      usedOriginal: basis === 'originalPrice',
      usedPrice: basis === 'price',
    });
    return;
  }
  current.minCostRate = Math.min(current.minCostRate, rounded);
  current.maxCostRate = Math.max(current.maxCostRate, rounded);
  current.pricedSkuCount += 1;
  if (basis === 'originalPrice') current.usedOriginal = true;
  if (basis === 'price') current.usedPrice = true;
}

/**
 * 找出包含子品牌的父品牌映射：父品牌标准键 -> 子品牌复合键列表。
 * 同品牌下存在子品牌时，必须按子品牌区分设置折扣，禁止设置统一父品牌折扣。
 */
export function findParentBrandsWithSubBrands(catalogBrands: string[]): Map<string, string[]> {
  const canonicalTopLevel = new Map<string, string>();
  for (const key of catalogBrands) {
    if (!key.includes(SUB_BRAND_SEPARATOR)) {
      const normalized = normalizeBrandToken(key);
      if (normalized) canonicalTopLevel.set(brandMatchKey(normalized), normalized);
    }
  }

  const parents = new Map<string, string[]>();
  for (const rawKey of catalogBrands) {
    const key = normalizeBrandToken(rawKey);
    const sepIdx = key.indexOf(SUB_BRAND_SEPARATOR);
    if (sepIdx <= 0) continue;
    const rawParent = normalizeBrandToken(key.slice(0, sepIdx));
    const rawSub = normalizeBrandToken(key.slice(sepIdx + SUB_BRAND_SEPARATOR.length));
    if (!rawParent || !rawSub || brandMatchKey(rawParent) === brandMatchKey(rawSub)) continue;

    const parentKey = canonicalTopLevel.get(brandMatchKey(rawParent)) ?? rawParent;
    const existing = parents.get(parentKey) ?? [];
    if (!existing.includes(key)) existing.push(key);
    parents.set(parentKey, existing);
  }

  for (const [parent, children] of parents.entries()) {
    children.sort((a, b) => a.localeCompare(b, 'en'));
    parents.set(parent, children);
  }
  return parents;
}

export function findParentBrandConflicts(
  brandDiscounts: Record<string, number>,
  catalogBrands: string[],
): { parent: string; subBrands: string[] }[] {
  const parents = findParentBrandsWithSubBrands(catalogBrands);
  if (parents.size === 0) return [];

  const parentByMatchKey = new Map<string, { parent: string; subBrands: string[] }>();
  for (const [parent, subBrands] of parents.entries()) {
    parentByMatchKey.set(brandMatchKey(parent), { parent, subBrands });
  }

  const conflicts: { parent: string; subBrands: string[] }[] = [];
  const seen = new Set<string>();
  for (const key of Object.keys(brandDiscounts)) {
    if (key.includes(SUB_BRAND_SEPARATOR)) continue;
    const matchKey = brandMatchKey(key);
    const hit = parentByMatchKey.get(matchKey);
    if (hit && !seen.has(matchKey)) {
      seen.add(matchKey);
      conflicts.push(hit);
    }
  }
  return conflicts;
}

export function formatParentBrandConflictError(
  conflicts: { parent: string; subBrands: string[] }[],
): string {
  const parts = conflicts.slice(0, 5).map(({ parent, subBrands }) => {
    const shownSubs = subBrands
      .slice(0, 3)
      .map((s) => s.slice(s.indexOf(SUB_BRAND_SEPARATOR) + SUB_BRAND_SEPARATOR.length))
      .join('、');
    const suffix = subBrands.length > 3 ? `等 ${subBrands.length} 个子品牌` : '';
    return `「${parent}」（含 ${shownSubs}${suffix}）`;
  });
  return `以下品牌包含子品牌，请按子品牌分别设置折扣，不能设置统一折扣：${parts.join('、')}`;
}

/**
 * 按精确品牌/子品牌键聚合成本折扣区间。
 * 含非自指 subBrand 的商品仅归入 `Brand > SubBrand`，不混算进父品牌键。
 */
export async function loadBrandCostDiscounts(
  db: Pick<PrismaClient, 'product'>,
): Promise<Record<string, BrandCostDiscountSummary>> {
  const products = await db.product.findMany({
    where: {
      deletedAt: null,
      OR: [
        { costPrice: { gt: 0 } },
        { variants: { some: { isActive: true, costPrice: { gt: 0 } } } },
      ],
    },
    select: {
      brand: true,
      subBrand: true,
      originalPrice: true,
      price: true,
      costPrice: true,
      costTaxBasis: true,
      costVatRate: true,
      variants: {
        where: { isActive: true, costPrice: { gt: 0 } },
        select: {
          originalPrice: true,
          price: true,
          costPrice: true,
          costTaxBasis: true,
          costVatRate: true,
        },
      },
    },
  });

  const accumulators = new Map<string, CostAccumulator>();
  for (const product of products) {
    const targetKey = formatBrandDiscountKey(product.brand, product.subBrand);
    if (!targetKey) continue;

    if (product.variants.length > 0) {
      for (const variant of product.variants) {
        const effCost = effectiveCostPrice(
          variant.costPrice,
          variant.costTaxBasis ?? product.costTaxBasis,
          variant.costVatRate ?? product.costVatRate,
        );
        const base = resolveBasePrice(variant.originalPrice ?? product.originalPrice, variant.price ?? product.price);
        if (effCost != null && base != null) {
          pushSample(accumulators, targetKey, effCost / base.value, base.basis);
        }
      }
      continue;
    }

    const effCost = effectiveCostPrice(product.costPrice, product.costTaxBasis, product.costVatRate);
    const base = resolveBasePrice(product.originalPrice, product.price);
    if (effCost != null && base != null) {
      pushSample(accumulators, targetKey, effCost / base.value, base.basis);
    }
  }

  const out: Record<string, BrandCostDiscountSummary> = {};
  for (const acc of accumulators.values()) {
    out[acc.key] = {
      minCostRate: acc.minCostRate,
      maxCostRate: acc.maxCostRate,
      pricedSkuCount: acc.pricedSkuCount,
      basis: acc.usedOriginal && acc.usedPrice
        ? 'mixed'
        : acc.usedOriginal
          ? 'originalPrice'
          : 'price',
    };
  }
  return out;
}

export function lookupBrandCostSummary(
  costMap: Record<string, BrandCostDiscountSummary>,
  key: string,
): BrandCostDiscountSummary | null {
  if (costMap[key]) return costMap[key];
  const target = brandMatchKey(key);
  for (const [k, summary] of Object.entries(costMap)) {
    if (brandMatchKey(k) === target) return summary;
  }
  return null;
}

/**
 * 校验品牌覆盖折扣与统一折扣率是否低于成本折扣（maxCostRate）。
 * 统一折扣率仅校验未单独设置折扣率的叶子品牌 / 子品牌键。
 */
export function findBelowCostDiscounts(params: {
  brandDiscounts: Record<string, number>;
  unifiedDiscountRate: number | null | undefined;
  catalogBrands: string[];
  costMap: Record<string, BrandCostDiscountSummary>;
}): BelowCostDiscountViolation[] {
  const { brandDiscounts, unifiedDiscountRate, catalogBrands, costMap } = params;
  const parents = findParentBrandsWithSubBrands(catalogBrands);
  const parentMatchKeys = new Set([...parents.keys()].map(brandMatchKey));
  const coveredMatchKeys = new Set(Object.keys(brandDiscounts).map(brandMatchKey));

  const violations: BelowCostDiscountViolation[] = [];

  for (const [brand, rate] of Object.entries(brandDiscounts)) {
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) continue;
    if (!brand.includes(SUB_BRAND_SEPARATOR) && parentMatchKeys.has(brandMatchKey(brand))) continue;
    const summary = lookupBrandCostSummary(costMap, brand);
    if (!summary) continue;
    if (rate + RATE_EPSILON < summary.maxCostRate) {
      violations.push({
        brand,
        rate,
        floorRate: summary.maxCostRate,
        source: 'brand',
        basis: summary.basis,
        pricedSkuCount: summary.pricedSkuCount,
      });
    }
  }

  if (typeof unifiedDiscountRate === 'number' && Number.isFinite(unifiedDiscountRate) && unifiedDiscountRate > 0) {
    for (const rawKey of catalogBrands) {
      const key = normalizeBrandToken(rawKey);
      const matchKey = brandMatchKey(key);
      if (!key.includes(SUB_BRAND_SEPARATOR) && parentMatchKeys.has(matchKey)) continue;
      if (coveredMatchKeys.has(matchKey)) continue;
      const summary = lookupBrandCostSummary(costMap, key);
      if (!summary) continue;
      if (unifiedDiscountRate + RATE_EPSILON < summary.maxCostRate) {
        violations.push({
          brand: key,
          rate: unifiedDiscountRate,
          floorRate: summary.maxCostRate,
          source: 'unified',
          basis: summary.basis,
          pricedSkuCount: summary.pricedSkuCount,
        });
      }
    }
  }

  return violations;
}

export function formatBelowCostError(violations: BelowCostDiscountViolation[]): string {
  const shown = violations.slice(0, 5).map((v) => {
    const scopeLabel = v.source === 'unified' ? '统一折扣' : '当前';
    return `${v.brand}（${scopeLabel} ${v.rate}，成本下限 ${v.floorRate}）`;
  });
  const suffix = violations.length > 5 ? `等 ${violations.length} 项` : '';
  return `以下品牌折扣低于成本折扣下限，请长按确认保存：${shown.join('、')}${suffix}`;
}
