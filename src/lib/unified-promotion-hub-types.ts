import type { PromotionDefinition } from '@/data/promotion-foundation';
import type { ProductDisplayPrice } from '@/lib/product-pricing';

export const HUB_DOMAINS = {
  reagents: '试剂与分子生物学',
  culture: '细胞培养与过滤',
  pipette: '吸头移液与冻存',
  equipment: '实验仪器与低温',
} as const;

export const HUB_DOMAIN_KEYWORDS: Record<HubDomain, readonly string[]> = {
  reagents: ['血清', 'PCR Mix', '基质胶', '修复液', 'Tris', '抗体'],
  culture: ['培养基', '培养板', '培养瓶', '滤器', '进样瓶'],
  pipette: ['吸头', '离心管', '移液管', '冻存管', 'PCR管'],
  equipment: ['离心机', '液氮罐', '混匀仪', '水浴', '移液器'],
};

export const HUB_OFFER_TYPES = {
  'same-sku-1yuan': '同款 1 元加购',
  addon: '加价购',
  discount: '折扣',
  gift: '赠品',
  bundle: '组合优惠',
  'direct-price': '特价',
} as const;

export type HubDomain = keyof typeof HUB_DOMAINS;
export type HubOfferType = keyof typeof HUB_OFFER_TYPES;
export type HubView = 'both' | 'promos' | 'products';
export type HubConfig = {
  key: string;
  href: string;
  title: string;
  description?: string;
  brands: readonly { name: string; label?: string }[];
};

export type HubFilters = { q: string; brand: string; domain: HubDomain | ''; subcategory: string; type: HubOfferType | ''; inStock: boolean };
export type HubListParams = HubFilters & {
  view: HubView;
  page: number;
  pageSize: number;
  productId?: string;
  variantId?: string | null;
  includeFacets?: boolean;
  spotlight?: boolean;
};
export type HubItemIdentity = { productId: string; variantId: string | null };
export type HubDetailParams = { skuQ: string; focusSku?: string; mainPage: number; benefitPage: number; pageSize: number };
export type HubPage<T> = { items: T[]; page: number; pageSize: number; total: number };
export type HubSummary = { promotions: number; products: number; sameSkuOneYuan: number; longTerm: number };
export type HubSkuPreview = { catalogNumber: string; name: string; imageUrl?: string | null };
export type HubParticipantRole = 'main' | 'benefit';
export type HubParticipation = {
  roles: HubParticipantRole[];
  identities: Array<{ variantId: string | null; catalogNumber: string; roles: HubParticipantRole[] }>;
  totalIdentities: number;
};
export type HubDirectAdd = {
  product: HubProduct;
  quantity: number;
};
export type HubCampaignCard = {
  id: string;
  title: string;
  type: HubOfferType;
  startsAt: string;
  endsAt: string;
  definition: PromotionDefinition;
  mainPreview: HubSkuPreview[];
  benefitPreview: HubSkuPreview[];
  mainCount: number;
  benefitCount: number;
  inStock: boolean;
  imageUrl?: string | null;
  domain?: HubDomain;
  theme?: string | null;
  directAdd?: HubDirectAdd | null;
  participation?: HubParticipation;
};
export type HubProduct = {
  productId: string;
  variantId: string | null;
  catalogNumber: string;
  name: string;
  brand: string;
  category: string | null;
  subcategory: string | null;
  spec: string | null;
  salesUnit: string | null;
  imageUrl: string | null;
  pricingMode: string;
  inStock: boolean;
  requiresInquiry: boolean;
  canAdd: boolean;
  displayPrice: ProductDisplayPrice | null;
};
export type HubProductCard = HubProduct & { promoCount: number; campaigns: HubCampaignCard[] };
export type HubCategoryFacet = { domain: HubDomain; count: number; subcategories: Array<{ name: string; count: number }> };
export type HubListResponse = {
  products: HubPage<HubProductCard>;
  promotions: HubPage<HubCampaignCard>;
  summary: HubSummary;
  facets: HubCategoryFacet[];
  recommended: HubCampaignCard[];
};
export type HubBoundProduct = HubProduct & { groupKey: string };
export type HubCartBinding = HubItemIdentity & { groupKey: string };
export type HubDetail = {
  campaign: HubCampaignCard;
  main: HubPage<HubBoundProduct>;
  benefit: HubPage<HubBoundProduct>;
};

export const MAX_HUB_PAGE_SIZE = 48;

export function promotionHubCampaignHref(hub: Pick<HubConfig, 'href'>, promotionId: string, catalogNumber: string) {
  return `${hub.href}?${new URLSearchParams({ promo: promotionId, sku: catalogNumber })}`;
}

function boundedNumber(value: string | null, fallback: number, max: number) {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

function option<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return value !== null && options.includes(value as T) ? value as T : '';
}

export function readHubListParams(search: URLSearchParams): HubListParams {
  const view = search.get('view');
  return {
    q: search.get('q')?.trim().slice(0, 120) ?? '',
    brand: search.get('brand')?.trim().slice(0, 80) ?? '',
    domain: option(search.get('domain'), Object.keys(HUB_DOMAINS) as HubDomain[]),
    subcategory: search.get('subcategory')?.trim().slice(0, 120) ?? '',
    type: option(search.get('type'), Object.keys(HUB_OFFER_TYPES) as HubOfferType[]),
    inStock: search.get('inStock') === '1',
    view: view === 'promos' || view === 'products' ? view : 'both',
    page: boundedNumber(search.get('page'), 1, 1000),
    pageSize: boundedNumber(search.get('pageSize'), 24, MAX_HUB_PAGE_SIZE),
    productId: search.get('productId')?.trim().slice(0, 128) || undefined,
    variantId: search.has('variantId') ? search.get('variantId')?.trim().slice(0, 128) || null : undefined,
    includeFacets: search.get('facets') === '1',
    spotlight: search.get('spotlight') === '1',
  };
}

export function readHubDetailParams(search: URLSearchParams): HubDetailParams {
  return {
    skuQ: search.get('skuQ')?.trim().slice(0, 120) ?? '',
    focusSku: search.get('focusSku')?.trim().slice(0, 120) || undefined,
    mainPage: boundedNumber(search.get('mainPage') ?? search.get('page'), 1, 1000),
    benefitPage: boundedNumber(search.get('benefitPage'), 1, 1000),
    pageSize: boundedNumber(search.get('pageSize'), 24, MAX_HUB_PAGE_SIZE),
  };
}

export function readHubCartIdentities(value: unknown): HubItemIdentity[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128;
  const identities: HubItemIdentity[] = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2 || !validId(entry[0]) || !(entry[1] === null || validId(entry[1]))) return null;
    identities.push({ productId: entry[0], variantId: entry[1] });
  }
  return identities;
}
