/**
 * 方案③ 服务端展示价辅助模块（仅服务端使用，绝不下发原始价）。
 *
 * 职责：
 * 1. 解析当前请求者是否为"管理员确认的正式会员"（服务端查库，前端拿不到）。
 * 2. 为商品/变体计算展示价 displayPrice，并剥离 price/originalPrice/promotionalPrice 原始价字段。
 *
 * 注意：搜索类接口有 Redis 缓存，缓存内是"无用户态"的原始数据；
 * 用户相关的 displayPrice 必须在 API 路由层（缓存之后）按请求者状态附加。
 */
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasValidPromoPrice } from '@/lib/cart-promotions/matching';
import { optionalCatalogReferenceCents } from '@/lib/promotion-catalog-pricing';
import { isMissingRegistrationStageColumnError } from '@/lib/registration-stage';
import {
  computeBrandDefaultPrice,
  requiresBrandQuoteForProduct,
  type BrandPricingPolicy,
} from '@/lib/supplier-quote-policy';
import {
  getProductDisplayPrice,
  isFormalMemberUser,
  type ProductDisplayPrice,
} from '@/lib/product-pricing';

/** 请求者的正式会员判定（每次请求查一次 DB；无 session 直接 false = 访客） */
export async function resolveIsFormalMember(): Promise<boolean> {
  const session = await auth();
  const userId = session?.user?.id as string | undefined;
  if (!userId) return false;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        approvalStatus: true,
        isNewUser: true,
        isFrozen: true,
        isBlacklisted: true,
        registrationStage: true,
      },
    });
    return isFormalMemberUser(user);
  } catch (error) {
    if (!isMissingRegistrationStageColumnError(error)) {
      throw error;
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        approvalStatus: true,
        isNewUser: true,
        isFrozen: true,
        isBlacklisted: true,
      },
    });
    return isFormalMemberUser(user);
  }
}

export type ProtectedBrandPolicySet = {
  ids: ReadonlySet<string>;
  names: ReadonlySet<string>;
  byId?: ReadonlyMap<string, BrandPricingPolicy>;
  byName?: ReadonlyMap<string, BrandPricingPolicy>;
};

export async function resolveProtectedBrandPolicySet(): Promise<ProtectedBrandPolicySet> {
  if (!prisma.brand?.findMany) {
    return { ids: new Set(), names: new Set(), byId: new Map(), byName: new Map() };
  }
  const rows = await prisma.brand.findMany({
    where: {
      OR: [
        { isActive: false },
        { defaultDiscountRate: { not: null } },
        { supplierQuoteRequiredAbove: { not: null } },
      ],
    },
    select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
  });
  const byId = new Map<string, BrandPricingPolicy>();
  const byName = new Map<string, BrandPricingPolicy>();
  for (const row of rows as Array<{
    id: string;
    name: string;
    isActive?: boolean | null;
    defaultDiscountRate?: number | null;
    supplierQuoteRequiredAbove?: number | null;
  }>) {
    if ('isActive' in row || 'defaultDiscountRate' in row || 'supplierQuoteRequiredAbove' in row) {
      const policy: BrandPricingPolicy = {
        id: row.id,
        name: row.name,
        isActive: row.isActive ?? true,
        defaultDiscountRate: row.defaultDiscountRate ?? null,
        supplierQuoteRequiredAbove: row.supplierQuoteRequiredAbove ?? null,
      };
      if (row.id) byId.set(row.id, policy);
      if (row.name) byName.set(row.name, policy);
    }
  }
  return {
    ids: new Set(rows.map((row) => row.id)),
    names: new Set(rows.map((row) => row.name)),
    byId,
    byName,
  };
}

export function resolveBrandDisplayPolicy(
  product: { brand?: string | null; brandRecordId?: string | null },
  protectedBrands?: ProtectedBrandPolicySet | null,
): BrandPricingPolicy | null {
  if (!protectedBrands) return null;
  if (product.brandRecordId) {
    const byId = protectedBrands.byId?.get(product.brandRecordId);
    if (byId) return byId;
  }
  if (product.brand) {
    const byName = protectedBrands.byName?.get(product.brand);
    if (byName) return byName;
  }
  return null;
}

export function isProtectedBrandProduct(
  product: { brand?: string | null; brandRecordId?: string | null; originalPrice?: number | null; promotionalPrice?: number | null },
  protectedBrands?: ProtectedBrandPolicySet | null,
): boolean {
  if (!protectedBrands) return false;
  const policy = resolveBrandDisplayPolicy(product, protectedBrands);
  if (policy) {
    return requiresBrandQuoteForProduct(policy, product.originalPrice, product.promotionalPrice);
  }
  if (product.brandRecordId) return protectedBrands.ids.has(product.brandRecordId);
  return Boolean(product.brand && protectedBrands.names.has(product.brand));
}

type PriceCarryingFields = {
  price?: number | null;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  brand?: string | null;
  brandRecordId?: string | null;
  pricingMode?: string | null;
};

export type DisplayProduct<T extends PriceCarryingFields> = Omit<
  T,
  'price' | 'originalPrice' | 'promotionalPrice' | 'brandRecordId'
> & { displayPrice: ProductDisplayPrice; hasProductPromotionalPrice?: boolean; catalogReferenceCents?: number };

/** 多规格商品的最低价（复刻原前端卡片逻辑：单规格用其价、多规格取最低） */
function lowestVariantPrice(
  variants: Array<{ price?: number | null; originalPrice?: number | null; promotionalPrice?: number | null; pricingMode?: string | null }>,
  brandPolicy?: BrandPricingPolicy | null,
): number | null | undefined {
  const prices = variants
    .filter((variant) => variant.pricingMode !== 'inquiry'
      && !requiresBrandQuoteForProduct(brandPolicy, variant.originalPrice, variant.promotionalPrice))
    .map((variant) => {
      const brandDefault = brandPolicy?.defaultDiscountRate != null
        ? computeBrandDefaultPrice(variant.originalPrice, brandPolicy.defaultDiscountRate)
        : null;
      const price = Number(brandDefault ?? variant.price);
      const promo = Number(variant.promotionalPrice);
      const hasPrice = Number.isFinite(price) && price > 0;
      const hasPromo = Number.isFinite(promo) && promo > 0;
      if (hasPromo && (!hasPrice || promo < price)) return promo;
      return hasPrice ? price : NaN;
    })
    .filter((price) => Number.isFinite(price) && price > 0);
  return prices.length > 0 ? Math.min(...prices) : undefined;
}

/**
 * 为单个商品计算展示价并剥离原始价字段。
 * 多规格商品按最低变体价计展示价（并清空划线/促销，复刻原前端行为）。
 * 返回值只含 displayPrice + 非价格字段。
 */
export function attachDisplayPrice<
  T extends PriceCarryingFields & { variants?: Array<{ price?: number | null; originalPrice?: number | null; promotionalPrice?: number | null; pricingMode?: string | null }> },
>(product: T, isFormalMember: boolean, protectedBrands?: ProtectedBrandPolicySet | null): DisplayProduct<T> {
  const variants = product.variants;
  const brandPolicy = resolveBrandDisplayPolicy(product, protectedBrands);
  const hasVariants = Array.isArray(variants) && variants.length > 0;
  const variantFloor = hasVariants ? lowestVariantPrice(variants, brandPolicy) : undefined;
  const singleRequiresInquiry = product.pricingMode === 'inquiry' || isProtectedBrandProduct(product, protectedBrands);
  const variantsRequireInquiry = !brandPolicy
    ? isProtectedBrandProduct(product, protectedBrands)
    : variantFloor == null && isProtectedBrandProduct(product, protectedBrands);
  const requiresInquiry = hasVariants
    ? (product.pricingMode === 'inquiry' || variantsRequireInquiry)
    : singleRequiresInquiry;
  const brandDefaultPrice = !hasVariants && !requiresInquiry && brandPolicy?.defaultDiscountRate != null
    ? computeBrandDefaultPrice(product.originalPrice, brandPolicy.defaultDiscountRate)
    : null;
  const effectiveSinglePrice = brandDefaultPrice ?? product.price;
  const effectiveSinglePromo = brandDefaultPrice != null && hasValidPromoPrice(product.promotionalPrice) && product.promotionalPrice! >= brandDefaultPrice
    ? null
    : product.promotionalPrice;
  const priceSource = hasVariants
    ? {
        ...product,
        price: variantFloor ?? (requiresInquiry ? 0 : product.price),
        originalPrice: null,
        promotionalPrice: null,
      }
    : {
        ...product,
        price: effectiveSinglePrice,
        promotionalPrice: effectiveSinglePromo,
      };
  const displayPrice = requiresInquiry
    ? { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false }
    : getProductDisplayPrice(priceSource, { isFormalMember });
  const { price, originalPrice, promotionalPrice, brandRecordId: _brandRecordId, ...rest } = product;
  const baseForCatalogRef = hasValidPromoPrice(priceSource.price) ? priceSource.price : price;
  const catalogReference = !requiresInquiry && displayPrice.hasPrice && hasValidPromoPrice(baseForCatalogRef) && optionalCatalogReferenceCents(originalPrice);
  return {
    ...(rest as Omit<T, 'price' | 'originalPrice' | 'promotionalPrice' | 'brandRecordId'>),
    displayPrice,
    ...(catalogReference ? { catalogReferenceCents: catalogReference } : {}),
    ...(!requiresInquiry && hasValidPromoPrice(promotionalPrice) ? { hasProductPromotionalPrice: true } : {}),
  };
}

/**
 * 批量：为商品列表计算展示价并剥离原始价。
 */
export function attachDisplayPrices<T extends PriceCarryingFields>(
  products: T[],
  isFormalMember: boolean,
  protectedBrands?: ProtectedBrandPolicySet | null,
): DisplayProduct<T>[] {
  return products.map((product) => attachDisplayPrice(product, isFormalMember, protectedBrands));
}

/**
 * 商品 + 嵌套变体的统一清洗：商品算 displayPrice 并剥离原始价；
 * 变体按用户态处理（非正式会员的变体不携带任何价格）。
 * 供搜索 API / 促销页等"商品带变体"的数据源复用。
 */
export function sanitizeProductsWithVariants<
  T extends PriceCarryingFields & {
    variants?: Array<{ id?: string; productId?: string; price?: number | null; originalPrice?: number | null; promotionalPrice?: number | null; pricingMode?: string | null }>;
  },
>(products: T[], isFormalMember: boolean, protectedBrands?: ProtectedBrandPolicySet | null) {
  return attachDisplayPrices(products, isFormalMember, protectedBrands).map((product, index) => {
    if (!product.variants?.length) return product;
    const { variants, ...rest } = product;
    const sourceProduct = products[index];
    const brandPolicy = resolveBrandDisplayPolicy(sourceProduct, protectedBrands);
    const legacyBlanketInquiry = !brandPolicy && isProtectedBrandProduct(sourceProduct, protectedBrands);
    const parentInquiryOnly = sourceProduct.pricingMode === 'inquiry' || legacyBlanketInquiry;
    return {
      ...rest,
      // 变体处理函数会保留非价格字段，这里把类型还原为商品的变体类型
      variants: attachVariantsDisplayPrice(
        variants,
        isFormalMember && !parentInquiryOnly,
        parentInquiryOnly ? null : sourceProduct.promotionalPrice,
        { inquiryOnly: parentInquiryOnly, brandPolicy },
      ) as NonNullable<T['variants']>,
    };
  });
}

/**
 * 变体价格处理（剥离 price/originalPrice/promotionalPrice 全部原始价字段）：
 * - 正式会员：保留 price，并附带 displayPrice（salePrice=price）。
 * - 非正式会员：不携带任何价格字段，displayPrice 缺省（UI 显示"登录查看"）。
 * 注意：变体没有 originalPrice，若按商品逻辑计算访客价会退化为变体销售价（=会员价），
 * 因此非正式会员的变体一律不显示价格。
 */
export function attachVariantsDisplayPrice<
  T extends {
    id?: string;
    productId?: string;
    price?: number | null;
    originalPrice?: number | null;
    promotionalPrice?: number | null;
    pricingMode?: string | null;
  },
>(
  variants: T[],
  isFormalMember: boolean,
  parentPromotionalPrice?: number | null,
  options?: { inquiryOnly?: boolean; brandPolicy?: BrandPricingPolicy | null },
): Array<Omit<T, 'price' | 'originalPrice' | 'promotionalPrice'> & { displayPrice?: ProductDisplayPrice; hasProductPromotionalPrice?: boolean; catalogReferenceCents?: number }> {
  return variants.map((variant) => {
    const { price, originalPrice, promotionalPrice, ...rest } = variant;
    const isInquiryVariant = Boolean(
      options?.inquiryOnly
      || variant.pricingMode === 'inquiry'
      || requiresBrandQuoteForProduct(options?.brandPolicy, originalPrice, promotionalPrice),
    );
    if (isInquiryVariant) {
      return {
        ...rest,
        displayPrice: { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false },
      };
    }
    const independent = variant.productId && !variant.id;
    const promotionalPrices = [promotionalPrice, independent ? undefined : parentPromotionalPrice].filter(hasValidPromoPrice);
    const base = { ...rest, ...(promotionalPrices.length ? { hasProductPromotionalPrice: true } : {}) };
    if (!isFormalMember) {
      return base;
    }
    const catalogReference = optionalCatalogReferenceCents(originalPrice);
    const brandDefaultPrice = options?.brandPolicy?.defaultDiscountRate != null
      ? computeBrandDefaultPrice(originalPrice, options.brandPolicy.defaultDiscountRate)
      : null;
    const effectivePrice = brandDefaultPrice ?? price;
    if (hasValidPromoPrice(effectivePrice)) {
      const salePrice = Math.min(effectivePrice, ...promotionalPrices);
      return {
        ...base,
        price: salePrice,
        ...(catalogReference ? { catalogReferenceCents: catalogReference } : {}),
        displayPrice: { salePrice, showGuestDiscount: false, isPromo: promotionalPrices.length > 0 && salePrice < effectivePrice, hasPrice: true },
      };
    }
    if (hasValidPromoPrice(promotionalPrice)) {
      return {
        ...base,
        price: promotionalPrice,
        ...(catalogReference ? { catalogReferenceCents: catalogReference } : {}),
        displayPrice: {
          salePrice: promotionalPrice,
          strikethroughPrice: hasValidPromoPrice(originalPrice) && originalPrice > promotionalPrice ? originalPrice : undefined,
          showGuestDiscount: false,
          isPromo: true,
          hasPrice: true,
        },
      };
    }
    return base;
  });
}
