import type { Category } from '@/data/categories';

export type PricingMode = 'fixed' | 'inquiry';

export type CatalogMeta = { brands: string[]; categories: Category[] };

export type PromotionSummary = {
  id: string;
  name: string;
  type: string;
  status: string;
  state: string;
  startsAt: string;
  endsAt: string;
  includesProduct: boolean;
  variantIds: string[];
};

type InventoryQuantities = {
  actualQuantity: number;
  availableQuantity: number;
  reservedQuantity: number;
  inboundQuantity: number;
  shippedQuantity: number;
};

export type InventorySummary = InventoryQuantities & { source: 'accounts' | 'legacy'; accountCount: number };
export type InventoryAccount = InventoryQuantities & { id: string; variantId: string | null };

export type ProductPlacement = { category: string; subcategory: string; type: string };

type Prices = {
  price: number;
  originalPrice: number | null;
  minimumSalePrice: number | null;
  costPrice?: number | null;
  costTaxBasis?: 'included' | 'excluded' | null;
  costVatRate?: number | null;
};

type CatalogProduct = Prices & {
  id: string;
  catalogNumber: string;
  name: string;
  brand: string;
  subBrand: string | null;
  category: string | null;
  subcategory: string | null;
  type: string | null;
  spec: string | null;
  salesUnit: string | null;
  pricingMode: PricingMode;
  isListed: boolean;
  loginOnly: boolean;
  hazardous: boolean;
  deletedAt: string | null;
  inventory: InventorySummary;
  activePromotions: PromotionSummary[];
};

export type ProductRow = CatalogProduct & {
  variantCount: number;
  variantPriceRange: { min: number; max: number } | null;
};

export type CatalogVariant = Prices & {
  id: string;
  catalogNumber: string;
  spec: string;
  packageType: 'box' | 'case' | 'tier' | null;
  salesUnit: string | null;
  baseQuantity: number;
  shippingWeightKg?: number | null;
  isActive: boolean;
};

export type CatalogProductImage = {
  id: string;
  url: string;
  application: string | null;
  applicationRaw: string | null;
  caption: string | null;
  kind: 'validation' | 'packshot' | 'gallery';
  source: string | null;
  sortOrder: number;
};

export type ProductDetail = CatalogProduct & {
  imageUrl: string | null;
  images: CatalogProductImage[];
  description: string | null;
  leadTime: string | null;
  storageTemp: string | null;
  shippingWeightKg?: number | null;
  storageBuffer: string | null;
  cloneNumber: string | null;
  purity: string | null;
  molecularWeight: number | null;
  isoelectricPoint: number | null;
  concentration: string | null;
  target: string | null;
  host: string | null;
  applications: string[];
  reactivity: string[];
  speciesReactivity: string | null;
  speciesPredicted: string | null;
  specificity: string | null;
  productUsage: string | null;
  filterTags: string[];
  casNumber: string | null;
  cofaUrl: string | null;
  sdsUrl: string | null;
  pmids: string[];
  variants: CatalogVariant[];
  promotions: PromotionSummary[];
  inventoryAccounts: InventoryAccount[];
  prices: Array<{ kind: string; variantId: string | null; amount: number | null; source: string | null; createdAt: string }>;
  priceBreaks?: Array<{
    id: string; label: string; salesUnit: string | null; baseQuantity: number; costAmount: number | null;
    source: string | null; sourceSheet: string | null;
  }>;
};

export type ProductStats = {
  totalProducts: number;
  listed: number;
  unlisted: number;
  hazardous: number;
  loginOnly?: number;
  missingOriginalPrice: number;
  trash: number;
};

export type ProductList = {
  products: ProductRow[];
  stats: ProductStats;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

export type CatalogBatchAction = 'list' | 'unlist' | 'set_hazardous' | 'clear_hazardous' | 'set_login_only' | 'clear_login_only' | 'set_category' | 'soft_delete' | 'restore';

export type CatalogFilters = {
  search: string;
  brand: string;
  category: string;
  subcategory: string;
  listing: string;
  hazardous: string;
  loginOnly: string;
  pricingMode: string;
  missing: string;
  hasVariants: string;
  sort: string;
};

export type CatalogImportDraft = {
  catalogNumber: string;
  name: string;
  brand: string;
  price?: number;
  originalPrice?: number;
  costPrice?: number;
  costTaxBasis?: 'included' | 'excluded' | null;
  costVatRate?: number | null;
  minimumSalePrice?: number;
  pricingMode?: PricingMode;
  category?: string;
  subcategory?: string;
  type?: string;
  subBrand?: string;
  spec?: string;
  salesUnit?: string;
  shippingWeightKg?: number | null;
  variants: Array<{
    catalogNumber: string;
    spec: string;
    packageType?: CatalogVariant['packageType'];
    salesUnit?: string;
    baseQuantity?: number;
    shippingWeightKg?: number | null;
    price?: number;
    originalPrice?: number;
    costPrice?: number;
    minimumSalePrice?: number;
  }>;
};
