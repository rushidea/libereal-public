import { isSecureProductImageSource } from '@/lib/product-image-source';
import { getProductImageUrl } from '@/lib/productImage';
import { Prisma, type PrismaClient } from '@prisma/client';
import { parsePromotionDefinition, type PromotionDefinition } from '@/data/promotion-foundation';
import { attachDisplayPrice, attachVariantsDisplayPrice } from '@/lib/product-display';
import { computeBrandDefaultPrice, requiresBrandQuoteForProduct, type BrandPricingPolicy } from '@/lib/supplier-quote-policy';
import { hasValidPromoPrice } from '@/lib/cart-promotions/matching';
import { isOpenEndedPromotionEnd } from '@/lib/promotion-dates';
import { promotionTimestamp } from '@/lib/promotion-timestamp-sql';
import { HUB_DOMAINS, MAX_HUB_PAGE_SIZE } from '@/lib/unified-promotion-hub-types';
import type {
  HubCampaignCard, HubCartBinding, HubCategoryFacet, HubConfig, HubDetail, HubDetailParams, HubDirectAdd, HubDomain,
  HubItemIdentity, HubFilters, HubListParams, HubListResponse, HubOfferType, HubPage, HubParticipantRole, HubParticipation,
  HubProduct, HubProductCard, HubSummary,
} from '@/lib/unified-promotion-hub-types';

export type HubReadClient = Pick<PrismaClient, '$queryRaw'>;

const reagentCategories = [
  '化学试剂', '分子生物学', '生化和细胞检测试剂盒', '一抗', '二抗', '蛋白和细胞系', '样本制备和检测试剂盒',
];
const cultureCategories = ['细胞生物学'];
const cultureSubcategories = ['细胞培养耗材', '过滤耗材', '容器与试剂瓶', '细胞培养器皿', '过滤与分离耗材', '样品瓶与容器'];

export function mapCategoryToHubDomain(category: string | null, subcategory: string | null): HubDomain {
  if (category === '仪器设备') return 'equipment';
  if (category && reagentCategories.includes(category)) return 'reagents';
  if ((category && cultureCategories.includes(category)) || (subcategory && cultureSubcategories.includes(subcategory))) return 'culture';
  return 'pipette';
}

export function classifyHubOffer(definition: PromotionDefinition): HubOfferType {
  const { template, benefit } = definition;
  if (template === 'same-sku-gift' && benefit.kind === 'fixed-price') return benefit.unitPriceCents === 100 ? 'same-sku-1yuan' : 'addon';
  if (template === 'bundle') return 'bundle';
  if (benefit.kind === 'percentage' || benefit.kind === 'amount-off') return 'discount';
  if (template === 'direct-price') return 'direct-price';
  return benefit.kind === 'gift' ? 'gift' : 'addon';
}

type CampaignSource = { id: string; name: string; starts: number | bigint; ends: number | bigint; priority: number | bigint; rule: string };
type Campaign = { id: string; title: string; startsAt: string; endsAt: string; priority: number; type: HubOfferType; definition: PromotionDefinition };
type BindingRow = {
  campaignId: string; productId: string; variantId: string | null; groupKey: string; name: string; brand: string;
  catalogNumber: string; category: string | null; subcategory: string | null; spec: string | null;
  salesUnit: string | null; imageUrl: string | null; pricingMode: string; inStock: number | boolean | bigint;
  brandPolicyId: string | null;
  brandIsActive: number | boolean | bigint | null;
  brandDefaultDiscountRate: number | null;
  brandSupplierQuoteRequiredAbove: number | null;
  price: number | null; originalPrice: number | null; promotionalPrice: number | null;
};
type PreviewRow = BindingRow & { campaignId: string; kind: 'main' | 'benefit'; domain: HubDomain; total: number | bigint; hasStock: number | bigint | boolean };
type RankedProduct = BindingRow & { promoCount: number | bigint };
type ParticipationRow = { campaignId: string; productId: string; variantId: string | null; catalogNumber: string;
  isMain: boolean | number | bigint; isBenefit: boolean | number | bigint;
  anyMain: boolean | number | bigint; anyBenefit: boolean | number | bigint; total: number | bigint };

const emptySummary: HubSummary = { promotions: 0, products: 0, sameSkuOneYuan: 0, longTerm: 0 };

function usableBinding(link: Prisma.Sql, product: Prisma.Sql, variant: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`${product}.deletedAt IS NULL AND ${product}.hazardous = 0
    AND (${link}.variantId IS NULL OR ${variant}.id IS NOT NULL)`;
}

async function scopedCampaigns(client: HubReadClient, hub: HubConfig, now: Date, ids?: readonly string[]): Promise<Campaign[]> {
  if (!hub.brands.length || ids?.length === 0) return [];
  const instant = now.getTime();
  const safeRule = Prisma.sql`CASE WHEN json_valid(c.ruleDefinition) THEN c.ruleDefinition ELSE NULL END`;
  const scoped = await client.$queryRaw<CampaignSource[]>(Prisma.sql`
    SELECT c.id, c.name, ${promotionTimestamp(Prisma.sql`c.startsAt`)} AS starts,
      ${promotionTimestamp(Prisma.sql`c.endsAt`)} AS ends, c.priority, c.ruleDefinition AS rule
    FROM Promotion c
    WHERE c.status = 'active' AND ${promotionTimestamp(Prisma.sql`c.startsAt`)} <= ${instant}
      AND ${promotionTimestamp(Prisma.sql`c.endsAt`)} > ${instant}
      AND c.ruleDefinition IS NOT NULL
      ${ids ? Prisma.sql`AND c.id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))` : Prisma.empty}
      AND EXISTS (
        SELECT 1 FROM PromotionProduct pp
        JOIN Product p ON p.id = pp.productId
        LEFT JOIN ProductVariant v ON v.id = pp.variantId AND v.productId = p.id
        JOIN json_each(${safeRule}, '$.groups') g ON (CASE WHEN g.type = 'object' THEN json_extract(g.value, '$.key') END) = pp.groupKey
        WHERE pp.promotionId = c.id AND p.brand IN (${Prisma.join(hub.brands.map(({ name }) => name))})
          AND ${usableBinding(Prisma.sql`pp`, Prisma.sql`p`, Prisma.sql`v`)}
      )
    ORDER BY c.priority DESC, c.id ASC
  `);
  return scoped.flatMap(({ id, name, starts, ends, priority, rule }) => {
    try {
      const definition = parsePromotionDefinition(JSON.parse(rule));
      return [{ id, title: name, startsAt: new Date(Number(starts)).toISOString(), endsAt: new Date(Number(ends)).toISOString(),
        definition, priority: Number(priority), type: classifyHubOffer(definition) }];
    } catch {
      return [];
    }
  });
}

/** Resolve per-campaign deep-link scope without widening it for the requesting product. */
export async function getScopedPromotionHubIds(client: HubReadClient, hub: HubConfig, ids: readonly string[], now = new Date()) {
  return new Set((await scopedCampaigns(client, hub, now, ids)).map(({ id }) => id));
}

export async function getActiveProductPromotionIds(client: HubReadClient, productIds: readonly string[], now = new Date()) {
  if (!productIds.length) return [];
  const instant = now.getTime();
  const rows = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT DISTINCT c.id FROM PromotionProduct pp JOIN Promotion c ON c.id = pp.promotionId
    WHERE pp.productId IN (SELECT value FROM json_each(${JSON.stringify(productIds)})) AND c.status = 'active'
      AND ${promotionTimestamp(Prisma.sql`c.startsAt`)} <= ${instant} AND ${promotionTimestamp(Prisma.sql`c.endsAt`)} > ${instant}`);
  return rows.map(({ id }) => id);
}

const inventory = Prisma.sql`COALESCE(
  (SELECT ia.availableQuantity FROM InventoryAccount ia WHERE ia.productId = p.id AND ia.variantId = v.id ORDER BY ia.id LIMIT 1),
  (SELECT ia.availableQuantity FROM InventoryAccount ia WHERE ia.productId = p.id AND ia.variantId IS NULL ORDER BY ia.id LIMIT 1),
  p.stockQuantity)`;
const available = Prisma.sql`CASE WHEN p.inStock = 1 AND (${inventory} = -1 OR ${inventory} > 0) THEN 1 ELSE 0 END`;

function bindingCte(campaigns: readonly Campaign[]): Prisma.Sql {
  const json = JSON.stringify(campaigns.map(({ id, title, type, priority, definition }) => ({
    id, title, type, priority, groups: definition.groups,
  })));
  return Prisma.sql`
    WITH rules AS MATERIALIZED (
      SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.title') AS title,
        json_extract(value, '$.type') AS kind, json_extract(value, '$.priority') AS priority, value AS data
      FROM json_each(${json})
    ), bindings AS MATERIALIZED (
      SELECT r.id AS campaignId, pp.productId, pp.variantId, pp.groupKey, p.name, p.brand, p.category, p.subcategory,
        COALESCE(v.catalogNumber, p.catalogNumber) AS catalogNumber, p.catalogNumber AS masterCatalogNumber,
        COALESCE(v.spec, p.spec) AS spec, COALESCE(v.salesUnit, p.salesUnit) AS salesUnit, p.imageUrl, p.pricingMode,
        COALESCE(v.price, p.price) AS price,
        CASE WHEN v.id IS NULL THEN p.originalPrice ELSE v.originalPrice END AS originalPrice,
        CASE WHEN v.id IS NULL THEN p.promotionalPrice ELSE v.promotionalPrice END AS promotionalPrice,
        ${available} AS inStock,
        COALESCE(NULLIF(TRIM(p.subcategory), ''), NULLIF(TRIM(p.category), '')) AS facetCategory,
        policy.id AS brandPolicyId,
        policy.isActive AS brandIsActive,
        policy.defaultDiscountRate AS brandDefaultDiscountRate,
        policy.supplierQuoteRequiredAbove AS brandSupplierQuoteRequiredAbove,
        CASE WHEN p.category = '仪器设备' THEN 'equipment'
             WHEN p.category IN (${Prisma.join(reagentCategories)}) THEN 'reagents'
             WHEN p.category IN (${Prisma.join(cultureCategories)}) OR p.subcategory IN (${Prisma.join(cultureSubcategories)}) THEN 'culture'
             ELSE 'pipette' END AS domain,
        (json_extract(g.value, '$.role') <> 'benefit') AS isMain,
        (json_extract(g.value, '$.role') <> 'qualifier') AS isBenefit
      FROM rules r JOIN PromotionProduct pp ON pp.promotionId = r.id
      JOIN Product p ON p.id = pp.productId
      LEFT JOIN ProductVariant v ON v.id = pp.variantId AND v.productId = p.id
      LEFT JOIN Brand policy ON (p.brandRecordId IS NOT NULL AND policy.id = p.brandRecordId)
        OR (p.brandRecordId IS NULL AND policy.name = p.brand)
      JOIN json_each(r.data, '$.groups') g ON json_extract(g.value, '$.key') = pp.groupKey
      WHERE ${usableBinding(Prisma.sql`pp`, Prisma.sql`p`, Prisma.sql`v`)}
    )
  `;
}

function containsQuery(q: string): Prisma.Sql {
  return q ? Prisma.sql`(instr(lower(b.catalogNumber), lower(${q})) > 0 OR instr(lower(b.masterCatalogNumber), lower(${q})) > 0
      OR instr(lower(b.name), lower(${q})) > 0)` : Prisma.sql`1 = 1`;
}

function bindingFilter(hub: HubConfig, filter: HubFilters): Prisma.Sql {
  const canonical = hub.brands.find(({ name, label }) => name.toLowerCase() === filter.brand.toLowerCase()
    || label?.toLowerCase() === filter.brand.toLowerCase());
  const brand = !filter.brand ? Prisma.empty : filter.brand === 'external'
    ? Prisma.sql`AND b.brand NOT IN (${Prisma.join(hub.brands.map(({ name }) => name))})`
    : canonical ? Prisma.sql`AND b.brand = ${canonical.name}` : Prisma.sql`AND 1 = 0`;
  return Prisma.sql`1 = 1 ${brand} ${filter.domain ? Prisma.sql`AND b.domain = ${filter.domain}` : Prisma.empty}
    ${filter.subcategory ? Prisma.sql`AND b.facetCategory = ${filter.subcategory}` : Prisma.empty}
    ${filter.inStock ? Prisma.sql`AND b.inStock = 1` : Prisma.empty}`;
}

function filteredCte(campaigns: readonly Campaign[], hub: HubConfig, params: HubListParams) {
  const product = params.productId ? Prisma.sql`AND b.productId = ${params.productId}
    ${params.variantId === undefined ? Prisma.empty : Prisma.sql`AND b.variantId IS ${params.variantId}`}` : Prisma.empty;
  const matchBinding = Prisma.sql`${bindingFilter(hub, params)} ${product}`;
  const titleMatch = params.view === 'products' || params.productId ? Prisma.sql`0`
    : Prisma.sql`(instr(lower(r.title), lower(${params.q})) > 0 OR instr(lower(r.id), lower(${params.q})) > 0)`;
  const matchSearch = params.q ? Prisma.sql`AND (${titleMatch} OR ${containsQuery(params.q)})` : Prisma.empty;
  return Prisma.sql`${bindingCte(campaigns)}, matched_rules AS MATERIALIZED (
    SELECT r.*,
      EXISTS (SELECT 1 FROM bindings b WHERE b.campaignId = r.id AND b.inStock = 1) AS inStock,
      EXISTS (SELECT 1 FROM bindings b WHERE b.campaignId = r.id AND b.imageUrl IS NOT NULL AND TRIM(b.imageUrl) != '') AS hasImage
    FROM rules r
    WHERE ${params.type ? Prisma.sql`r.kind = ${params.type}` : Prisma.sql`1 = 1`}
      AND EXISTS (SELECT 1 FROM bindings b WHERE b.campaignId = r.id AND ${matchBinding} ${matchSearch})
  ), matching_products AS MATERIALIZED (
    SELECT b.* FROM bindings b JOIN matched_rules r ON r.id = b.campaignId
    WHERE ${matchBinding}
      ${params.q ? Prisma.sql`AND (${containsQuery(params.q)} OR (${titleMatch} AND NOT EXISTS (
        SELECT 1 FROM bindings b WHERE b.campaignId = r.id AND ${matchBinding} AND ${containsQuery(params.q)}
      )))` : Prisma.empty}
  )`;
}

async function categoryFacets(client: HubReadClient, context: Prisma.Sql): Promise<HubCategoryFacet[]> {
  type FacetRow = { domain: HubDomain; name: string | null; total: number | bigint };
  const rows = await client.$queryRaw<FacetRow[]>(Prisma.sql`${context}
    SELECT domain, NULL AS name, COUNT(DISTINCT campaignId) AS total FROM matching_products GROUP BY domain
    UNION ALL
    SELECT domain, facetCategory AS name, COUNT(DISTINCT campaignId) AS total FROM matching_products
    WHERE facetCategory IS NOT NULL GROUP BY domain, facetCategory
    ORDER BY total DESC, name ASC`);
  return (Object.keys(HUB_DOMAINS) as HubDomain[]).map((domain) => ({
    domain, count: Number(rows.find((row) => row.domain === domain && row.name === null)?.total ?? 0),
    subcategories: rows.flatMap((row) => row.domain === domain && row.name !== null ? [{ name: row.name, count: Number(row.total) }] : []),
  }));
}

function safeProductImage(row: Pick<BindingRow, 'imageUrl' | 'category' | 'subcategory'>): string | null {
  return getProductImageUrl({
    imageUrl: isSecureProductImageSource(row.imageUrl) ? row.imageUrl ?? undefined : undefined,
    category: row.category ?? undefined,
    subcategory: row.subcategory ?? undefined,
  }) ?? null;
}

function toProduct(row: BindingRow, isFormalMember: boolean): HubProduct {
  const { variantId, productId, catalogNumber, name, brand, category, subcategory, spec, salesUnit,
    pricingMode, inStock, price, originalPrice, promotionalPrice,
    brandPolicyId, brandIsActive, brandDefaultDiscountRate, brandSupplierQuoteRequiredAbove } = row;
  const brandPolicy: BrandPricingPolicy | null = brandPolicyId != null
    ? {
        id: brandPolicyId,
        isActive: brandIsActive == null ? true : Boolean(Number(brandIsActive)),
        defaultDiscountRate: brandDefaultDiscountRate,
        supplierQuoteRequiredAbove: brandSupplierQuoteRequiredAbove,
      }
    : null;
  const requiresInquiry = pricingMode === 'inquiry' || requiresBrandQuoteForProduct(brandPolicy, originalPrice, promotionalPrice);
  const brandDefaultPrice = !requiresInquiry && brandPolicy?.defaultDiscountRate != null
    ? computeBrandDefaultPrice(originalPrice, brandPolicy.defaultDiscountRate)
    : null;
  const effectivePrice = brandDefaultPrice ?? price;
  const effectivePromotionalPrice = brandDefaultPrice != null && hasValidPromoPrice(promotionalPrice) && promotionalPrice! >= brandDefaultPrice
    ? null
    : promotionalPrice;
  const displayPrice = requiresInquiry ? null : variantId === null
    ? attachDisplayPrice({ price: effectivePrice, originalPrice, promotionalPrice: effectivePromotionalPrice, brand }, isFormalMember).displayPrice
    : attachVariantsDisplayPrice([{ price: effectivePrice, originalPrice, promotionalPrice: effectivePromotionalPrice }], isFormalMember)[0].displayPrice ?? null;
  return { variantId, productId, catalogNumber, name, brand, category, subcategory, spec, salesUnit, imageUrl: safeProductImage(row),
    pricingMode, inStock: Boolean(inStock), displayPrice, requiresInquiry,
    canAdd: Boolean(inStock) && !requiresInquiry && ((effectivePrice ?? 0) > 0 || hasValidPromoPrice(promotionalPrice)) };
}

function page<T>(items: T[], number: number, pageSize: number, total: number | bigint = 0): HubPage<T> {
  return { items, page: number, pageSize, total: Number(total) };
}

const CORE_DOMAIN_THEMES: Record<HubDomain, ReadonlyArray<{ label: string; pattern: RegExp }>> = {
  reagents: [
    { label: '血清热卖', pattern: /血清/i },
    { label: 'PCR 常备', pattern: /pcr|taq|mix/i },
    { label: '基质胶 / 试剂', pattern: /基质胶|修复液|缓冲|tris/i },
    { label: '蛋白 / 抗体', pattern: /抗体|蛋白|marker|检测试剂/i },
  ],
  culture: [
    { label: '无菌滤器', pattern: /滤器|过滤|滤膜/i },
    { label: '培养板 / 摇瓶', pattern: /培养板|培养瓶|培养皿|摇瓶|细胞培养/i },
    { label: '培养基 / 试剂瓶', pattern: /培养基|进样瓶|样品瓶|试剂瓶/i },
  ],
  pipette: [
    { label: '无菌吸头', pattern: /吸头|滤芯/i },
    { label: '离心管 / 冻存', pattern: /离心管|冻存/i },
    { label: '移液 / 耗材', pattern: /移液管|移液器|pcr管|八联管|玻片/i },
  ],
  equipment: [
    { label: '离心机', pattern: /离心机/i },
    { label: '液氮储存', pattern: /液氮/i },
    { label: '混匀 / 温控', pattern: /混匀|摇床|水浴|金属浴|切胶|移液器/i },
  ],
};

function cardThemeText(card: HubCampaignCard) {
  return [
    card.title,
    ...card.mainPreview.map(({ catalogNumber, name }) => `${catalogNumber} ${name}`),
    ...card.benefitPreview.map(({ catalogNumber, name }) => `${catalogNumber} ${name}`),
  ].join(' ');
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function selectRecommendedCampaigns(candidates: HubCampaignCard[], domain: HubDomain): HubCampaignCard[] {
  const themes = CORE_DOMAIN_THEMES[domain] ?? [];
  const bucketFor = (card: HubCampaignCard): string => {
    const text = cardThemeText(card);
    return themes.find(({ pattern }) => pattern.test(text))?.label ?? card.id;
  };
  if (candidates.length <= 3) return candidates;
  const picked: HubCampaignCard[] = [];
  const usedIds = new Set<string>();
  const usedSkus = new Set<string>();
  const usedBuckets = new Set<string>();
  const primarySku = (card: HubCampaignCard) => (card.benefitPreview[0]?.catalogNumber ?? card.mainPreview[0]?.catalogNumber ?? card.id).toUpperCase();
  const tryPick = (pool: HubCampaignCard[], requireNonOneYuan: boolean, requireNewBucket: boolean, requireNewSku: boolean) => {
    for (const card of pool) {
      if (picked.length >= 3) break;
      if (usedIds.has(card.id)) continue;
      if (requireNonOneYuan && card.type === 'same-sku-1yuan') continue;
      const bucket = bucketFor(card);
      const sku = primarySku(card);
      if (requireNewBucket && usedBuckets.has(bucket)) continue;
      if (requireNewSku && usedSkus.has(sku)) continue;
      usedIds.add(card.id);
      usedBuckets.add(bucket);
      usedSkus.add(sku);
      picked.push(card);
    }
  };
  const inStockImaged = shuffleInPlace(candidates.filter((c) => c.inStock && Boolean(c.imageUrl)));
  const inStockOther = shuffleInPlace(candidates.filter((c) => c.inStock && !c.imageUrl));
  const outOfStock = shuffleInPlace(candidates.filter((c) => !c.inStock));
  const pool = [...inStockImaged, ...inStockOther];
  const nonOneYuanPool = inStockImaged.some((c) => c.type !== 'same-sku-1yuan') || inStockOther.some((c) => c.type !== 'same-sku-1yuan');
  // Randomize within quality tiers while still ensuring distinct product buckets and non-duplicate SKUs.
  tryPick(inStockImaged, nonOneYuanPool, true, true);
  tryPick(pool, nonOneYuanPool, true, true);
  tryPick(pool, false, false, true);
  tryPick([...pool, ...outOfStock], false, false, false);
  return picked;
}

async function campaignCards(client: HubReadClient, campaigns: Campaign[], isFormalMember = false): Promise<HubCampaignCard[]> {
  if (!campaigns.length) return [];
  const rows = await client.$queryRaw<PreviewRow[]>(Prisma.sql`${bindingCte(campaigns)}, sides AS (
    SELECT campaignId, 'main' AS kind, productId, variantId, catalogNumber, name, brand, category, subcategory,
      spec, salesUnit, imageUrl, pricingMode, inStock, brandPolicyId, brandIsActive, brandDefaultDiscountRate, brandSupplierQuoteRequiredAbove, price, originalPrice, promotionalPrice, groupKey, domain
    FROM bindings WHERE isMain
    UNION ALL SELECT campaignId, 'benefit', productId, variantId, catalogNumber, name, brand, category, subcategory,
      spec, salesUnit, imageUrl, pricingMode, inStock, brandPolicyId, brandIsActive, brandDefaultDiscountRate, brandSupplierQuoteRequiredAbove, price, originalPrice, promotionalPrice, groupKey, domain
    FROM bindings WHERE isBenefit
  ), ranked AS (
    SELECT *, COUNT(*) OVER (PARTITION BY campaignId, kind) AS total,
      MAX(inStock) OVER (PARTITION BY campaignId) AS hasStock,
      ROW_NUMBER() OVER (PARTITION BY campaignId, kind ORDER BY inStock DESC,
        (imageUrl IS NOT NULL AND TRIM(imageUrl) != '') DESC, catalogNumber, name) AS rank FROM sides
  ) SELECT * FROM ranked WHERE rank <= 3 ORDER BY campaignId, kind, rank`);
  const byId = new Map<string, PreviewRow[]>();
  for (const row of rows) {
    const matches = byId.get(row.campaignId) ?? [];
    matches.push(row);
    byId.set(row.campaignId, matches);
  }
  return campaigns.map(({ id, title, type, startsAt, endsAt, definition }) => {
    const matches = byId.get(id) ?? [];
    const main = matches.filter(({ kind }) => kind === 'main');
    const benefit = matches.filter(({ kind }) => kind === 'benefit');
    const mainTotal = Number(main[0]?.total ?? 0);
    const preview = (row: PreviewRow) => {
      const imageUrl = safeProductImage(row);
      return { catalogNumber: row.catalogNumber, name: row.name, ...(imageUrl ? { imageUrl } : {}) };
    };
    const imageRow = [...main, ...benefit].find((row) => isSecureProductImageSource(row.imageUrl)) ?? main[0] ?? benefit[0];
    const resolvedImage = imageRow ? safeProductImage(imageRow) : null;
    let directAdd: HubDirectAdd | null = null;
    if (type === 'same-sku-1yuan' && mainTotal === 1 && main[0]) {
      directAdd = { product: toProduct(main[0], isFormalMember), quantity: definition.groups[0]?.quantity ?? 2 };
    }
    return {
      id, title, type, startsAt, endsAt, definition,
      mainPreview: main.map(preview), benefitPreview: benefit.map(preview),
      mainCount: mainTotal, benefitCount: Number(benefit[0]?.total ?? 0),
      inStock: Boolean(matches[0]?.hasStock),
      imageUrl: resolvedImage,
      domain: (main[0] ?? benefit[0])?.domain,
      ...(directAdd ? { directAdd } : {}),
    };
  });
}

async function summaryFor(client: HubReadClient, campaigns: Campaign[]): Promise<HubSummary> {
  if (!campaigns.length) return { ...emptySummary };
  const [result] = await client.$queryRaw<Array<{ products: bigint | number }>>(Prisma.sql`${bindingCte(campaigns)}
    SELECT COUNT(DISTINCT productId) AS products FROM bindings`);
  return { promotions: campaigns.length, products: Number(result?.products ?? 0),
    sameSkuOneYuan: campaigns.filter(({ type }) => type === 'same-sku-1yuan').length,
    longTerm: campaigns.filter(({ endsAt }) => isOpenEndedPromotionEnd(endsAt)).length };
}

function participationKey(campaignId: string, productId: string): string {
  return JSON.stringify([campaignId, productId]);
}

async function participationFor(client: HubReadClient, campaigns: Campaign[], links: { campaignId: string; productId: string }[],
  variantId?: string | null, focusSku?: string): Promise<Map<string, HubParticipation>> {
  if (!links.length) return new Map();
  const rows = await client.$queryRaw<ParticipationRow[]>(Prisma.sql`${bindingCte(campaigns)}, pairs AS (
    SELECT json_extract(value, '$.campaignId') AS campaignId, json_extract(value, '$.productId') AS productId
    FROM json_each(${JSON.stringify(links)})
  ), identities AS (
    SELECT b.campaignId, b.productId, b.variantId, b.catalogNumber, MAX(b.isMain) AS isMain, MAX(b.isBenefit) AS isBenefit
    FROM bindings b JOIN pairs p ON p.campaignId = b.campaignId AND p.productId = b.productId
    ${variantId === undefined ? Prisma.empty : Prisma.sql`WHERE b.variantId IS ${variantId}`}
    GROUP BY b.campaignId, b.productId, b.variantId, b.catalogNumber
  ), ranked AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY campaignId, productId ORDER BY
      ${focusSku ? Prisma.sql`(lower(catalogNumber) = lower(${focusSku})) DESC,` : Prisma.empty} catalogNumber, variantId) AS rank,
      COUNT(*) OVER (PARTITION BY campaignId, productId) AS total,
      MAX(isMain) OVER (PARTITION BY campaignId, productId) AS anyMain,
      MAX(isBenefit) OVER (PARTITION BY campaignId, productId) AS anyBenefit
    FROM identities
  ) SELECT * FROM ranked WHERE rank <= 3 ORDER BY campaignId, productId, rank`);
  function roles(main: unknown, benefit: unknown): HubParticipantRole[] {
    const result: HubParticipantRole[] = [];
    if (main) result.push('main');
    if (benefit) result.push('benefit');
    return result;
  }
  const map = new Map<string, HubParticipation>();
  for (const row of rows) {
    const key = participationKey(row.campaignId, row.productId);
    const item = map.get(key) ?? { roles: roles(row.anyMain, row.anyBenefit), identities: [], totalIdentities: Number(row.total) };
    item.identities.push({ variantId: row.variantId, catalogNumber: row.catalogNumber, roles: roles(row.isMain, row.isBenefit) });
    map.set(key, item);
  }
  return map;
}

export async function getUnifiedPromotionHubSummary(client: HubReadClient, hub: HubConfig, now = new Date()) {
  return summaryFor(client, await scopedCampaigns(client, hub, now));
}

function bound(value: number, fallback: number, max: number): number {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}

export async function queryUnifiedPromotionHub(client: HubReadClient, hub: HubConfig, input: HubListParams,
  isFormalMember: boolean, now = new Date()): Promise<HubListResponse> {
  const params = { ...input, page: bound(input.page, 1, 1000), pageSize: bound(input.pageSize, 24, MAX_HUB_PAGE_SIZE) };
  const campaigns = await scopedCampaigns(client, hub, now);
  const results: HubListResponse = { summary: await summaryFor(client, campaigns),
    products: page([], params.page, params.pageSize), promotions: page([], params.page, params.pageSize),
    facets: [], recommended: [] };
  if (!campaigns.length) return results;
  const context = filteredCte(campaigns, hub, params);
  const offset = (params.page - 1) * params.pageSize;
  const byId = new Map(campaigns.map((rule) => [rule.id, rule]));
  if (params.includeFacets) {
    results.facets = await categoryFacets(client, filteredCte(campaigns, hub, { ...params, domain: '', subcategory: '' }));
  }
  if (params.view !== 'products') {
    const spotlightFilter = params.spotlight && !params.type
      ? Prisma.sql`WHERE kind = 'same-sku-1yuan'` : Prisma.empty;
    const [count] = await client.$queryRaw<Array<{ total: number | bigint }>>(Prisma.sql`${context}
      SELECT COUNT(*) AS total FROM matched_rules ${spotlightFilter}`);
    const rows = params.spotlight ? await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`${context}
      SELECT id FROM matched_rules ${spotlightFilter}
      ORDER BY inStock DESC, hasImage DESC, priority DESC, id LIMIT ${params.pageSize}`)
      : await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`${context}
        SELECT id FROM matched_rules ORDER BY inStock DESC, priority DESC, id LIMIT ${params.pageSize} OFFSET ${offset}`);
    const selected = rows.map(({ id }) => byId.get(id)!);
    const cards = await campaignCards(client, selected, isFormalMember);
    if (params.spotlight && cards.length > 1) {
      const tier1 = shuffleInPlace(cards.filter((c) => c.inStock && Boolean(c.imageUrl)));
      const tier2 = shuffleInPlace(cards.filter((c) => c.inStock && !c.imageUrl));
      const tier3 = shuffleInPlace(cards.filter((c) => !c.inStock));
      cards.splice(0, cards.length, ...tier1, ...tier2, ...tier3);
    }
    const productId = params.productId;
    if (productId) {
      const links = rows.map(({ id }) => ({ campaignId: id, productId }));
      const participation = await participationFor(client, selected, links, params.variantId, params.q);
      for (const card of cards) card.participation = participation.get(participationKey(card.id, productId));
    }
    results.promotions = page(cards, params.spotlight ? 1 : params.page, params.pageSize, count?.total);
    if (params.includeFacets && params.domain && !params.productId) {
      const featured = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`${context}
        SELECT id FROM matched_rules ORDER BY inStock DESC, hasImage DESC, priority DESC, id LIMIT 36`);
      const candidates = await campaignCards(client, featured.map(({ id }) => byId.get(id)!), isFormalMember);
      results.recommended = selectRecommendedCampaigns(candidates, params.domain);
    }
  }
  if (params.view !== 'promos') {
    const [count] = await client.$queryRaw<Array<{ total: number | bigint }>>(Prisma.sql`${context}
      SELECT COUNT(DISTINCT productId) AS total FROM matching_products`);
    const rows = await client.$queryRaw<RankedProduct[]>(Prisma.sql`${context}, grouped AS (
      SELECT productId, COUNT(DISTINCT campaignId) AS promoCount FROM matching_products GROUP BY productId
    ), ranked AS (
      SELECT p.*, g.promoCount, ROW_NUMBER() OVER (PARTITION BY p.productId ORDER BY
        ${params.q ? Prisma.sql`(lower(p.catalogNumber) = lower(${params.q})) DESC,` : Prisma.empty}
        p.inStock DESC, p.variantId, p.catalogNumber) AS rank
      FROM matching_products p JOIN grouped g ON g.productId = p.productId
    ) SELECT * FROM ranked WHERE rank = 1 ORDER BY inStock DESC, promoCount DESC, catalogNumber, productId
      LIMIT ${params.pageSize} OFFSET ${offset}`);
    const links = rows.length ? await client.$queryRaw<Array<{ productId: string; campaignId: string }>>(Prisma.sql`${context}, picks AS (
      SELECT DISTINCT p.productId, p.campaignId, r.priority FROM matching_products p JOIN matched_rules r ON r.id = p.campaignId
      WHERE p.productId IN (${Prisma.join(rows.map(({ productId }) => productId))})
    ), ranked AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY productId ORDER BY priority DESC, campaignId) AS rank FROM picks
    ) SELECT productId, campaignId FROM ranked WHERE rank <= 1 ORDER BY productId, rank`) : [];
    const selected = [...new Set(links.map(({ campaignId }) => campaignId))].map((id) => byId.get(id)!);
    const [offers, participation] = await Promise.all([
      campaignCards(client, selected, isFormalMember), participationFor(client, selected, links, params.variantId, params.q),
    ]);
    const cards = new Map(offers.map((offer) => [offer.id, offer]));
    results.products = page(rows.map((row): HubProductCard => {
      const product = toProduct(row, isFormalMember);
      return { ...product, promoCount: Number(row.promoCount),
        campaigns: links.filter(({ productId }) => productId === product.productId).map(({ campaignId }) => ({
          ...cards.get(campaignId)!, participation: participation.get(participationKey(campaignId, product.productId)),
        })) };
    }), params.page, params.pageSize, count?.total);
  }
  return results;
}

export async function queryUnifiedPromotionHubPromos(client: HubReadClient, hub: HubConfig, params: Omit<HubListParams, 'view'>,
  isFormalMember: boolean, now = new Date()) {
  return (await queryUnifiedPromotionHub(client, hub, { ...params, view: 'promos' }, isFormalMember, now)).promotions;
}

export async function queryUnifiedPromotionHubProducts(client: HubReadClient, hub: HubConfig, params: Omit<HubListParams, 'view'>,
  isFormalMember: boolean, now = new Date()) {
  return (await queryUnifiedPromotionHub(client, hub, { ...params, view: 'products' }, isFormalMember, now)).products;
}

export async function getUnifiedPromotionHubDetail(client: HubReadClient, hub: HubConfig, id: string, input: HubDetailParams,
  isFormalMember: boolean, now = new Date()): Promise<HubDetail | null> {
  const params = { ...input, mainPage: bound(input.mainPage, 1, 1000), benefitPage: bound(input.benefitPage, 1, 1000),
    pageSize: bound(input.pageSize, 24, MAX_HUB_PAGE_SIZE) };
  const campaigns = await scopedCampaigns(client, hub, now, [id]);
  if (!campaigns.length) return null;
  const context = bindingCte(campaigns);
  const filter = containsQuery(params.skuQ);
  async function side(role: 'main' | 'benefit', number: number) {
    const column = role === 'main' ? Prisma.sql`b.isMain` : Prisma.sql`b.isBenefit`;
    const [count] = await client.$queryRaw<Array<{ total: number | bigint }>>(Prisma.sql`${context}
      SELECT COUNT(*) AS total FROM bindings b WHERE ${column} AND ${filter}`);
    const rows = await client.$queryRaw<BindingRow[]>(Prisma.sql`${context}
      SELECT * FROM bindings b WHERE ${column} AND ${filter}
      ORDER BY ${params.focusSku ? Prisma.sql`(lower(b.catalogNumber) = lower(${params.focusSku})) DESC,` : Prisma.empty}
        b.inStock DESC, b.catalogNumber, b.productId, b.variantId, b.groupKey
      LIMIT ${params.pageSize} OFFSET ${(number - 1) * params.pageSize}`);
    return page(rows.map((row) => ({ ...toProduct(row, isFormalMember), groupKey: row.groupKey })), number, params.pageSize, count?.total);
  }
  const [[campaign], main, benefit] = await Promise.all([
    campaignCards(client, campaigns, isFormalMember), side('main', params.mainPage), side('benefit', params.benefitPage),
  ]);
  return { campaign, main, benefit };
}

/** Find requested cart identities across all pages of one public campaign. */
export async function getPromotionHubCartBindings(client: HubReadClient, hub: HubConfig, id: string,
  identities: HubItemIdentity[], now = new Date()): Promise<HubCartBinding[] | null> {
  const campaigns = await scopedCampaigns(client, hub, now, [id]);
  if (!campaigns.length) return null;
  if (!identities.length) return [];
  return client.$queryRaw<HubCartBinding[]>(Prisma.sql`${bindingCte(campaigns)}
    SELECT DISTINCT b.productId, b.variantId, b.groupKey FROM bindings b
    JOIN json_each(${JSON.stringify(identities)}) i ON b.productId = json_extract(i.value, '$.productId')
      AND b.variantId IS json_extract(i.value, '$.variantId')`);
}
