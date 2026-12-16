'use client';

import { useState, useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getProductCartKey, useCart } from '@/context/CartContext';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Package, ShoppingCart, Check,
  Tag, AlertTriangle,
} from 'lucide-react';

import SiteFooter from '@/components/SiteFooter';
import {
  ProductAliases, ProductBackgroundSection, ProductCatalogNumber, ProductDocumentLinks, ProductSpecsSection, ProductUsageSection,
} from '@/components/ProductDetailContent';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { Product } from '@/types/Product';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { productCategories } from '@/data/categories';
import { getProductImageAlt, getProductImageUrl } from '@/lib/productImage';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getEffectiveProductPrice } from '@/lib/product-pricing';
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

interface ProductDetailClientProps {
  product: Product;
  variants: Product[];
  related: Product[];
  includesBasePackage?: boolean;
}

/**
 * Smart label fallback: if the variant's spec is informative, prefer it over the suffix-derived label.
 */
function variantLabel(v: Product): string {
  return getVariantOptionCopy(v).title;
}

export default function ProductDetailClient({ product, variants, related, includesBasePackage }: ProductDetailClientProps) {
  const { addItem, addQuickOrderItem, removeItem, isInCart, items } = useCart();
  const router = useRouter();

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [searchQuery, setSearchQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoverL2Open, setHoverL2Open] = useState(false);

  const cat = product.category ?? '';
  const l1Index = productCategories.findIndex((c) => c.name === cat);
  const currentL1 = l1Index !== -1 ? productCategories[l1Index] : null;
  const l2Index = currentL1 ? currentL1.sub.findIndex((s) => s.name === product.subcategory) : -1;
  const currentL2 = currentL1 && l2Index !== -1 ? currentL1.sub[l2Index] : null;
  const l1IndexNav = l1Index !== -1 ? l1Index : null;
  const l2IndexNav = l2Index !== -1 ? l2Index : null;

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
    if (!variant.variantId && variant.catalogNumber !== product.catalogNumber) {
      // Keep the old route's body intact until the server supplies this SKU's
      // price, metadata and JSON-LD. Packaging rows remain on the parent PDP.
      router.replace(productCanonicalPath(variant.catalogNumber, variant.brand));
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

  const handleL1Click = (idx: number) => {
    const category = productCategories[idx];
    setMenuOpen(false);
    setHoverL2Open(false);
    router.push(`/products/catalog?cat=${encodeURIComponent(category.name)}`);
  };

  const handleL2Click = (l1: typeof productCategories[0], l2Idx: number) => {
    const subcategory = l1.sub[l2Idx];
    setMenuOpen(false);
    setHoverL2Open(false);
    router.push(`/products/catalog?cat=${encodeURIComponent(l1.name)}&sub=${encodeURIComponent(subcategory.name)}`);
  };

  const handleL3Click = (child: string) => {
    setMenuOpen(false);
    setHoverL2Open(false);
    if (l1IndexNav === null || l2IndexNav === null) return;
    const l1 = productCategories[l1IndexNav];
    const l2 = l1.sub[l2IndexNav];
    router.push(`/products/catalog?cat=${encodeURIComponent(l1.name)}&sub=${encodeURIComponent(l2.name)}&type=${encodeURIComponent(child)}`);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!document.getElementById('products-nav')?.contains(e.target as Node)) {
        setMenuOpen(false);
        setHoverL2Open(false);
      }
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  useEffect(() => {
    if (!hasVariants) return;
    // 客服气泡会挡住手机端加购区；有页内规格选择时临时隐藏。
    return acquireKnocketSuppression();
  }, [hasVariants]);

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

  const imageUrl = getProductImageUrl(product);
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

  const hasSpecs = Boolean(categorized.specs) || categorized.extraSpecGroups.length > 0;
  const hasUsage = Boolean(categorized.usage) || legacyUsageGroups.length > 0;
  const sectionLinks = (
    detailCopy.profile === 'physical'
      ? [
          { href: '#sec-specs', label: '产品规格', present: hasSpecs },
          { href: '#sec-usage', label: detailCopy.usageNavLabel, present: hasUsage },
          { href: '#sec-storage', label: '储存与运输', present: Boolean(storageGroup) },
          { href: '#sec-background', label: detailCopy.backgroundNavLabel, present: Boolean(categorized.background) },
          { href: '#sec-docs', label: '参考文档', present: documentLinks.length > 0 },
        ]
      : [
          { href: '#sec-usage', label: detailCopy.usageNavLabel, present: hasUsage },
          { href: '#sec-specs', label: '产品规格', present: hasSpecs },
          { href: '#sec-storage', label: '储存与运输', present: Boolean(storageGroup) },
          { href: '#sec-background', label: detailCopy.backgroundNavLabel, present: Boolean(categorized.background) },
          { href: '#sec-docs', label: '参考文档', present: documentLinks.length > 0 },
        ]
  ).filter(({ present }) => present);

  return (
    <>
      <AdaptiveHeader
        showNav={false}
        onSearch={handleSearch}
        showQuickOrder
        showProductNav
        productCategories={productCategories}
        onL1Click={handleL1Click}
        onL2Click={handleL2Click}
        onL3Click={handleL3Click}
        l1Index={l1IndexNav}
        l2Index={l2IndexNav}
        l3Type={product.type && currentL2?.child?.includes(product.type) ? product.type : ''}
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
        hoverL2Open={hoverL2Open}
        onHoverL2OpenChange={setHoverL2Open}
      />

      <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-8">
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1.65fr)_minmax(260px,1fr)] md:grid-rows-[auto_1fr] md:gap-x-6 md:gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
          <section aria-label="核心概览" className={`relative min-w-0 overflow-hidden rounded-2xl p-5 md:col-start-1 md:row-start-1 ${uiSurfaces.panelStrong}`}>
            {imageUrl && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[152px] overflow-hidden md:hidden"
                style={{ maskImage: mobileImageMask, WebkitMaskImage: mobileImageMask }}
              >
                <Image
                  src={imageUrl}
                  alt=""
                  fill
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
                <ProductCatalogNumber key={selectedVariant.catalogNumber} catalogNumber={selectedVariant.catalogNumber} />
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
                  <Image
                    src={imageUrl}
                    alt=""
                    fill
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
                                <span className={`text-xs ${isSelected ? 'text-[var(--brand-color-primary-text)]/90' : uiSurfaces.mutedText}`}>
                                  {subtitle}
                                </span>
                              ) : null}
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

                {/* Price */}
                <div className="mb-4 tabular-nums">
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

                {selectedPromotionViews.length > 0 && (
                  <section aria-label="促销活动" className="mb-4 rounded-xl border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-3 tabular-nums">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-info-text)]">促销活动</h3>
                        <p className="mt-1 text-xs text-[var(--brand-color-text-secondary)]">加入购物车后，系统会实时核对活动条件</p>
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
                            <p className="text-sm font-medium text-[var(--brand-color-text)]">{rule.name}</p>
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
                  </section>
                )}

                {selectedDisplay.isPromo && selectedPromotionViews.length === 0 && (
                  <section
                    aria-label="当前活动"
                    className="mb-4 rounded-xl border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>限时活动价</h3>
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
                {categorized.specs && <ProductSpecsSection group={categorized.specs} id="sec-specs" />}
                {categorized.extraSpecGroups.map((group, index) => (
                  <ProductSpecsSection key={group.name} group={group} id={!categorized.specs && index === 0 ? 'sec-specs' : undefined} />
                ))}
                <ProductUsageSection
                  group={categorized.usage}
                  fallbackGroups={legacyUsageGroups}
                  heading={detailCopy.usageHeading}
                  subtitle={detailCopy.usageSubtitle ?? null}
                />
              </>
            ) : (
              <>
                <ProductUsageSection
                  group={categorized.usage}
                  fallbackGroups={legacyUsageGroups}
                  heading={detailCopy.usageHeading}
                  subtitle={detailCopy.usageSubtitle ?? null}
                />
                {categorized.specs && <ProductSpecsSection group={categorized.specs} id="sec-specs" />}
                {categorized.extraSpecGroups.map((group, index) => (
                  <ProductSpecsSection key={group.name} group={group} id={!categorized.specs && index === 0 ? 'sec-specs' : undefined} />
                ))}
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
                      {getProductImageUrl(p) ? (
                        <Image
                          src={getProductImageUrl(p)!}
                          alt={getProductImageAlt(p)}
                          fill
                          className="object-cover"
                        />
                      ) : (
                        <Package className="w-8 h-8 text-[var(--brand-color-text-secondary)]" />
                      )}
                    </div>
                    <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} mb-1`}>{p.brand}</p>
                    <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.text} line-clamp-2 mb-2 group-hover:text-[var(--brand-color-text-interactive-hover)] transition-colors`}>
                      {p.name}
                    </p>
                    <p className={`text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.text}`}>
                      {(() => {
                        const display = p.displayPrice;
                        return display?.hasPrice ? formatPrice(display.salePrice) : '待报价';
                      })()}
                    </p>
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
    </>
  );
}
