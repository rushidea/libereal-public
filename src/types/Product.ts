import type { ProductDisplayPrice } from '@/lib/product-pricing';
import type { StorefrontPointsBadgeView } from '@/lib/storefront-points-badge';

import type { Pool } from '@/lib/inventory/fulfillment-decision';

export interface ProductVariant extends Partial<Pool> {
  /** A package represented by a separate Product row uses its own productId and no variant id. */
  productId?: string;
  name?: string;
  category?: string | null;
  subcategory?: string | null;
  pricingMode?: string;
  hasProductPromotionalPrice?: boolean;
  catalogReferenceCents?: number | null;
  /** ProductVariant 表主键；有值时加购需写入 cart.variantId 以便计价。 */
  id?: string;
  catalogNumber: string;
  spec: string;
  /** 会员价；方案③下仅正式会员可收到，非正式用户由服务端剥离 */
  price?: number;
  /** 服务端预计算展示价（仅正式会员携带） */
  displayPrice?: ProductDisplayPrice;
  /** 当前规格对应的销售单位 / 包装单位。 */
  salesUnit?: string;
  /** 规格级自有可售库存。 */
  stockQuantity?: number;
  /** 规格级货期；未单独维护时由商品本体提供。 */
  leadTime?: string;
  /** 规格级可售状态。 */
  inStock?: boolean;
  /** 脱敏积分价值标签（仅含前台展示标签与比例，不含成本/毛利）。 */
  pointsBadge?: StorefrontPointsBadgeView | null;
}

export interface ProductAttributeItem {
  id: string;
  key: string;
  label: string;
  value: string;
  unit?: string | null;
  sortOrder?: number;
}

export interface ProductDocumentItem {
  id: string;
  type: string;
  title: string;
  url: string;
  language?: string | null;
  sortOrder?: number;
}

export interface ProductImageItem {
  id?: string;
  url: string;
  application?: string | null;
  applicationRaw?: string | null;
  caption?: string | null;
  kind?: 'validation' | 'packshot' | 'gallery' | string;
  sortOrder?: number;
}

export interface Product extends Partial<Pool> {
  hasProductPromotionalPrice?: boolean;
  catalogReferenceCents?: number | null;
  id: string;
  variantId?: string;
  name: string;
  catalogNumber: string;
  brand: string;
  /** 会员成交价；方案③下仅服务端持有，前端只收 displayPrice */
  price?: number;
  pricingMode?: 'fixed' | 'inquiry';
  category?: string;
  subcategory?: string;
  type?: string;
  spec?: string;
  target?: string;
  aliases?: string;
  host?: string;
  applications?: string[];
  reactivity?: string[];
  description?: string;
  specificity?: string;
  productUsage?: string;
  speciesReactivity?: string;
  speciesPredicted?: string;
  inStock: boolean;
  originalPrice?: number;
  promotionalPrice?: number;
  promotion?: boolean;
  subBrand?: string;
  imageUrl?: string;
  displayImageUrl?: string;
  displayImageApplication?: string | null;
  images?: ProductImageItem[];
  casNumber?: string;
  hazardous?: boolean;
  loginOnly?: boolean;
  variants?: ProductVariant[];
  /** 服务端预计算的展示价（salePrice/strikethroughPrice/showGuestDiscount/hasPrice） */
  displayPrice?: ProductDisplayPrice;
  /** 脱敏积分价值标签（仅含前台展示标签与比例，不含成本/毛利）。 */
  pointsBadge?: StorefrontPointsBadgeView | null;

  /** 货期/交货时间（如 "1-2 周" / "现货" / "4-6 周"）*/
  leadTime?: string;
  /** 当前 price 对应的销售单位，例如瓶、盒、箱。 */
  salesUnit?: string;
  /** 储存温度（如 "-20°C" / "4°C" / "室温" / "-80°C"）*/
  storageTemp?: string;
  /** 储存缓冲液/条件（如 "PBS, pH 7.4" / "50% 甘油, -20°C"）*/
  storageBuffer?: string;
  expiryDate?: string;
  lotNumber?: string;
  /** 克隆号（抗体）/ 目录株号（细胞）*/
  cloneNumber?: string;
  purity?: string;
  /** 分子量（kDa）*/
  molecularWeight?: number;
  isoelectricPoint?: number;
  concentration?: string;
  cofaUrl?: string;
  sdsUrl?: string;
  pmids?: string[];
  attributes?: ProductAttributeItem[];
  documents?: ProductDocumentItem[];
  /** 自有可售数量。旧商品可能尚未开户。*/
  stockQuantity?: number;
}
