import type { PromotionDefinition } from '@/data/promotion-foundation';
import type { ProductDisplayPrice } from '@/lib/product-pricing';

export const HUB_DOMAINS = {
  reagents: '试剂与分子生化',
  culture: '细胞培养与过滤',
  pipette: '吸头移液与冻存',
  equipment: '实验仪器与低温设备',
} as const;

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

export type HubFilters = { q: string; brand: string; domain: HubDomain | ''; type: HubOfferType | ''; inStock: boolean };
export type HubListParams = HubFilters & {
  view: HubView;
  page: number;
  pageSize: number;
  productId?: string;
  variantId?: string | null;
};
export type HubDetailParams = { skuQ: string; mainPage: number; benefitPage: number; pageSize: number };
export type HubPage<T> = { items: T[]; page: number; pageSize: number; total: number };
export type HubSummary = { promotions: number; products: number; sameSkuOneYuan: number; longTerm: number };
export type HubSkuPreview = { catalogNumber: string; name: string };
export type HubParticipantRole = 'main' | 'benefit';
export type HubParticipation = {
  roles: HubParticipantRole[];
  identities: Array<{ variantId: string | null; catalogNumber: string; roles: HubParticipantRole[] }>;
  totalIdentities: number;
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
export type HubListResponse = {
  products: HubPage<HubProductCard>;
  promotions: HubPage<HubCampaignCard>;
  summary: HubSummary;
};
export type HubBoundProduct = HubProduct & { groupKey: string };
export type HubDetail = {
  campaign: HubCampaignCard;
  main: HubPage<HubBoundProduct>;
  benefit: HubPage<HubBoundProduct>;
};

export const MAX_HUB_PAGE_SIZE = 48;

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
    type: option(search.get('type'), Object.keys(HUB_OFFER_TYPES) as HubOfferType[]),
    inStock: search.get('inStock') === '1',
    view: view === 'promos' || view === 'products' ? view : 'both',
    page: boundedNumber(search.get('page'), 1, 1000),
    pageSize: boundedNumber(search.get('pageSize'), 24, MAX_HUB_PAGE_SIZE),
    productId: search.get('productId')?.trim().slice(0, 128) || undefined,
    variantId: search.has('variantId') ? search.get('variantId')?.trim().slice(0, 128) || null : undefined,
  };
}

export function readHubDetailParams(search: URLSearchParams): HubDetailParams {
  return {
    skuQ: search.get('skuQ')?.trim().slice(0, 120) ?? '',
    mainPage: boundedNumber(search.get('mainPage') ?? search.get('page'), 1, 1000),
    benefitPage: boundedNumber(search.get('benefitPage'), 1, 1000),
    pageSize: boundedNumber(search.get('pageSize'), 24, MAX_HUB_PAGE_SIZE),
  };
}
