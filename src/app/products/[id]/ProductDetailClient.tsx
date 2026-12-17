'use client';

import { useState, useCallback, useEffect, useMemo, useRef, useTransition, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getProductCartKey, useCart } from '@/context/CartContext';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Package, ShoppingCart, Check,
  Tag, AlertTriangle, ZoomIn, X, ChevronLeft, ChevronRight,
} from 'lucide-react';

import SiteFooter from '@/components/SiteFooter';
import {
  ProductAliases, ProductBackgroundSection, ProductCatalogNumber, ProductDocumentLinks, ProductSpecsSection, ProductUsageSection,
} from '@/components/ProductDetailContent';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { Product } from '@/types/Product';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import { buildProductDetailBreadcrumbItems } from '@/lib/product-breadcrumbs';
import ProductImage from '@/components/ProductImage';
import { getProductImageAlt, getProductImageUrl } from '@/lib/productImage';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getEffectiveProductPrice } from '@/lib/product-pricing';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import {
  buildProductLegacyUsageGroups,
  buildProductQuickSpecs,
  buildProductStorageGroup,
  categorizeProductAttributes,
  getProductDetailCopy,
  getProductDocumentLinks,
  getSafeProductDocumentUrl,
} from '@/lib/product-detail-content';
import { getVariantOptionCopy, mergeProductPackageOptions } from '@/lib/product-variants';
import { acquireKnocketSuppression } from '@/lib/suppress-knocket';
import { getCartPromotionQualificationViews } from '@/lib/cart-promotions/detect';
import { isEligibleMainProduct } from '@/lib/cart-promotions/matching';
import { PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import type { AddonRuleConfig } from '@/lib/cart-promotions/types';
import { getProductFulfillmentPresentation } from '@/lib/product-fulfillment';
import { productCanonicalPath } from '@/lib/seo/public-urls';
import { formatPoints } from '@/lib/points';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';

const mobileImageMask = 'linear-gradient(to bottom, #000 0%, #000 56%, rgba(0, 0, 0, 0.35) 82%, transparent 100%)';
const inventoryBadge = { success: uiSurfaces.badgeSuccess, warning: uiSurfaces.badgeWarning, error: uiSurfaces.badgeError };

const PHYSICAL_PRODUCT_CATEGORIES = new Set(['材料合成', '合成材料', '仪器设备']);
const PHYSICAL_PRODUCT_SUBCATEGORY_RE = /耗材|仪器|设备|器皿|移液|容器|手套|冻存|离心管|微孔板|比色皿|载玻片/;
const VALIDATION_IMAGE_CATEGORIES = new Set([
  '一抗', '二抗', 'Western Blot', '抗体偶联试剂盒',
  'ELISA试剂盒', '生化和细胞检测试剂盒', '样本制备和检测试剂盒',
  '检测试剂盒', '蛋白和细胞系', '细胞生物学', '生化试剂',
]);

function getReferenceImagesPresentation(product: Pick<Product, 'category' | 'subcategory' | 'brand'>) {
  const category = product.category ?? '';
  const subcategory = product.subcategory ?? '';
  if (PHYSICAL_PRODUCT_CATEGORIES.has(category) || PHYSICAL_PRODUCT_SUBCATEGORY_RE.test(subcategory)) {
    return {
      heading: '产品图',
      navLabel: '产品图片',
      caption: `产品图由 ${product.brand} 提供，仅供外观及规格参考。`,
    };
  }
  if (VALIDATION_IMAGE_CATEGORIES.has(category)) {
    return {
      heading: '实验验证图',
      navLabel: '实验验证图',
      caption: `参考图由 ${product.brand} 提供，仅供外观及实验效果参考。`,
    };
  }
  return {
    heading: '产品参考图',
    navLabel: '产品参考图',
    caption: `参考图由 ${product.brand} 提供，仅供外观及规格参考。`,
  };
}

interface ProductDetailClientProps {
  product: Product;
  variants: Product[];
  related: Product[];
  referenceImages?: string[];
  includesBasePackage?: boolean;
}

/**
 * Smart label fallback: if the variant's spec is informative, prefer it over the suffix-derived label.
 */
function variantLabel(v: Product): string {
  return getVariantOptionCopy(v).title;
}

export default function ProductDetailClient({
  product,
  variants,
  related,
  referenceImages = [],
  includesBasePackage,
}: ProductDetailClientProps) {
  const { addItem, addQuickOrderItem, removeItem, isInCart, items } = useCart();
  const router = useRouter();
  const [isChangingVariant, startVariantTransition] = useTransition();
  const variantNavigationRef = useRef(false);

  useEffect(() => {
    if (!isChangingVariant) variantNavigationRef.current = false;
  }, [isChangingVariant]);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const packagingVariants = variants.filter((variant) => Boolean(variant.variantId));
  const showBasePackage = includesBasePackage ?? mergeProductPackageOptions(
    { ...product, price: getEffectiveProductPrice(product) },
    packagingVariants.map((variant) => ({
      id: variant.variantId,
      catalogNumber: variant.catalogNumber,
      spec: variant.spec || variantLabel(variant),
      price: getEffectiveProductPrice(variant),
    })),
  ).some((option) => !option.id);
  const allVariants = (packagingVariants.length && !showBasePackage ? packagingVariants : [product, ...variants])
    .filter((variant) => variant.catalogNumber);
  const hasVariants = allVariants.length > 1;

  const [selectedVariant, setSelectedVariant] = useState<Product>(() => {
    if (!packagingVariants.length || showBasePackage) return product;
    return (
      allVariants.find((item) =>
        (item.spec || '').trim() === (product.spec || '').trim()
        && getEffectiveProductPrice(item) === getEffectiveProductPrice(product)
      )
      || allVariants[0]
      || product
    );
  });
  const variantRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedCartKey = getProductCartKey(selectedVariant);
  const selectedOptionIndex = allVariants.findIndex((variant) => getProductCartKey(variant) === selectedCartKey);
  const inCart = isInCart(selectedCartKey);
  // A missing server display price must not borrow another SKU’s price.
  const selectedDisplay =
    selectedVariant.displayPrice ??
    { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false };
  const selectedPrice = selectedDisplay.salePrice;
  const requiresInquiry = (selectedVariant.pricingMode ?? product.pricingMode) === 'inquiry';
  const selectedHasPrice = !requiresInquiry && selectedDisplay.hasPrice;
  const selectedPointsBadge = selectedVariant.pointsBadge ?? product.pointsBadge ?? null;
  const inventory = getProductFulfillmentPresentation(selectedVariant);

  const selectedPromotionViews = useMemo(() => {
    const rules = PROMOTION_RULES.filter((rule): rule is AddonRuleConfig =>
      rule.type === 'addon'
      && getRuleLifecycle(rule) === 'active'
      && isEligibleMainProduct(rule, selectedVariant),
    );
    const cartViews = getCartPromotionQualificationViews(items);
    return rules.map((rule) => ({
      rule,
      view: cartViews.find((view) => view.ruleId === rule.id),
    }));
  }, [items, selectedVariant]);
  const showPromoBadge = selectedDisplay.isPromo || selectedPromotionViews.length > 0;

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  const handleSearch = useCallback((q: string) => {
    setSearchQuery(q);
    if (q.trim()) {
      router.push(`/products?q=${encodeURIComponent(q)}`);
    }
  }, [router]);

  const handleVariantChange = (variant: Product) => {
    if (variantNavigationRef.current) return;
    if (!variant.variantId && variant.catalogNumber !== product.catalogNumber) {
      // Keep the old route's body intact until the server supplies this SKU's
      // price, metadata and JSON-LD. Packaging rows remain on the parent PDP.
      variantNavigationRef.current = true;
      startVariantTransition(() => {
        router.replace(productCanonicalPath(variant.catalogNumber, variant.brand));
      });
      return;
    }
    setSelectedVariant(variant);
  };

  const handleVariantKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let targetIndex: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        targetIndex = (currentIndex + 1) % allVariants.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        targetIndex = (currentIndex - 1 + allVariants.length) % allVariants.length;
        break;
      case 'Home':
        targetIndex = 0;
        break;
      case 'End':
        targetIndex = allVariants.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    handleVariantChange(allVariants[targetIndex]);
    variantRefs.current[targetIndex]?.focus();
  };

  useEffect(() => {
    if (!hasVariants) return;
    // 客服气泡会挡住手机端加购区；有页内规格选择时临时隐藏。
    return acquireKnocketSuppression();
  }, [hasVariants]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightboxIndex(null);
      } else if (event.key === 'ArrowLeft' && referenceImages.length > 1) {
        setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + referenceImages.length) % referenceImages.length));
      } else if (event.key === 'ArrowRight' && referenceImages.length > 1) {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % referenceImages.length));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, referenceImages.length]);

  const handleToggleCart = () => {
    const cartProduct = selectedVariant.variantId ? { ...selectedVariant, id: product.id } : selectedVariant;
    if (requiresInquiry) {
      addQuickOrderItem({
        name: selectedVariant.name, brand: selectedVariant.brand, catalogNumber: selectedVariant.catalogNumber,
        ...(cartProduct.variantId ? { productId: cartProduct.id, variantId: cartProduct.variantId, spec: cartProduct.spec } : {}),
        quantity: 1, unit: selectedVariant.spec || selectedVariant.salesUnit || '件',
      });
      router.push('/inquiry');
      return;
    }
    if (inCart) {
      removeItem(selectedCartKey);
      return;
    }
    // 详情页已展示规格选择，直接加入当前选型，不再弹出规格对话框。
    addItem(cartProduct);
  };

  const bannerProduct = referenceImages.length > 0
    ? { category: product.category, subcategory: product.subcategory }
    : product;
  const imageUrl = getProductImageUrl(bannerProduct);
  const imageCaption = `${product.subcategory || product.category || '产品'} · 品类示意`;
  const brandLabel = [...new Set([product.subBrand, selectedVariant.brand].filter(Boolean))].join(' · ');
  const quickSpecs = buildProductQuickSpecs(product, selectedVariant);
  const detailCopy = getProductDetailCopy(product);
  const categorized = useMemo(() =>
    categorizeProductAttributes(product.attributes, product.description, product),
  [product]);
  const legacyUsageGroups = detailCopy.profile === 'antibody'
    ? (!categorized.usage && !categorized.specs ? buildProductLegacyUsageGroups(product) : [])
    : (!categorized.usage ? buildProductLegacyUsageGroups(product) : []);
  const storageGroup = buildProductStorageGroup(product, categorized.storage, quickSpecs);
  const documentLinks = getProductDocumentLinks(product.documents);
  const cofa = product.cofaUrl && getSafeProductDocumentUrl(product.cofaUrl);
  const sds = product.sdsUrl && getSafeProductDocumentUrl(product.sdsUrl);
  if (cofa) documentLinks.push({ id: 'coa', label: 'CoA 分析证书', href: cofa });
  if (sds) documentLinks.push({ id: 'sds', label: 'SDS 安全数据表', href: sds });

  const referenceImagesPresentation = getReferenceImagesPresentation(product);
  const hasSpecs = Boolean(categorized.specs) || categorized.extraSpecGroups.length > 0;
  const hasUsage = Boolean(categorized.usage) || legacyUsageGroups.length > 0;
  const sectionLinks = (
    detailCopy.profile === 'physical'
      ? [
          { href: '#sec-specs', label: '产品规格', present: hasSpecs },
          { href: '#sec-verify', label: referenceImagesPresentation.navLabel, present: referenceImages.length > 0 },
          { href: '#sec-usage', label: detailCopy.usageNavLabel, present: hasUsage },
          { href: '#sec-storage', label: '储存与运输', present: Boolean(storageGroup) },
          { href: '#sec-background', label: detailCopy.backgroundNavLabel, present: Boolean(categorized.background) },
          { href: '#sec-docs', label: '参考文档', present: documentLinks.length > 0 },
        ]
      : [
          { href: '#sec-usage', label: detailCopy.usageNavLabel, present: hasUsage },
          { href: '#sec-verify', label: referenceImagesPresentation.navLabel, present: referenceImages.length > 0 },
          { href: '#sec-specs', label: '产品规格', present: hasSpecs },
          { href: '#sec-storage', label: '储存与运输', present: Boolean(storageGroup) },
          { href: '#sec-background', label: detailCopy.backgroundNavLabel, present: Boolean(categorized.background) },
          { href: '#sec-docs', label: '参考文档', present: documentLinks.length > 0 },
        ]
  ).filter(({ present }) => present);

  const specsSectionsNode = (
    <>
      {categorized.specs && <ProductSpecsSection group={categorized.specs} id="sec-specs" />}
      {categorized.extraSpecGroups.map((group, index) => (
        <ProductSpecsSection key={group.name} group={group} id={!categorized.specs && index === 0 ? 'sec-specs' : undefined} />
      ))}
    </>
  );

  const usageSectionNode = (
    <ProductUsageSection
      group={categorized.usage}
      fallbackGroups={legacyUsageGroups}
      heading={detailCopy.usageHeading}
      subtitle={detailCopy.usageSubtitle ?? null}
    />
  );

  const referenceImagesNode = referenceImages.length > 0 ? (
    <section id="sec-verify" aria-labelledby="product-verify-heading" className={`scroll-mt-28 rounded-2xl p-5 ${uiSurfaces.panel}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="product-verify-heading" className={`text-base font-medium leading-snug ${uiSurfaces.titleText}`}>{referenceImagesPresentation.heading}</h2>
        {referenceImages.length > 1 && (
          <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>共 {referenceImages.length} 张</span>
        )}
      </div>
      <div className={`grid gap-3 ${referenceImages.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {referenceImages.map((src, idx) => (
          <button
            key={src}
            type="button"
            onClick={() => setLightboxIndex(idx)}
            className={`group flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] p-3 transition-colors hover:border-[var(--brand-color-primary)] ${uiSurfaces.focusRing}`}
            aria-label={`查看大图：${getProductImageAlt(product)} 参考图 ${idx + 1}`}
          >
            <Image
              src={src}
              alt={`${getProductImageAlt(product)} 参考图 ${idx + 1}`}
              width={1200}
              height={900}
              unoptimized
              className={`mx-auto h-auto w-auto max-w-full rounded-lg object-contain ${referenceImages.length === 1 ? 'max-h-[420px]' : 'max-h-[320px]'}`}
            />
            <span className={`mt-2 inline-flex items-center gap-1 text-xs font-medium ${uiSurfaces.textInteractive}`}>
              <ZoomIn aria-hidden="true" className="size-3.5" />
              {referenceImages.length > 1 ? `参考图 ${idx + 1} · 点击查看大图` : '点击查看大图'}
            </span>
          </button>
        ))}
      </div>
      <p className={`mt-2.5 text-xs ${uiSurfaces.textSecondary}`}>
        {referenceImagesPresentation.caption}
      </p>
    </section>
  ) : null;

  const breadcrumbItems = useMemo(
    () => buildProductDetailBreadcrumbItems({
      name: selectedVariant.name,
      category: product.category,
      subcategory: product.subcategory,
      type: product.type,
    }),
    [product.category, product.subcategory, product.type, selectedVariant.name],
  );

  return (
    <>
      <AdaptiveHeader
        showNav
        onSearch={handleSearch}
        showQuickOrder
      />

      <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-8">
        <Breadcrumb items={breadcrumbItems} />
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1.65fr)_minmax(260px,1fr)] md:grid-rows-[auto_1fr] md:gap-x-6 md:gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
          <section aria-label="核心概览" className={`relative min-w-0 overflow-hidden rounded-2xl p-5 md:col-start-1 md:row-start-1 ${uiSurfaces.panelStrong}`}>
            {imageUrl && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[152px] overflow-hidden md:hidden"
                style={{ maskImage: mobileImageMask, WebkitMaskImage: mobileImageMask }}
              >
                <ProductImage
                  product={bannerProduct}
                  alt=""
                  sizes="(max-width: 767px) 100vw, 1px"
                  className="object-cover object-[center_52%] opacity-[0.92] dark:opacity-[0.78] dark:brightness-[0.86] dark:contrast-[1.04]"
                />
              </div>
            )}

            <div className="relative z-10 mb-2.5 flex flex-wrap items-center gap-2 tabular-nums md:hidden">
              <span className={inventoryBadge[inventory.tone]}>
                <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                {inventory.label}
              </span>
              {inventory.detail && (
                <span className={`rounded-full bg-[var(--brand-color-bg-container)]/90 px-2 py-1 text-xs ${uiSurfaces.textSecondary}`}>
                  {inventory.detail}
                </span>
              )}
              {product.hazardous && (
                <span className={uiSurfaces.badgeError}>
                  <AlertTriangle aria-hidden="true" className="size-3" />
                  危险化学品 · 暂不可订购
                </span>
              )}
              {showPromoBadge && <span className={uiSurfaces.badgeInfo}>促销中</span>}
              {imageUrl && (
                <span className={`ml-auto rounded-full border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-container)]/90 px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm md:hidden ${uiSurfaces.textSecondary}`}>
                  {imageCaption}
                </span>
              )}
            </div>

            <div className={`relative z-10 ${imageUrl ? 'pt-[96px] md:pt-0' : 'pt-0'}`}>
              <h1 className={`text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] [overflow-wrap:anywhere] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText} ${uiSurfaces.headingBalance}`}>
                {selectedVariant.name}
              </h1>
              <div className={`mt-1 flex min-w-0 flex-wrap items-center gap-x-3 text-sm ${uiSurfaces.textSecondary}`}>
                <span className="[overflow-wrap:anywhere]">{brandLabel}</span>
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                  <ProductCatalogNumber key={selectedVariant.catalogNumber} catalogNumber={selectedVariant.catalogNumber} />
                  <PriceTraceCode itemKey={`pdp:${selectedVariant.catalogNumber || product.id}`} separator="·" />
                </span>
              </div>
              <ProductAliases aliases={product.aliases} />
              {product.description && (
                <p className={`mt-3 whitespace-pre-line text-[13px] leading-6 [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>
                  {product.description}
                </p>
              )}
            </div>

            {quickSpecs.length > 0 && (
              <dl className="relative z-10 mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 tabular-nums">
                {quickSpecs.map(({ label, value }) => (
                  <div key={label} className="min-w-0 rounded-xl border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3 py-2">
                    <dt className={`text-[11px] ${uiSurfaces.textSecondary}`}>{label}</dt>
                    <dd className={`mt-0.5 text-[13px] font-medium [overflow-wrap:break-word] ${uiSurfaces.text}`}>{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {sectionLinks.length >= 2 && (
              <nav aria-label="详情跳转" className="relative z-10 mt-3 flex flex-wrap gap-2">
                {sectionLinks.map(({ href, label }) => (
                  <a
                    key={href}
                    href={href}
                    className={`inline-flex min-h-11 items-center rounded-full border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3 text-xs font-medium md:min-h-8 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    {label}
                  </a>
                ))}
              </nav>
            )}
          </section>

          <aside
            aria-label="规格与购买"
            className="min-w-0 md:sticky md:top-[calc(var(--site-header-visible-height,0px)+0.5rem)] lg:top-[calc(var(--site-header-visible-height,6.25rem)+0.75rem)] md:col-start-2 md:row-start-1 md:row-span-2 motion-safe:md:transition-[top] motion-safe:md:duration-150"
          >
            <div
              data-product-sidebar-scroll
              className={`overflow-hidden rounded-2xl md:max-h-[calc(100dvh-var(--site-header-visible-height,0px)-1rem)] lg:max-h-[calc(100dvh-var(--site-header-visible-height,6.25rem)-1.5rem)] md:overflow-x-hidden md:overflow-y-auto md:overscroll-contain motion-safe:md:transition-[max-height] motion-safe:md:duration-150 ${uiSurfaces.panelStrong}`}
            >
              <div
                data-product-status-bar
                className="hidden flex-wrap items-center gap-2 border-b border-[var(--brand-color-border)]/70 px-4 py-3 tabular-nums md:flex [@media(max-height:540px)]:py-2"
              >
                <span className={inventoryBadge[inventory.tone]}>
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                  {inventory.label}
                </span>
                {inventory.detail && (
                  <span className={`rounded-full bg-[var(--brand-color-bg-subtle)] px-2 py-1 text-xs ${uiSurfaces.textSecondary}`}>
                    {inventory.detail}
                  </span>
                )}
                {product.hazardous && (
                  <span className={uiSurfaces.badgeError}>
                    <AlertTriangle aria-hidden="true" className="size-3" />
                    危险化学品 · 暂不可订购
                  </span>
                )}
                {showPromoBadge && <span className={uiSurfaces.badgeInfo}>促销中</span>}
              </div>
              {imageUrl && (
                <figure className="relative hidden aspect-[16/9] max-h-[185px] w-full overflow-hidden border-b border-[var(--brand-color-border)]/70 bg-slate-50 md:block dark:bg-slate-800/40 [@media(max-height:540px)]:max-h-[96px]">
                  <ProductImage
                    product={bannerProduct}
                    alt=""
                    sizes="(min-width: 1280px) 400px, (min-width: 768px) 34vw, 1px"
                    className="object-cover object-center"
                  />
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-900/58 via-slate-900/10 to-transparent" />
                  <figcaption className="absolute inset-x-3 bottom-2 text-[11px] font-medium text-white">{imageCaption}</figcaption>
                </figure>
              )}
              <div className="p-5 md:pb-16 lg:pb-5 [@media(max-height:540px)]:p-3.5 [@media(max-height:540px)]:pb-14 lg:[@media(max-height:540px)]:pb-3.5">
                {hasVariants && (
                  <div
                    data-product-variant-panel
                    className="mb-5 rounded-xl border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] p-3"
                  >
                    <h3 id="product-variant-heading" className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] mb-3 ${uiSurfaces.text}`}>选择规格</h3>
                    <div role="radiogroup" aria-labelledby="product-variant-heading" className="flex flex-wrap gap-2">
                      {allVariants.map((v, optionIndex) => {
                        const { title, subtitle } = getVariantOptionCopy(v);
                        const optionKey = getProductCartKey(v);
                        const isSelected = optionIndex === selectedOptionIndex;
                        return (
                          <button
                            key={optionKey}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            tabIndex={isSelected || (selectedOptionIndex === -1 && optionIndex === 0) ? 0 : -1}
                            ref={(element) => { variantRefs.current[optionIndex] = element; }}
                            onClick={() => handleVariantChange(v)}
                            onKeyDown={(event) => handleVariantKeyDown(event, optionIndex)}
                            className={`min-h-11 min-w-0 max-w-full rounded-xl border px-3 py-2 text-sm font-medium tabular-nums [overflow-wrap:anywhere] transition-colors ${uiSurfaces.focusRing} ${
                              isSelected
                                ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                                : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text)] hover:border-[var(--brand-color-primary)]'
                            }`}
                          >
                            <div className="flex flex-col items-center">
                              <span>{title}</span>
                              {subtitle ? (
                                <span className={`inline-flex flex-wrap items-center justify-center gap-x-1 text-xs ${isSelected ? 'text-[var(--brand-color-primary-text)]/90' : uiSurfaces.mutedText}`}>
                                  <span>{subtitle}</span>
                                  <PriceTraceCode
                                    itemKey={`pdp-opt:${v.catalogNumber || optionKey}`}
                                    separator="·"
                                    className={isSelected ? '!text-[var(--brand-color-primary-text)]/75' : ''}
                                  />
                                </span>
                              ) : (
                                <PriceTraceCode
                                  itemKey={`pdp-opt:${v.catalogNumber || optionKey}`}
                                  className={isSelected ? 'mt-0.5 !text-[var(--brand-color-primary-text)]/75' : 'mt-0.5'}
                                />
                              )}
                              <span className="mt-1">
                                {(() => {
                                  // 非正式会员的变体无价格 → "登录查看"
                                  if ((v.pricingMode ?? product.pricingMode) === 'inquiry') return '需询价';
                                  const display = v.displayPrice;
                                  return display ? (display.hasPrice ? formatPrice(display.salePrice) : '待报价') : '登录查看';
                                })()}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className={`mb-1.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[11px] tabular-nums ${uiSurfaces.textSecondary}`}>
                  <span>{selectedVariant.catalogNumber}</span>
                  <PriceTraceCode itemKey={`pdp-card:${selectedVariant.catalogNumber || product.id}`} separator="·" />
                </p>

                {/* Price */}
                <div className="relative isolate -mx-2 mb-4 overflow-hidden rounded-xl px-2 py-1 tabular-nums">
                  <PriceTraceSurface itemKey={`pdp-card:${selectedVariant.catalogNumber || product.id}`} guardTamper />
                  <div className="relative z-10">
                    <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                      {!selectedHasPrice ? (
                        <span className="text-2xl font-medium text-[var(--brand-color-warning-text)]">{requiresInquiry ? '需询价' : '待报价'}</span>
                      ) : (
                        <>
                          <span className={`text-2xl font-medium ${selectedDisplay.showGuestDiscount || selectedVariant.promotion ? uiSurfaces.textInteractive : uiSurfaces.titleText}`}>
                            {formatPrice(selectedPrice)}
                          </span>
                          {selectedDisplay.strikethroughPrice ? (
                            <span className="text-sm text-[var(--brand-color-text-secondary)] line-through">
                              {formatPrice(selectedDisplay.strikethroughPrice)}
                            </span>
                          ) : null}
                          {selectedVariant.salesUnit ? <span className="text-xs text-[var(--brand-color-text-secondary)]">/{selectedVariant.salesUnit}</span> : null}
                        </>
                      )}
                    </div>
                    {selectedHasPrice && selectedDisplay.strikethroughPrice && selectedDisplay.strikethroughPrice > selectedPrice ? (
                      <p className="text-xs text-[var(--brand-color-text-secondary)]">
                        节省 {formatPrice(selectedDisplay.strikethroughPrice - selectedPrice)}
                      </p>
                    ) : null}
                    {selectedPointsBadge && (
                      <div
                        data-testid="product-points-badge"
                        className={`mt-2.5 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border px-3 py-1 text-xs font-medium tabular-nums ${POINTS_BADGE_TONE_CLASSES[selectedPointsBadge.badgeGroup]}`}
                      >
                        <span>{selectedPointsBadge.badgeLabel}</span>
                        {selectedPointsBadge.maxRedemptionCapPct > 0 && (
                          <span>最高抵扣{selectedPointsBadge.maxRedemptionCapPct}%</span>
                        )}
                        {selectedPointsBadge.estimatedRebatePoints > 0 && (
                          <span>预计获得 {formatPoints(selectedPointsBadge.estimatedRebatePoints)} Green Point</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {selectedPromotionViews.length > 0 && (
                  <section aria-label="促销活动" className="relative isolate mb-4 overflow-hidden rounded-xl border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-3 tabular-nums">
                    <PriceTraceSurface itemKey={`pdp-promo:${selectedVariant.catalogNumber || product.id}`} />
                    <div className="relative z-10">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-info-text)]">促销活动</h3>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--brand-color-text-secondary)]">
                            <span>加入购物车后，系统会实时核对活动条件</span>
                            <PriceTraceCode itemKey={`pdp-promo:${selectedVariant.catalogNumber || product.id}`} separator="·" />
                          </p>
                        </div>
                        <Tag className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-color-info-text)]" />
                      </div>
                      <div className="mt-3 space-y-3">
                        {selectedPromotionViews.map(({ rule, view }) => {
                          const qualification = view?.qualification;
                          const currentQuantity = qualification?.currentQuantity ?? 0;
                          const thresholdQuantity = qualification?.thresholdQuantity ?? rule.minQuantity;
                          const remainingQuantity = Math.max(0, thresholdQuantity - currentQuantity);
                          const progress = qualification?.progressPercent ?? 0;
                          const message = currentQuantity >= thresholdQuantity
                            ? qualification && qualification.remainingQuota > 0
                              ? `当前购物车已满足 ${currentQuantity}/${thresholdQuantity} 件，可选择付费加购商品`
                              : '本次活动加购额度已用完'
                            : currentQuantity > 0
                              ? `当前购物车已计入 ${currentQuantity}/${thresholdQuantity} 件 · 还差 ${remainingQuantity} 件`
                              : `再加入 ${thresholdQuantity} 件，满足活动条件后可选择付费加购商品`;
                          return (
                            <div key={rule.id}>
                              <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium text-[var(--brand-color-text)]">
                                <span>{rule.name}</span>
                                <PriceTraceCode itemKey={`pdp-promo-rule:${rule.id}`} separator="·" />
                              </p>
                              <p className="mt-1 text-xs leading-5 text-[var(--brand-color-text-secondary)]">{rule.description}</p>
                              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--brand-color-bg-container)]" role="progressbar" aria-label={`${rule.name}活动进度`} aria-valuemin={0} aria-valuemax={thresholdQuantity} aria-valuenow={Math.min(currentQuantity, thresholdQuantity)}>
                                <div className="h-full rounded-full bg-[var(--brand-color-primary)] motion-safe:transition-[width]" style={{ width: `${progress}%` }} />
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[var(--brand-color-text-secondary)]">
                                <span>{message}</span>
                                <span className="shrink-0 font-medium">付费加购价 {formatPrice(rule.addonPrice)}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                )}

                {selectedDisplay.isPromo && selectedPromotionViews.length === 0 && (
                  <section
                    aria-label="当前活动"
                    className="relative isolate mb-4 overflow-hidden rounded-xl border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] p-3.5"
                  >
                    <PriceTraceSurface itemKey={`pdp-promo-single:${selectedVariant.catalogNumber || product.id}`} />
                    <div className="relative z-10">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className={`flex flex-wrap items-center gap-x-1.5 text-sm font-medium ${uiSurfaces.titleText}`}>
                          <span>限时活动价</span>
                          <PriceTraceCode itemKey={`pdp-promo-single:${selectedVariant.catalogNumber || product.id}`} separator="·" />
                        </h3>
                        <Link
                          href="/promotions"
                          className={`shrink-0 text-xs font-medium hover:underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                        >
                          查看活动专区 <span aria-hidden="true">→</span>
                        </Link>
                      </div>
                      <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
                        当前展示价已含单品促销优惠，加入购物车直接按此价结算。
                      </p>
                    </div>
                  </section>
                )}

                {/* Add to cart */}
                <button
                  onClick={handleToggleCart}
                  disabled={Boolean(selectedVariant.hazardous || (!requiresInquiry && !selectedVariant.inStock))}
                  className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${uiSurfaces.focusRing} ${
                    inCart && !requiresInquiry
                      ? 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
                      : 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] enabled:hover:bg-[var(--brand-color-primary-hover)]'
                  }`}
                >
                  {selectedVariant.hazardous ? (
                    <><AlertTriangle className="w-5 h-5" /> 危险化学品暂不可订购</>
                  ) : requiresInquiry ? (
                    <><Package className="w-5 h-5" /> 提交询价</>
                  ) : inCart ? (
                    <><Check className="w-5 h-5" /> {selectedHasPrice ? '已加入购物车' : '已加入询价清单'}</>
                  ) : (
                    <><ShoppingCart className="w-5 h-5" /> {!selectedHasPrice ? '加入询价清单' : selectedVariant.inStock ? '加入购物车' : '缺货'}</>
                  )}
                </button>

                {inCart && !requiresInquiry && (
                  <button
                    onClick={() => router.push('/cart')}
                    className={`mt-2 min-h-11 w-full rounded-xl border border-[var(--brand-color-border-secondary)] px-3 py-2.5 text-[13px] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:bg-[var(--brand-color-bg-subtle)] ${uiSurfaces.focusRing}`}
                  >
                    查看购物车 →
                  </button>
                )}
              </div>
            </div>
          </aside>

          <div className="min-w-0 space-y-4 md:col-start-1 md:row-start-2">
            {detailCopy.profile === 'physical' ? (
              <>
                {specsSectionsNode}
                {referenceImagesNode}
                {usageSectionNode}
              </>
            ) : (
              <>
                {usageSectionNode}
                {referenceImagesNode}
                {specsSectionsNode}
              </>
            )}
            {storageGroup && <ProductSpecsSection group={storageGroup} id="sec-storage" />}
            {categorized.background && <ProductBackgroundSection key={product.id} group={categorized.background} />}

            {product.pmids && product.pmids.length > 0 && (
              <section className={`rounded-2xl p-5 ${uiSurfaces.panel}`}>
                <h2 className={`mb-2 text-sm font-medium ${uiSurfaces.titleText}`}>引用文献</h2>
                <div className="flex flex-wrap gap-2 tabular-nums">
                  {product.pmids.map((pmid) => (
                    <a
                      key={pmid}
                      href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex min-h-11 items-center rounded-lg border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-2.5 text-xs md:min-h-8 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      PMID: {pmid}
                    </a>
                  ))}
                </div>
              </section>
            )}

            {product.hazardous && (
              <section className="rounded-2xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-5 text-[var(--brand-color-error-text)]">
                <h2 className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <AlertTriangle aria-hidden="true" className="size-4" />
                  危险化学品安全提示
                </h2>
                <ul className="list-disc space-y-1 pl-5 text-xs">
                  <li>请在通风良好的环境下操作</li>
                  <li>佩戴防护手套、护目镜和实验服</li>
                  <li>远离火源和热源，避免阳光直射</li>
                  <li>详情请参阅产品安全数据表</li>
                </ul>
              </section>
            )}

            {documentLinks.length > 0 && (
              <section id="sec-docs" aria-labelledby="technical-documents-heading" className={`scroll-mt-28 rounded-2xl p-5 ${uiSurfaces.panel}`}>
                <h2 id="technical-documents-heading" className={`mb-3 text-base font-medium leading-snug ${uiSurfaces.titleText}`}>参考文档</h2>
                <div className="flex flex-wrap gap-2">
                  <ProductDocumentLinks links={documentLinks} variant="inline" />
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Related products */}
        {related.length > 0 && (
          <div className="mt-12">
            <h2 className="text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] text-[var(--brand-color-text)] mb-5">同类产品推荐</h2>
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
              {related.map((p: Product) => (
                <Link key={p.id} href={`/products/${encodeURIComponent(p.catalogNumber)}?brand=${encodeURIComponent(p.brand)}`} className="group">
                  <div className={`rounded-[var(--brand-border-radius-lg)] p-4 transition-all hover:-translate-y-0.5 hover:shadow-[var(--shadow-panel)] ${uiSurfaces.panel}`}>
                    <div className="relative mb-3 flex h-20 w-full items-center justify-center overflow-hidden rounded-xl border border-white/50 bg-white/60 backdrop-blur-sm dark:border-slate-300/70 dark:bg-slate-100/58">
                      <ProductImage
                        product={p}
                        alt={getProductImageAlt(p)}
                        className="object-cover"
                        fallback={<Package className="w-8 h-8 text-[var(--brand-color-text-secondary)]" />}
                      />
                    </div>
                    <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} mb-1`}>{p.brand}</p>
                    <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.text} line-clamp-2 mb-1 group-hover:text-[var(--brand-color-text-interactive-hover)] transition-colors`}>
                      {p.name}
                    </p>
                    <p className={`mb-2 flex flex-wrap items-center gap-x-1.5 font-mono text-[11px] ${uiSurfaces.textSecondary}`}>
                      <span>{p.catalogNumber}</span>
                      <PriceTraceCode itemKey={`related:${p.catalogNumber || p.id}`} separator="·" />
                    </p>
                    <div className="relative isolate -mx-1 -my-0.5 overflow-hidden rounded px-1 py-0.5">
                      <PriceTraceSurface itemKey={`related:${p.catalogNumber || p.id}`} />
                      <p className={`relative z-10 text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.text}`}>
                        {(() => {
                          const display = p.displayPrice;
                          return display?.hasPrice ? formatPrice(display.salePrice) : '待报价';
                        })()}
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
      </div>

      <SiteFooter />
      <MobileBottomNav />

      {lightboxIndex !== null && referenceImages[lightboxIndex] ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${product.name} 参考图预览`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-5xl flex-col items-center rounded-2xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-modal)] p-3 sm:p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              className="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/80 text-white transition hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="关闭大图"
            >
              <X className="h-4 w-4" />
            </button>

            {referenceImages.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((prev) =>
                      prev === null ? null : (prev - 1 + referenceImages.length) % referenceImages.length,
                    )
                  }
                  className="absolute left-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/75 text-white transition hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  aria-label="上一张参考图"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % referenceImages.length))
                  }
                  className="absolute right-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/75 text-white transition hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  aria-label="下一张参考图"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            ) : null}

            <Image
              src={referenceImages[lightboxIndex]}
              alt={`${getProductImageAlt(product)} 参考图 ${lightboxIndex + 1}`}
              width={1200}
              height={900}
              unoptimized
              className="max-h-[78vh] h-auto w-auto max-w-full rounded-lg object-contain"
            />
            <div className={`mt-2.5 flex items-center gap-3 text-xs ${uiSurfaces.textSecondary}`}>
              <span className={`font-medium ${uiSurfaces.titleText}`}>{product.name}</span>
              <span>
                {referenceImages.length > 1
                  ? `${lightboxIndex + 1} / ${referenceImages.length}`
                  : `${product.brand} 参考图`}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
