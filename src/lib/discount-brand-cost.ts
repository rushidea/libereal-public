import type { PrismaClient } from '@prisma/client';
import {
  brandMatchKey,
  formatBrandDiscountKey,
  normalizeBrandToken,
} from '@/lib/discount-brand-catalog';

export type BrandCostDiscountSummary = {
  /** 主流日常成本折扣（协议优先；商品聚合时取 0.01 粒度众数/上中位数） */
  regularCostRate: number;
  /** 最低成本折扣（含税进货价 / 目录价） */
  minCostRate: number;
  /** 最高成本折扣（仅作提示，不直接一刀切触发长按） */
  maxCostRate: number;
  /** 高于 regularCostRate 超过 0.005 的 SKU / 变体数量 */
  aboveRegularCount: number;
  /** 参与核算的非促销有效 SKU / 变体数量 */
  pricedSkuCount: number;
  /** 核算基准：Phase 1 起固定为目录价 originalPrice；协议来源为 agreement */
  basis: 'originalPrice' | 'agreement';
  /** 数据来源：catalog_regular = 日常非促销商品聚合；agreement = 供应链优先协议 */
  source?: 'catalog_regular' | 'agreement';
  supplierId?: string | null;
  supplierName?: string | null;
  catalogVersion?: string | null;
  validUntil?: string | null;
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
  samples: number[];
  minCostRate: number;
  maxCostRate: number;
};

const SUB_BRAND_SEPARATOR = ' > ';
const RATE_EPSILON = 1e-9;
const MAX_REASONABLE_COST_RATIO = 2;
const ABOVE_REGULAR_DELTA = 0.005;

function roundRate(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function effectiveCostPrice(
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

/**
 * 含税成本折扣率换算（供协议与商品共享）。
 * costTaxBasis === 'excluded' 且缺少合法税率时返回 null，避免误用未税值。
 */
export function effectiveCostDiscountRate(
  rate: number | null | undefined,
  costTaxBasis: string | null | undefined,
  costVatRate: number | null | undefined,
): number | null {
  const value = effectiveCostPrice(rate, costTaxBasis, costVatRate);
  if (value == null || value > MAX_REASONABLE_COST_RATIO) return null;
  return roundRate(value);
}

function validCatalogPrice(originalPrice: number | null | undefined): number | null {
  if (typeof originalPrice === 'number' && Number.isFinite(originalPrice) && originalPrice > 0) {
    return originalPrice;
  }
  return null;
}

function pushSample(
  accumulators: Map<string, CostAccumulator>,
  rawKey: string,
  ratio: number,
): void {
  const key = normalizeBrandToken(rawKey);
  if (!key || !Number.isFinite(ratio) || ratio <= 0 || ratio > MAX_REASONABLE_COST_RATIO) return;
  const matchKey = brandMatchKey(key);
  const rounded = roundRate(ratio);
  const current = accumulators.get(matchKey);
  if (!current) {
    accumulators.set(matchKey, {
      key,
      samples: [rounded],
      minCostRate: rounded,
      maxCostRate: rounded,
    });
    return;
  }
  current.samples.push(rounded);
  current.minCostRate = Math.min(current.minCostRate, rounded);
  current.maxCostRate = Math.max(current.maxCostRate, rounded);
}

/**
 * 计算日常主流成本折扣：
 * - 按 0.01（0.1折）合同粒度分桶统计频次（平票取较高桶）；
 * - 若最高频桶占比 >= 50%，取该众数桶；
 * - 否则取排序后的上中位数（宁严勿松）。
 */
export function computeRegularCostRate(samples: readonly number[]): {
  regularCostRate: number;
  aboveRegularCount: number;
} {
  if (samples.length === 0) {
    return { regularCostRate: 0, aboveRegularCount: 0 };
  }
  const counts = new Map<number, number>();
  for (const s of samples) {
    const bucket = Math.round((s + Number.EPSILON) * 100) / 100;
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }

  let bestBucket = 0;
  let bestCount = 0;
  for (const [bucket, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && bucket > bestBucket)) {
      bestBucket = bucket;
      bestCount = count;
    }
  }

  let regularCostRate: number;
  if (bestCount / samples.length >= 0.5) {
    regularCostRate = roundRate(bestBucket);
  } else {
    const sorted = [...samples].sort((a, b) => a - b);
    regularCostRate = roundRate(sorted[Math.floor(sorted.length / 2)]);
  }

  const aboveRegularCount = samples.filter((s) => s > regularCostRate + ABOVE_REGULAR_DELTA).length;
  return { regularCostRate, aboveRegularCount };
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
 * 按精确品牌/子品牌键聚合日常非促销成本折扣：
 * - 含非自指 subBrand 的商品仅归入 `Brand > SubBrand`，不混算进父品牌键；
 * - 排除 promotion=true、promotionalPrice>0，以及绑定生效 PromotionProduct 的商品/变体；
 * - 变体仅允许使用自身 variant.originalPrice > 0，绝不跨规格借用父商品目录价；
 * - 不回退使用 market price，过滤 <=0 或 >2 的脏比例；
 * - 返回 0.01 粒度众数/上中位数作为 regularCostRate，并附偏高款数 aboveRegularCount。
 */
export async function loadBrandCostDiscounts(
  db: Pick<PrismaClient, 'product'> & {
    supplierBrandAgreement?: Pick<PrismaClient['supplierBrandAgreement'], 'findMany'>;
  },
  now: Date = new Date(),
): Promise<Record<string, BrandCostDiscountSummary>> {
  const products = await db.product.findMany({
    where: {
      deletedAt: null,
      promotion: false,
      OR: [
        { promotionalPrice: null },
        { promotionalPrice: { lte: 0 } },
      ],
      AND: [
        {
          OR: [
            { costPrice: { gt: 0 }, originalPrice: { gt: 0 } },
            { variants: { some: { isActive: true, costPrice: { gt: 0 }, originalPrice: { gt: 0 } } } },
          ],
        },
      ],
    },
    select: {
      id: true,
      brand: true,
      subBrand: true,
      originalPrice: true,
      costPrice: true,
      costTaxBasis: true,
      costVatRate: true,
      promotionLinks: {
        where: {
          promotion: {
            status: 'active',
            startsAt: { lte: now },
            endsAt: { gte: now },
          },
        },
        select: { variantId: true },
      },
      variants: {
        where: {
          isActive: true,
          costPrice: { gt: 0 },
          originalPrice: { gt: 0 },
          OR: [
            { promotionalPrice: null },
            { promotionalPrice: { lte: 0 } },
          ],
        },
        select: {
          id: true,
          originalPrice: true,
          costPrice: true,
          costTaxBasis: true,
          costVatRate: true,
        },
      },
    },
  });

  const accumulators = new Map<string, CostAccumulator>();
  for (const product of products) {
    // 商品级生效促销直接整品排除
    if (product.promotionLinks.some((link) => link.variantId == null)) {
      continue;
    }
    const promoVariantIds = new Set(
      product.promotionLinks
        .map((link) => link.variantId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    );

    const targetKey = formatBrandDiscountKey(product.brand, product.subBrand);
    if (!targetKey) continue;

    if (product.variants.length > 0) {
      for (const variant of product.variants) {
        if (promoVariantIds.has(variant.id)) continue;
        const effCost = effectiveCostPrice(
          variant.costPrice,
          variant.costTaxBasis ?? product.costTaxBasis,
          variant.costVatRate ?? product.costVatRate,
        );
        const base = validCatalogPrice(variant.originalPrice);
        if (effCost != null && base != null) {
          pushSample(accumulators, targetKey, effCost / base);
        }
      }
      continue;
    }

    const effCost = effectiveCostPrice(product.costPrice, product.costTaxBasis, product.costVatRate);
    const base = validCatalogPrice(product.originalPrice);
    if (effCost != null && base != null) {
      pushSample(accumulators, targetKey, effCost / base);
    }
  }

  const out: Record<string, BrandCostDiscountSummary> = {};
  for (const acc of accumulators.values()) {
    const { regularCostRate, aboveRegularCount } = computeRegularCostRate(acc.samples);
    if (!(regularCostRate > 0)) continue;
    out[acc.key] = {
      regularCostRate,
      minCostRate: acc.minCostRate,
      maxCostRate: acc.maxCostRate,
      aboveRegularCount,
      pricedSkuCount: acc.samples.length,
      basis: 'originalPrice',
      source: 'catalog_regular',
    };
  }

  // Phase 3A：生效中的优先供应商协议日常成本折扣优先覆盖商品日常核算值
  if (db.supplierBrandAgreement) {
    const agreements = await db.supplierBrandAgreement.findMany({
      where: {
        isPrimary: true,
        status: 'active',
        regularCostDiscountRate: { gt: 0 },
        supplier: { status: 'active' },
      },
      include: {
        supplier: { select: { id: true, name: true, status: true } },
      },
    });
    const allKnownKeys = [
      ...Object.keys(out),
      ...agreements.map((a) => normalizeBrandToken(a.brandKey)),
    ];
    const parentBrands = findParentBrandsWithSubBrands(allKnownKeys);
    const parentMatchKeys = new Set([...parentBrands.keys()].map(brandMatchKey));

    for (const ag of agreements) {
      if (ag.validFrom && ag.validFrom.getTime() > now.getTime()) continue;
      if (ag.validUntil && ag.validUntil.getTime() < now.getTime()) continue;
      const key = normalizeBrandToken(ag.brandKey);
      if (!key) continue;
      // 含子品牌的旧父级协议绝不生效也不继承给子品牌
      if (!key.includes(SUB_BRAND_SEPARATOR) && parentMatchKeys.has(brandMatchKey(key))) continue;

      const rate = effectiveCostDiscountRate(
        ag.regularCostDiscountRate,
        ag.costTaxBasis,
        ag.costVatRate,
      );
      if (rate == null) continue;

      const existing = lookupBrandCostSummary(out, key);
      out[key] = {
        regularCostRate: rate,
        minCostRate: rate,
        maxCostRate: rate,
        aboveRegularCount: 0,
        pricedSkuCount: existing?.pricedSkuCount ?? 0,
        basis: 'agreement',
        source: 'agreement',
        supplierId: ag.supplier.id,
        supplierName: ag.supplier.name,
        catalogVersion: ag.catalogVersion ?? null,
        validUntil: ag.validUntil ? ag.validUntil.toISOString() : null,
      };
    }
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
 * 校验品牌覆盖折扣与统一折扣率是否低于日常成本基准（regularCostRate）。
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
    if (rate + RATE_EPSILON < summary.regularCostRate) {
      violations.push({
        brand,
        rate,
        floorRate: summary.regularCostRate,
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
      if (unifiedDiscountRate + RATE_EPSILON < summary.regularCostRate) {
        violations.push({
          brand: key,
          rate: unifiedDiscountRate,
          floorRate: summary.regularCostRate,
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
    return `${v.brand}（${scopeLabel} ${v.rate}，日常成本 ${v.floorRate}）`;
  });
  const suffix = violations.length > 5 ? `等 ${violations.length} 项` : '';
  return `以下品牌折扣低于日常成本折扣，请长按确认保存：${shown.join('、')}${suffix}`;
}
