'use client';

import { useState, useCallback, useEffect, useId, useMemo, useRef, useTransition, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getProductCartKey, useCart } from '@/context/CartContext';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Package, ShoppingCart, Check, Minus, Plus,
  Tag, AlertTriangle, ZoomIn, X, ChevronLeft, ChevronRight, MessageCircle,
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
import { Modal } from '@/components/ui';
import {
  canonicalProductImageAssetKey,
  formatApplicationImageBadgeLabel,
  selectInitialGalleryApplication,
} from '@/lib/product-application-images';
import { normalizeApplicationToken } from '@/lib/product-facet-profiles';
import type { ProductReferenceImage } from '@/lib/product-reference-images';
import { getProductImageAlt, getProductImageUrl, isValidProductImageUrl } from '@/lib/productImage';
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
import { getVariantOptionCopy, isSameNormalizedSpec, mergeProductPackageOptions, resolveProductDisplaySpec, sortProductVariants } from '@/lib/product-variants';
import { acquireSupportWidgetSuppression } from '@/lib/suppress-support-widget';
import { HAZARDOUS_UNORDERABLE_MESSAGE, openSupportConsultation } from '@/lib/open-support-chat';
import { getCartPromotionQualificationViews } from '@/lib/cart-promotions/detect';
import { isEligibleMainProduct } from '@/lib/cart-promotions/matching';
import { PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import type { AddonRuleConfig } from '@/lib/cart-promotions/types';
import { getProductFulfillmentPresentation } from '@/lib/product-fulfillment';
import { productCanonicalPath } from '@/lib/seo/public-urls';
import type { ProductDiscontinuedNotice } from '@/lib/product-discontinued';
import { formatPoints } from '@/lib/points';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';

const inventoryBadge = { success: uiSurfaces.badgeSuccess, warning: uiSurfaces.badgeWarning, error: uiSurfaces.badgeError };
const inventoryInlineTone = {
  success: 'text-[var(--brand-color-success-text)]',
  warning: 'text-[var(--brand-color-warning-text)]',
  error: 'text-[var(--brand-color-error-text)]',
};

const GENERIC_FALLBACK_IMAGE_RE = /\/general\.(?:webp|png|jpe?g|gif|svg)$/i;

type NormalizedOfficialImage = {
  url: string;
  application: string | null;
  caption: string | null;
};

function isOfficialProductImageUrl(url?: string | null): url is string {
  if (!isValidProductImageUrl(url)) return false;
  const clean = url.trim().split('?')[0]?.split('#')[0] ?? '';
  return !GENERIC_FALLBACK_IMAGE_RE.test(clean);
}

const PHYSICAL_PRODUCT_CATEGORIES = new Set(['材料合成', '合成材料', '仪器设备']);
const PHYSICAL_PRODUCT_SUBCATEGORY_RE = /耗材|仪器|设备|器皿|移液|容器|手套|冻存|离心管|微孔板|比色皿|载玻片/;
const VALIDATION_ONLY_CATEGORIES = new Set(['一抗', '二抗', 'Western Blot']);
const CHEMICAL_STRUCTURE_IMAGE_RE = /\/structures\//i;
const PRODUCT_REF_PACKAGING_COPY = '产品参考图，外包装可能随着厂家更新而有所不同';
const CHEMICAL_STRUCTURE_COPY = '化学结构式参考图，仅供分子结构参考';

function isChemicalStructureImageUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.trim().split('?')[0]?.split('#')[0] ?? '';
  return CHEMICAL_STRUCTURE_IMAGE_RE.test(clean);
}

function getReferenceImagesPresentation(
  product: Pick<Product, 'category' | 'subcategory' | 'brand'>,
  options: { hasValidationImages: boolean; allStructureImages: boolean },
) {
  const category = product.category ?? '';
  const subcategory = product.subcategory ?? '';
  if (PHYSICAL_PRODUCT_CATEGORIES.has(category) || PHYSICAL_PRODUCT_SUBCATEGORY_RE.test(subcategory)) {
    return {
      heading: '产品图',
      navLabel: '产品图片',
      caption: options.allStructureImages ? `${CHEMICAL_STRUCTURE_COPY}。` : `${PRODUCT_REF_PACKAGING_COPY}。`,
    };
  }
  if (options.hasValidationImages || VALIDATION_ONLY_CATEGORIES.has(category)) {
    return {
      heading: '实验验证图',
      navLabel: '实验验证图',
      caption: `${product.brand}实验验证参考图，仅供实验效果参考。`,
    };
  }
  return {
    heading: '产品参考图',
    navLabel: '产品参考图',
    caption: options.allStructureImages ? `${CHEMICAL_STRUCTURE_COPY}。` : `${PRODUCT_REF_PACKAGING_COPY}。`,
  };
}

interface ProductDetailClientProps {
  product: Product;
  variants: Product[];
  related: Product[];
  referenceImages?: ProductReferenceImage[] | string[];
  initialApplication?: string;
  includesBasePackage?: boolean;
  discontinuedNotice?: ProductDiscontinuedNotice;
}

function ProductReferenceGallery({ product, referenceImages, initialApplication, presentation }: {
  product: Product;
  referenceImages: ProductReferenceImage[] | string[];
  initialApplication?: string;
  presentation: ReturnType<typeof getReferenceImagesPresentation>;
}) {
  const images = referenceImages.map((image) => typeof image === 'string'
    ? { url: image, application: null, caption: null }
    : { ...image, application: normalizeApplicationToken(image.application ?? '') });
  const applications = [...new Set(images.flatMap(({ application }) => application ? [application] : []))];
  const showTabs = applications.length > 1;
  const [selectedApplication, setSelectedApplication] = useState(() => (
    showTabs ? selectInitialGalleryApplication(applications, initialApplication) : null
  ));
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const tabPanelId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabs = [null, ...applications];
  const activeApplication = showTabs && tabs.includes(selectedApplication) ? selectedApplication : null;
  const filteredImages = activeApplication ? images.filter(({ application }) => application === activeApplication) : images;
  const imageCount = filteredImages.length;
  const lightboxImage = lightboxIndex === null ? undefined : filteredImages[lightboxIndex];
  const lightboxOpen = Boolean(lightboxImage);
  const imageAlt = getProductImageAlt(product);

  const moveLightbox = useCallback((step: number) => {
    setLightboxIndex((index) => index === null ? null : (index + step + imageCount) % imageCount);
  }, [imageCount]);

  useEffect(() => {
    if (!lightboxOpen || imageCount < 2) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      moveLightbox(event.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, imageCount, moveLightbox]);

  function selectTab(application: string | null) {
    setSelectedApplication(application);
    setLightboxIndex(null);
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    const lastTab = tabs.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = index === 0 ? lastTab : index - 1; break;
      case 'ArrowRight': next = index === lastTab ? 0 : index + 1; break;
      case 'Home': next = 0; break;
      case 'End': next = lastTab; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabs[next]);
    tabRefs.current[next]?.focus();
  }

  const lightboxButtonClass = `min-h-[44px] min-w-[44px] px-0! ${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing}`;

  return (
    <section id="sec-verify" aria-labelledby="product-verify-heading" className={`scroll-mt-28 rounded-brand-lg p-5 ${uiSurfaces.panel}`}>
      <h2 id="product-verify-heading" className={`mb-3 text-[length:var(--type-section-mobile)] font-medium leading-snug ${uiSurfaces.titleText}`}>
        {presentation.heading}
      </h2>
      {showTabs && (
        <div role="tablist" aria-label="图片应用" className="mb-3 flex flex-wrap gap-1.5">
          {tabs.map((application, index) => {
            const selected = application === activeApplication;
            return (
              <button
                key={application ?? ''}
                ref={(node) => { tabRefs.current[index] = node; }}
                id={`${tabPanelId}-${index}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={tabPanelId}
                tabIndex={selected ? 0 : -1}
                className={`min-h-[44px] max-w-full break-words font-medium md:min-h-9! ${selected ? uiSurfaces.buttonSecondary : uiSurfaces.buttonGhost} ${uiSurfaces.focusRing}`}
                onClick={() => selectTab(application)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {application ? formatApplicationImageBadgeLabel(application) : '全部'}
              </button>
            );
          })}
        </div>
      )}
      <div
        id={showTabs ? tabPanelId : undefined}
        role={showTabs ? 'tabpanel' : undefined}
        aria-labelledby={showTabs ? `${tabPanelId}-${tabs.indexOf(activeApplication)}` : undefined}
        className={`grid gap-3 ${imageCount > 1 ? 'sm:grid-cols-2' : ''}`}
      >
        {filteredImages.map(({ url, application, caption }, index) => {
          const label = application ? formatApplicationImageBadgeLabel(application) : null;
          const alt = caption?.trim() || `${imageAlt} ${label ?? '参考图'} ${index + 1}`;
          return (
            <button
              key={url}
              type="button"
              onClick={() => setLightboxIndex(index)}
              className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center overflow-hidden rounded-brand border p-3 transition-colors hover:border-[var(--brand-color-primary)] ${uiSurfaces.border} ${uiSurfaces.bgLayout} ${uiSurfaces.focusRing}`}
              aria-label={`查看大图：${alt}`}
            >
              <Image
                src={url}
                alt={alt}
                width={1200}
                height={900}
                unoptimized
                className={`mx-auto h-auto w-auto max-w-full rounded-lg object-contain ${imageCount === 1 ? 'max-h-[420px]' : 'max-h-[320px]'}`}
              />
              <span className={`mt-2 flex max-w-full flex-wrap items-center justify-center gap-x-2 break-words text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                {label && <span className={`min-w-0 font-medium ${uiSurfaces.titleText}`}>{label}</span>}
                <span className={`inline-flex items-center gap-1 ${uiSurfaces.textInteractive}`}>
                  <ZoomIn aria-hidden="true" className="size-3.5" /> 点击查看大图
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className={`mt-2.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
        {presentation.caption}
      </p>

      {lightboxImage && lightboxIndex !== null && (
        <Modal open ariaLabel={`${product.name} 参考图预览`} onClose={() => setLightboxIndex(null)} className="max-w-5xl!">
          <div className="mb-3 flex items-center justify-end gap-2">
            {imageCount > 1 && (
              <>
                <button type="button" onClick={() => moveLightbox(-1)} className={lightboxButtonClass} aria-label="上一张参考图">
                  <ChevronLeft aria-hidden="true" className="size-5" />
                </button>
                <span aria-live="polite" className={`text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                  {lightboxIndex + 1} / {imageCount}
                </span>
                <button type="button" onClick={() => moveLightbox(1)} className={lightboxButtonClass} aria-label="下一张参考图">
                  <ChevronRight aria-hidden="true" className="size-5" />
                </button>
              </>
            )}
            <button type="button" onClick={() => setLightboxIndex(null)} className={lightboxButtonClass} aria-label="关闭大图" data-modal-initial-focus>
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <Image
            src={lightboxImage.url}
            alt={lightboxImage.caption?.trim() || `${imageAlt} 参考图 ${lightboxIndex + 1}`}
            width={1200}
            height={900}
            unoptimized
            className="mx-auto h-auto max-h-[70dvh] w-auto max-w-full rounded-lg object-contain"
          />
          {(lightboxImage.application || lightboxImage.caption) && (
            <div className="mt-3 space-y-2">
              {lightboxImage.application && (
                <span className={`${uiSurfaces.badge} max-w-full whitespace-normal break-words font-medium`}>
                  {formatApplicationImageBadgeLabel(lightboxImage.application)}
                </span>
              )}
              {lightboxImage.caption && <p className={`whitespace-pre-wrap break-words ${uiSurfaces.text}`}>{lightboxImage.caption}</p>}
            </div>
          )}
        </Modal>
      )}
    </section>
  );
}

/**
 * Smart label fallback: if the variant's spec is informative, prefer it over the suffix-derived label.
 */
function variantLabel(v: Product): string {
  return getVariantOptionCopy(v).title;
}

function PlanBHeroThumbnail({
  image,
  brand,
  productName,
  onOpen,
  onError,
}: {
  image: NormalizedOfficialImage;
  brand: string;
  productName: string;
  onOpen: () => void;
  onError: () => void;
}) {
  const isExternal = image.url.startsWith('http://') || image.url.startsWith('https://');
  const appLabel = image.application ? formatApplicationImageBadgeLabel(image.application) : null;
  const referenceTitle = `${brand}实验验证参考图`;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`放大查看 ${productName} 实验验证参考图`}
      className={`block min-h-[44px] w-36 shrink-0 overflow-hidden rounded-brand border border-[var(--brand-color-border-secondary)] bg-white text-left transition-colors hover:border-[var(--brand-color-primary)] sm:w-40 dark:bg-white/95 ${uiSurfaces.focusRing}`}
    >
      <div className="relative aspect-[4/3] w-full p-1.5">
        <Image
          src={image.url}
          alt={image.caption?.trim() || `${brand} ${productName} 实验验证参考图`}
          fill
          sizes="(min-width: 640px) 160px, 144px"
          unoptimized={isExternal}
          className="object-contain object-center"
          onError={onError}
        />
      </div>
      <span
        className={`flex items-center justify-center gap-1 border-t border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-2 py-1 text-center text-[11px] font-medium ${uiSurfaces.textInteractive}`}
      >
        <ZoomIn aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate" title={referenceTitle}>
          {appLabel ? `${appLabel} 实验验证参考图` : referenceTitle}
        </span>
      </span>
    </button>
  );
}

export default function ProductDetailClient({
  product,
  variants,
  related,
  referenceImages = [],
  initialApplication,
  includesBasePackage,
  discontinuedNotice,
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
  const [heroLightboxOpen, setHeroLightboxOpen] = useState(false);
  const [brokenPlanBHeroUrl, setBrokenPlanBHeroUrl] = useState<string | null>(null);
  const [purchaseQuantity, setPurchaseQuantity] = useState(1);
  const [planASelectedApp, setPlanASelectedApp] = useState<string | null>(null);
  const [planAActiveUrl, setPlanAActiveUrl] = useState<string | null>(null);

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
  const allVariants = sortProductVariants(
    (packagingVariants.length && !showBasePackage ? packagingVariants : [product, ...variants])
      .filter((variant) => variant.catalogNumber),
    product.brand,
  );
  const hasVariants = allVariants.length > 1;
  const variantOptions = allVariants.map((variant) => ({
    variant,
    copy: getVariantOptionCopy(variant),
    optionKey: getProductCartKey(variant),
  }));
  const hasLongVariantCopy = variantOptions.some(
    ({ copy }) => copy.title.length > 10 || (copy.subtitle?.length ?? 0) > 8,
  );
  const variantGridClass =
    variantOptions.length === 2 || variantOptions.length === 4 || hasLongVariantCopy
      ? 'grid-cols-2'
      : 'grid-cols-2 @[276px]:grid-cols-3';

  const [selectedVariant, setSelectedVariant] = useState<Product>(() => {
    if (!packagingVariants.length || showBasePackage) return product;
    return (
      allVariants.find((item) =>
        isSameNormalizedSpec(item.spec, product.spec)
        && getEffectiveProductPrice(item) === getEffectiveProductPrice(product)
      )
      || allVariants.find((item) => isSameNormalizedSpec(item.spec, product.spec))
      || allVariants.find((item) => item.displayPrice?.hasPrice)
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
  const requiresInquiry = !selectedVariant.hazardous && (selectedVariant.pricingMode ?? product.pricingMode) === 'inquiry';
  const selectedHasPrice = !selectedVariant.hazardous && !requiresInquiry && selectedDisplay.hasPrice;
  const selectedPointsBadge = selectedVariant.hazardous ? null : (selectedVariant.pointsBadge ?? product.pointsBadge ?? null);
  const resolvedDisplaySpec = resolveProductDisplaySpec(selectedVariant);
  const inventory = getProductFulfillmentPresentation(selectedVariant);

  const selectedPromotionViews = useMemo(() => {
    if (selectedVariant.hazardous) return [];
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
  const showPromoBadge = !selectedVariant.hazardous && (selectedDisplay.isPromo || selectedPromotionViews.length > 0);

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
    setPurchaseQuantity(1);
  };

  const stepPurchaseQuantity = (delta: number) => {
    setPurchaseQuantity((prev) => Math.min(999, Math.max(1, prev + delta)));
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
    if (!hasVariants || selectedVariant.hazardous) return;
    // 客服气泡会挡住手机端加购区；有页内规格选择时临时隐藏。
    return acquireSupportWidgetSuppression();
  }, [hasVariants, selectedVariant.hazardous]);

  const handleToggleCart = () => {
    if (selectedVariant.hazardous) {
      openSupportConsultation(() => router.push('/support'));
      return;
    }
    const cartProduct = selectedVariant.variantId ? { ...selectedVariant, id: product.id } : selectedVariant;
    if (requiresInquiry) {
      addQuickOrderItem({
        name: selectedVariant.name, brand: selectedVariant.brand, catalogNumber: selectedVariant.catalogNumber,
        ...(cartProduct.variantId ? { productId: cartProduct.id, variantId: cartProduct.variantId, spec: resolvedDisplaySpec || cartProduct.spec } : {}),
        quantity: purchaseQuantity, unit: resolvedDisplaySpec || selectedVariant.salesUnit || '件',
      });
      router.push('/inquiry');
      return;
    }
    if (inCart) {
      removeItem(selectedCartKey);
      return;
    }
    // 详情页已展示规格选择，直接加入当前选型，不再弹出规格对话框。
    if (purchaseQuantity > 1) {
      addItem(cartProduct, purchaseQuantity);
      return;
    }
    addItem(cartProduct);
  };

  const handleAddToInquiry = () => {
    if (selectedVariant.hazardous || discontinuedNotice?.isDiscontinued) return;
    const cartProduct = selectedVariant.variantId ? { ...selectedVariant, id: product.id } : selectedVariant;
    addQuickOrderItem({
      name: selectedVariant.name,
      brand: selectedVariant.brand,
      catalogNumber: selectedVariant.catalogNumber,
      ...(cartProduct.variantId ? { productId: cartProduct.id, variantId: cartProduct.variantId, spec: resolvedDisplaySpec || cartProduct.spec } : {}),
      quantity: purchaseQuantity,
      unit: resolvedDisplaySpec || selectedVariant.salesUnit || '件',
    });
    router.push('/inquiry');
  };

  const showInquirySecondaryButton =
    !discontinuedNotice?.isDiscontinued
    && !selectedVariant.hazardous
    && !requiresInquiry
    && selectedHasPrice;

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

  // 方案 B（数据优先）：仅用于抗体类；有参考/验证图时在左上角展示紧凑实验验证参考图位，无图则保持纯数据布局
  // 方案 A（左图右购）：耗材、一般试剂、仪器类；有产品参考图时左上角直出（单图去重），无图保留品类示意
  const isAntibodyDataFirst = detailCopy.profile === 'antibody';
  const showDesktopStatusBar = isAntibodyDataFirst || product.hazardous || showPromoBadge || Boolean(inventory.detail);

  const normalizedReferenceImages = useMemo<NormalizedOfficialImage[]>(() => {
    const out: NormalizedOfficialImage[] = [];
    for (const image of referenceImages) {
      const rawUrl = typeof image === 'string' ? image : image.url;
      if (!isOfficialProductImageUrl(rawUrl)) continue;
      const trimmedUrl = rawUrl.trim();
      const application = typeof image === 'string'
        ? null
        : (normalizeApplicationToken(image.application ?? '') || null);
      const caption = typeof image === 'string' ? null : (image.caption ?? null);
      out.push({ url: trimmedUrl, application, caption });
    }
    return out;
  }, [referenceImages]);

  const hasValidationReferenceImages = normalizedReferenceImages.some((img) => Boolean(img.application));
  const allStructureReferenceImages = normalizedReferenceImages.length > 0
    && normalizedReferenceImages.every((img) => !img.application && isChemicalStructureImageUrl(img.url));
  const referenceImagesPresentation = getReferenceImagesPresentation(product, {
    hasValidationImages: hasValidationReferenceImages,
    allStructureImages: allStructureReferenceImages,
  });

  const heroOfficialImage = useMemo<NormalizedOfficialImage | null>(() => {
    if (isAntibodyDataFirst && initialApplication && normalizedReferenceImages.length > 0) {
      const apps = [...new Set(normalizedReferenceImages.flatMap(({ application }) => application ? [application] : []))];
      if (apps.length > 1) {
        const pickedApp = selectInitialGalleryApplication(apps, initialApplication);
        if (pickedApp) {
          const match = normalizedReferenceImages.find((img) => img.application === pickedApp);
          if (match) return match;
        }
      }
    }
    if (isOfficialProductImageUrl(product.imageUrl)) {
      const primaryUrl = product.imageUrl.trim();
      const primaryKey = canonicalProductImageAssetKey(primaryUrl);
      const matchingRef = normalizedReferenceImages.find(
        (img) => canonicalProductImageAssetKey(img.url) === primaryKey,
      );
      return matchingRef ?? { url: primaryUrl, application: null, caption: null };
    }
    if (normalizedReferenceImages.length > 0) {
      return normalizedReferenceImages[0];
    }
    return null;
  }, [initialApplication, isAntibodyDataFirst, normalizedReferenceImages, product.imageUrl]);

  const planAGalleryImages = useMemo<NormalizedOfficialImage[]>(() => {
    if (isAntibodyDataFirst) return [];
    const seen = new Set<string>();
    const out: NormalizedOfficialImage[] = [];
    const candidates = heroOfficialImage
      ? [heroOfficialImage, ...normalizedReferenceImages]
      : normalizedReferenceImages;
    for (const img of candidates) {
      const key = canonicalProductImageAssetKey(img.url);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(img);
    }
    return out;
  }, [heroOfficialImage, isAntibodyDataFirst, normalizedReferenceImages]);

  const planAAppTokens = useMemo(
    () => [...new Set(planAGalleryImages.flatMap(({ application }) => application ? [application] : []))],
    [planAGalleryImages],
  );
  const showPlanAThumbnails = !isAntibodyDataFirst && planAGalleryImages.length > 1;
  const showPlanAAppTabs = showPlanAThumbnails && planAAppTokens.length > 1;
  const activePlanAApp = showPlanAAppTabs && planASelectedApp && planAAppTokens.includes(planASelectedApp)
    ? planASelectedApp
    : null;
  const filteredPlanAImages = useMemo(
    () => (activePlanAApp ? planAGalleryImages.filter((img) => img.application === activePlanAApp) : planAGalleryImages),
    [activePlanAApp, planAGalleryImages],
  );
  const activeHeroImage = showPlanAThumbnails
    ? (filteredPlanAImages.find((img) => img.url === planAActiveUrl) ?? filteredPlanAImages[0] ?? heroOfficialImage)
    : heroOfficialImage;

  const isSingleDuplicatePlanAHero =
    !isAntibodyDataFirst
    && Boolean(heroOfficialImage)
    && normalizedReferenceImages.length === 1
    && canonicalProductImageAssetKey(normalizedReferenceImages[0].url)
      === canonicalProductImageAssetKey(heroOfficialImage!.url);
  const showReferenceGallery = referenceImages.length > 0 && !isSingleDuplicatePlanAHero;
  const showPlanBHeroThumb = Boolean(
    isAntibodyDataFirst && heroOfficialImage && brokenPlanBHeroUrl !== heroOfficialImage.url,
  );

  const fallbackBannerProduct = { category: product.category, subcategory: product.subcategory };
  const heroProductForImage = activeHeroImage
    ? { ...product, imageUrl: activeHeroImage.url }
    : fallbackBannerProduct;
  const placeholderImageUrl = getProductImageUrl(fallbackBannerProduct);
  const showHeroImage = !isAntibodyDataFirst && (Boolean(activeHeroImage) || Boolean(placeholderImageUrl));
  const isValidationHeroImage = Boolean(
    activeHeroImage && (isAntibodyDataFirst || activeHeroImage.application),
  );
  const isStructureHeroImage = Boolean(
    activeHeroImage
    && !isValidationHeroImage
    && isChemicalStructureImageUrl(activeHeroImage.url),
  );
  const heroReferenceLabel = isStructureHeroImage
    ? '化学结构式参考图'
    : (isValidationHeroImage ? '实验验证参考图' : '产品参考图');
  const heroReferenceTitle = isStructureHeroImage
    ? CHEMICAL_STRUCTURE_COPY
    : (isValidationHeroImage ? `${product.brand}实验验证参考图` : PRODUCT_REF_PACKAGING_COPY);
  const heroCaption = activeHeroImage
    ? (isStructureHeroImage
        ? CHEMICAL_STRUCTURE_COPY
        : isValidationHeroImage
          ? `${product.brand}实验验证参考图${activeHeroImage.application ? ` · ${formatApplicationImageBadgeLabel(activeHeroImage.application)}` : ''}`
          : PRODUCT_REF_PACKAGING_COPY)
    : `${product.subcategory || product.category || '产品'} · 品类示意`;

  const hasSpecs = Boolean(categorized.specs) || categorized.extraSpecGroups.length > 0;
  const hasUsage = Boolean(categorized.usage) || legacyUsageGroups.length > 0;
  const sectionLinks = (
    detailCopy.profile === 'physical'
      ? [
          { href: '#sec-specs', label: '产品规格', present: hasSpecs },
          { href: '#sec-verify', label: referenceImagesPresentation.navLabel, present: showReferenceGallery },
          { href: '#sec-usage', label: detailCopy.usageNavLabel, present: hasUsage },
          { href: '#sec-storage', label: '储存与运输', present: Boolean(storageGroup) },
          { href: '#sec-background', label: detailCopy.backgroundNavLabel, present: Boolean(categorized.background) },
          { href: '#sec-docs', label: '参考文档', present: documentLinks.length > 0 },
        ]
      : [
          { href: '#sec-usage', label: detailCopy.usageNavLabel, present: hasUsage },
          { href: '#sec-verify', label: referenceImagesPresentation.navLabel, present: showReferenceGallery },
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

  const referenceImagesNode = showReferenceGallery ? (
    <ProductReferenceGallery
      key={initialApplication}
      product={product}
      referenceImages={referenceImages}
      initialApplication={initialApplication}
      presentation={referenceImagesPresentation}
    />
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
        <div
          data-pdp-layout-mode={isAntibodyDataFirst ? 'data-first' : 'visual-hero'}
          className="space-y-5"
        >
          {/* Hero Grid: Option A (left white-ground photo stage + right purchase/identity) vs Option B (data-first left + compact purchase card right) */}
          <div
            className={`grid grid-cols-1 items-start gap-4 md:gap-6 ${
              isAntibodyDataFirst
                ? 'md:grid-cols-[minmax(0,1.65fr)_minmax(290px,1fr)] lg:grid-cols-[minmax(0,1.85fr)_minmax(340px,1fr)]'
                : 'md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]'
            }`}
          >
            <section
              aria-label="核心概览"
              className={`min-w-0 rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panelStrong}`}
            >
              {isAntibodyDataFirst ? (
                <>
                  <div className="mb-2.5 flex flex-wrap items-center gap-2 tabular-nums md:hidden">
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
                        危险化学品 · 不可订购
                      </span>
                    )}
                    {showPromoBadge && <span className={uiSurfaces.badgeInfo}>促销中</span>}
                  </div>

                  <div className={showPlanBHeroThumb ? 'flex flex-col gap-3.5 sm:flex-row sm:items-start sm:gap-4' : ''}>
                    {showPlanBHeroThumb && heroOfficialImage ? (
                      <PlanBHeroThumbnail
                        key={heroOfficialImage.url}
                        image={heroOfficialImage}
                        brand={product.brand}
                        productName={product.name}
                        onOpen={() => setHeroLightboxOpen(true)}
                        onError={() => setBrokenPlanBHeroUrl(heroOfficialImage.url)}
                      />
                    ) : null}

                    <div className="min-w-0 flex-1">
                      <div className={`mb-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs ${uiSurfaces.textSecondary}`}>
                        <span className={`font-medium [overflow-wrap:anywhere] ${uiSurfaces.textInteractive}`}>{brandLabel}</span>
                        {(product.subcategory || product.category) && (
                          <span className={`rounded-md border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium ${uiSurfaces.textSecondary}`}>
                            {[product.category, product.subcategory].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>

                      <h1 className={`text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] [overflow-wrap:anywhere] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText} ${uiSurfaces.headingBalance}`}>
                        {selectedVariant.name}
                      </h1>

                      <ProductAliases aliases={product.aliases} />

                      <div className={`mt-2.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-sm ${uiSurfaces.textSecondary}`}>
                        <span className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-1">
                          <ProductCatalogNumber key={selectedVariant.catalogNumber} catalogNumber={selectedVariant.catalogNumber} />
                          <PriceTraceCode itemKey={`pdp:${selectedVariant.catalogNumber || product.id}`} separator="·" />
                        </span>
                        {showPlanBHeroThumb && showReferenceGallery ? (
                          <a
                            href="#sec-verify"
                            className={`inline-flex min-h-[44px] items-center text-xs font-medium transition-colors ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                          >
                            查看全部{referenceImagesPresentation.heading}
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {product.description && (
                    <p className={`mt-3 whitespace-pre-line text-[13px] leading-6 [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>
                      {product.description}
                    </p>
                  )}

                  {quickSpecs.length > 0 && (
                    <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 tabular-nums">
                      {quickSpecs.map(({ label, value }) => (
                        <div key={label} className="min-w-0 rounded-brand border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3 py-2.5">
                          <dt className={`text-[11px] ${uiSurfaces.textSecondary}`}>{label}</dt>
                          <dd className={`mt-0.5 text-[13px] font-medium [overflow-wrap:break-word] ${uiSurfaces.text}`}>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {documentLinks.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <ProductDocumentLinks links={documentLinks} variant="inline" />
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 tabular-nums md:hidden">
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
                        危险化学品 · 不可订购
                      </span>
                    )}
                    {showPromoBadge && <span className={uiSurfaces.badgeInfo}>促销中</span>}
                  </div>

                  {showHeroImage ? (
                    <div className="space-y-3">
                      <figure className="overflow-hidden rounded-brand border border-[var(--brand-color-border-secondary)] bg-white dark:bg-white/95">
                        {activeHeroImage ? (
                          <button
                            type="button"
                            onClick={() => setHeroLightboxOpen(true)}
                            aria-label={`放大查看 ${product.name} ${heroReferenceLabel}`}
                            className={`block min-h-[44px] w-full text-left ${uiSurfaces.focusRing}`}
                          >
                            <div className="relative aspect-[4/3] w-full p-4">
                              <ProductImage
                                product={heroProductForImage}
                                alt={activeHeroImage.caption?.trim() || getProductImageAlt(product)}
                                sizes="(min-width: 1024px) 520px, (min-width: 768px) 44vw, 100vw"
                                className="object-contain object-center"
                              />
                            </div>
                            <figcaption className={`flex flex-wrap items-center justify-between gap-2 border-t border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2 text-xs ${uiSurfaces.textSecondary}`}>
                              <span className="min-w-0 leading-snug">{heroCaption}</span>
                              <span className={`inline-flex shrink-0 items-center gap-1 font-medium ${uiSurfaces.textInteractive}`}>
                                <ZoomIn aria-hidden="true" className="size-3.5" />
                                点击放大
                              </span>
                            </figcaption>
                          </button>
                        ) : (
                          <>
                            <div className="relative aspect-[4/3] w-full p-4">
                              <ProductImage
                                product={fallbackBannerProduct}
                                alt={getProductImageAlt(product)}
                                sizes="(min-width: 1024px) 520px, (min-width: 768px) 44vw, 100vw"
                                className="object-contain object-center"
                              />
                            </div>
                            <figcaption className={`border-t border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2 text-xs ${uiSurfaces.textSecondary}`}>
                              {heroCaption}
                            </figcaption>
                          </>
                        )}
                      </figure>

                      {showPlanAAppTabs && (
                        <div aria-label="主图应用筛选" className="flex flex-wrap gap-1.5">
                          {[null, ...planAAppTokens].map((app) => {
                            const isActive = app === activePlanAApp;
                            const label = app ? formatApplicationImageBadgeLabel(app) : '全部';
                            return (
                              <button
                                key={app ?? 'all'}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => {
                                  setPlanASelectedApp(app);
                                  const nextList = app
                                    ? planAGalleryImages.filter((img) => img.application === app)
                                    : planAGalleryImages;
                                  setPlanAActiveUrl(nextList[0]?.url ?? null);
                                }}
                                className={`min-h-11 rounded-brand border px-3 text-xs font-medium transition-colors md:min-h-8 ${uiSurfaces.focusRing} ${
                                  isActive
                                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                                    : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text-interactive)]'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {showPlanAThumbnails && (
                        <div data-testid="plan-a-thumbnails" className="flex gap-2 overflow-x-auto pb-1">
                          {filteredPlanAImages.map((img, idx) => {
                            const isActive = img.url === activeHeroImage?.url;
                            const appLabel = img.application ? formatApplicationImageBadgeLabel(img.application) : null;
                            const thumbAlt = img.caption?.trim() || `${product.name} ${appLabel ?? '缩略图'} ${idx + 1}`;
                            return (
                              <button
                                key={img.url}
                                type="button"
                                aria-label={`查看主图：${thumbAlt}`}
                                aria-pressed={isActive}
                                onClick={() => setPlanAActiveUrl(img.url)}
                                className={`flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-brand border bg-white p-1 transition-colors dark:bg-white/95 ${uiSurfaces.focusRing} ${
                                  isActive
                                    ? 'border-[var(--brand-color-primary)] ring-1 ring-[var(--brand-color-primary)]'
                                    : 'border-[var(--brand-color-border-secondary)] hover:border-[var(--brand-color-primary)]'
                                }`}
                              >
                                <Image
                                  src={img.url}
                                  alt={thumbAlt}
                                  width={64}
                                  height={64}
                                  unoptimized={img.url.startsWith('http://') || img.url.startsWith('https://')}
                                  className="h-full w-full object-contain"
                                />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {product.description && (
                    <p className={`whitespace-pre-line text-[13px] leading-6 [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>
                      {product.description}
                    </p>
                  )}

                  {quickSpecs.length > 0 && (
                    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 tabular-nums">
                      {quickSpecs.map(({ label, value }) => (
                        <div key={label} className="min-w-0 rounded-brand border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3 py-2">
                          <dt className={`text-[11px] ${uiSurfaces.textSecondary}`}>{label}</dt>
                          <dd className={`mt-0.5 text-[13px] font-medium [overflow-wrap:break-word] ${uiSurfaces.text}`}>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              )}
            </section>

            <aside
              aria-label="规格与购买"
              className="min-w-0 md:sticky md:top-[calc(var(--site-header-visible-height,0px)+0.5rem)] lg:top-[calc(var(--site-header-visible-height,6.25rem)+0.75rem)] motion-safe:md:transition-[top] motion-safe:md:duration-150"
            >
              <div
                data-product-sidebar-scroll
                className={`overflow-hidden rounded-brand-lg md:max-h-[calc(100dvh-var(--site-header-visible-height,0px)-1rem)] lg:max-h-[calc(100dvh-var(--site-header-visible-height,6.25rem)-1.5rem)] md:overflow-x-hidden md:overflow-y-auto md:overscroll-contain md:[scrollbar-gutter:stable] motion-safe:md:transition-[max-height] motion-safe:md:duration-150 ${uiSurfaces.panelStrong}`}
              >
                <div
                  data-product-status-bar
                  className={
                    showDesktopStatusBar
                      ? 'hidden flex-wrap items-center gap-2 border-b border-[var(--brand-color-border)]/70 px-5 py-3 tabular-nums md:flex [@media(max-height:540px)]:py-2'
                      : 'hidden'
                  }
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
                      危险化学品 · 不可订购
                    </span>
                  )}
                  {showPromoBadge && <span className={uiSurfaces.badgeInfo}>促销中</span>}
                </div>

                <div className="p-5 sm:p-6 [@media(max-height:540px)]:p-3.5">
                  {!isAntibodyDataFirst && (
                    <div className="mb-4">
                      <p className={`mb-1 text-xs font-medium ${uiSurfaces.textInteractive}`}>{brandLabel}</p>
                      <h1 className={`text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] [overflow-wrap:anywhere] lg:text-[length:var(--type-display)] ${uiSurfaces.titleText} ${uiSurfaces.headingBalance}`}>
                        {selectedVariant.name}
                      </h1>
                      <ProductAliases aliases={product.aliases} />
                      <div className={`mt-2.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm ${uiSurfaces.textSecondary}`}>
                        <span className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-1">
                          <ProductCatalogNumber key={selectedVariant.catalogNumber} catalogNumber={selectedVariant.catalogNumber} />
                          <PriceTraceCode itemKey={`pdp:${selectedVariant.catalogNumber || product.id}`} separator="·" />
                        </span>
                      </div>
                    </div>
                  )}

                  {hasVariants ? (
                    <div
                      data-product-variant-panel
                      className={
                        isAntibodyDataFirst
                          ? '@container relative isolate mb-5 overflow-hidden rounded-brand border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] p-3'
                          : '@container relative isolate mb-5 overflow-hidden rounded-brand py-1'
                      }
                    >
                      <PriceTraceSurface
                        itemKey={`pdp-variants:${selectedVariant.catalogNumber || product.id}`}
                        className="!z-20"
                    />
                    <div className="relative z-10 mb-2.5 flex items-center justify-between gap-2">
                      <h3
                        id="product-variant-heading"
                        className={
                          isAntibodyDataFirst
                            ? `text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.text}`
                            : `text-xs font-medium ${uiSurfaces.textSecondary}`
                        }
                      >
                        {isAntibodyDataFirst ? '选择规格' : '包装规格'}
                      </h3>
                      <PriceTraceCode
                        itemKey={`pdp-variants:${selectedVariant.catalogNumber || product.id}`}
                        className="shrink-0"
                      />
                    </div>
                    <div
                      role="radiogroup"
                      aria-label="选择规格"
                      className={`relative z-10 grid gap-2 ${variantGridClass}`}
                    >
                      {variantOptions.map(({ variant: v, copy: { title, subtitle }, optionKey }, optionIndex) => {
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
                            className={`min-h-11 w-full min-w-0 rounded-brand border px-2 py-2 text-[13px] font-medium leading-tight tabular-nums transition-colors ${uiSurfaces.focusRing} ${
                              isSelected
                                ? isAntibodyDataFirst
                                  ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                                  : 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)]/10 text-[var(--brand-color-text-interactive)] ring-1 ring-[var(--brand-color-primary)]'
                                : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text)] hover:border-[var(--brand-color-primary)]'
                            }`}
                          >
                            <div className="flex flex-col items-center text-center">
                              <span className="max-w-full [overflow-wrap:anywhere]">{title}</span>
                              {subtitle ? (
                                <span className={`mt-0.5 max-w-full text-[11px] leading-tight [overflow-wrap:anywhere] ${
                                  isSelected
                                    ? (isAntibodyDataFirst ? 'text-[var(--brand-color-primary-text)]/90' : 'text-[var(--brand-color-text-interactive)]/85')
                                    : uiSurfaces.mutedText
                                }`}>
                                  {subtitle}
                                </span>
                              ) : null}
                              <span className="mt-1 whitespace-nowrap text-[13px] tabular-nums">
                                {(() => {
                                  if (v.hazardous || product.hazardous) return '无法订购';
                                  // 非正式会员若该规格有目录价则显示目录价；无目录价显示"登录查看"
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
                ) : resolvedDisplaySpec ? (
                  <div data-testid="product-single-spec" className="mb-5">
                    <p className={`mb-2 text-xs font-medium ${uiSurfaces.textSecondary}`}>包装规格</p>
                    <span className="inline-flex min-h-10 items-center rounded-brand border border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)]/10 px-4 py-1.5 text-[13px] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                      {resolvedDisplaySpec}
                    </span>
                  </div>
                ) : null}

                {/* Price */}
                <div className="relative isolate -mx-2 mb-4 overflow-hidden rounded-brand px-2 py-1 tabular-nums">
                  <PriceTraceSurface itemKey={`pdp-card:${selectedVariant.catalogNumber || product.id}`} guardTamper />
                  <div className="relative z-10">
                    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        {selectedVariant.hazardous ? (
                          <span className="text-2xl font-medium text-[var(--brand-color-error-text)]">无法订购</span>
                        ) : !selectedHasPrice ? (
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
                      <div className="ml-auto flex items-center gap-2 self-center">
                        <PriceTraceCode
                          itemKey={`pdp-card:${selectedVariant.catalogNumber || product.id}`}
                        />
                        {!isAntibodyDataFirst && !showDesktopStatusBar && (
                          <span
                            data-testid="pdp-inline-stock"
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${inventoryInlineTone[inventory.tone]}`}
                          >
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                            {inventory.label}
                          </span>
                        )}
                      </div>
                    </div>
                    {selectedHasPrice && selectedDisplay.strikethroughPrice && selectedDisplay.strikethroughPrice > selectedPrice ? (
                      <p className="text-xs text-[var(--brand-color-text-secondary)]">
                        节省 {formatPrice(selectedDisplay.strikethroughPrice - selectedPrice)}
                      </p>
                    ) : null}
                    {selectedPointsBadge && selectedPointsBadge.greenTierLabel && selectedPointsBadge.estimatedRebatePoints > 0 && (
                      <div
                        data-testid="product-points-badge"
                        className={`mt-2.5 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border px-3 py-1 text-xs font-medium tabular-nums ${POINTS_BADGE_TONE_CLASSES[selectedPointsBadge.badgeGroup]}`}
                      >
                        <span>{selectedPointsBadge.greenTierLabel}</span>
                        <span>预计获得 {formatPoints(selectedPointsBadge.estimatedRebatePoints)} Green Points</span>
                      </div>
                    )}
                  </div>
                </div>

                {selectedPromotionViews.length > 0 && (
                  <section aria-label="促销活动" className="mb-4 rounded-brand border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-3 tabular-nums">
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

                {!selectedVariant.hazardous && selectedDisplay.isPromo && selectedPromotionViews.length === 0 && (
                  <section
                    aria-label="当前活动"
                    className="mb-4 rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] p-3.5"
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

                {discontinuedNotice?.isDiscontinued && (
                  <section
                    aria-label="商品下架提示"
                    data-testid="product-discontinued-notice"
                    className="mb-4 rounded-brand border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-color-warning-text)]" />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-medium text-[var(--brand-color-warning-text)]">该商品已下架</h3>
                        <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
                          {discontinuedNotice.replacementCatalogNumber
                            ? `厂家已停产此货号，推荐选用官方替代货号 ${discontinuedNotice.replacementCatalogNumber}。`
                            : '厂家已停产此货号，暂不支持订购。'}
                        </p>
                      </div>
                    </div>
                    {discontinuedNotice.replacementProduct ? (
                      <Link
                        href={discontinuedNotice.replacementProduct.href}
                        className={`mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-brand bg-[var(--brand-color-primary)] px-3 py-2.5 text-[13px] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-hover)] ${uiSurfaces.focusRing}`}
                      >
                        查看替代货号 {discontinuedNotice.replacementProduct.catalogNumber} <span aria-hidden="true">→</span>
                      </Link>
                    ) : discontinuedNotice.replacementCatalogNumber ? (
                      <Link
                        href={`/products/catalog?search=${encodeURIComponent(discontinuedNotice.replacementCatalogNumber)}`}
                        className={`mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-brand bg-[var(--brand-color-primary)] px-3 py-2.5 text-[13px] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-hover)] ${uiSurfaces.focusRing}`}
                      >
                        搜索替代货号 {discontinuedNotice.replacementCatalogNumber} <span aria-hidden="true">→</span>
                      </Link>
                    ) : null}
                  </section>
                )}

                {!discontinuedNotice?.isDiscontinued && selectedVariant.hazardous ? (
                  <div className="space-y-2.5">
                    <div
                      role="alert"
                      data-testid="product-hazardous-notice"
                      className="flex items-start gap-2 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--brand-color-error-text)]"
                    >
                      <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{HAZARDOUS_UNORDERABLE_MESSAGE}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleCart}
                      aria-label={HAZARDOUS_UNORDERABLE_MESSAGE}
                      className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-brand bg-[var(--brand-color-primary)] px-3 py-2.5 text-[13px] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-hover)] ${uiSurfaces.focusRing}`}
                    >
                      <MessageCircle aria-hidden="true" className="h-5 w-5" /> 联系客服
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Quantity stepper + primary / secondary actions */}
                    <div className="flex flex-wrap items-stretch gap-2.5 sm:flex-nowrap">
                      {!discontinuedNotice?.isDiscontinued && (
                        <div
                          aria-label="购买数量"
                          className="inline-flex min-h-11 shrink-0 items-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] tabular-nums"
                        >
                          <button
                            type="button"
                            aria-label="减少数量"
                            disabled={purchaseQuantity <= 1}
                            onClick={() => stepPurchaseQuantity(-1)}
                            className={`inline-flex min-h-11 w-9 items-center justify-center rounded-l-brand text-[var(--brand-color-text-secondary)] transition-colors hover:text-[var(--brand-color-text)] disabled:cursor-not-allowed disabled:opacity-40 ${uiSurfaces.focusRing}`}
                          >
                            <Minus aria-hidden="true" className="size-3.5" />
                          </button>
                          <span
                            data-testid="pdp-quantity-value"
                            className={`min-w-8 px-1 text-center text-[13px] font-medium ${uiSurfaces.text}`}
                          >
                            {purchaseQuantity}
                          </span>
                          <button
                            type="button"
                            aria-label="增加数量"
                            disabled={purchaseQuantity >= 999}
                            onClick={() => stepPurchaseQuantity(1)}
                            className={`inline-flex min-h-11 w-9 items-center justify-center rounded-r-brand text-[var(--brand-color-text-secondary)] transition-colors hover:text-[var(--brand-color-text)] disabled:cursor-not-allowed disabled:opacity-40 ${uiSurfaces.focusRing}`}
                          >
                            <Plus aria-hidden="true" className="size-3.5" />
                          </button>
                        </div>
                      )}

                      <button
                        onClick={handleToggleCart}
                        disabled={Boolean(discontinuedNotice?.isDiscontinued || (!requiresInquiry && !selectedVariant.inStock))}
                        className={`flex min-h-11 min-w-[140px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-brand px-4 py-2.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${uiSurfaces.focusRing} ${
                          inCart && !requiresInquiry && !discontinuedNotice?.isDiscontinued
                            ? 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
                            : discontinuedNotice?.isDiscontinued
                              ? 'border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)]'
                              : 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] enabled:hover:bg-[var(--brand-color-primary-hover)]'
                        }`}
                      >
                        {discontinuedNotice?.isDiscontinued ? (
                          <><Package className="w-5 h-5" /> 该商品已下架</>
                        ) : requiresInquiry ? (
                          <><Package className="w-5 h-5" /> 提交询价</>
                        ) : inCart ? (
                          <><Check className="w-5 h-5" /> {selectedHasPrice ? '已加入购物车' : '已加入询价清单'}</>
                        ) : (
                          <><ShoppingCart className="w-5 h-5" /> {!selectedHasPrice ? '加入询价清单' : selectedVariant.inStock ? '加入购物车' : '缺货'}</>
                        )}
                      </button>

                      {showInquirySecondaryButton && (
                        <button
                          type="button"
                          onClick={handleAddToInquiry}
                          className={`inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] px-4 py-2.5 text-[13px] font-medium text-[var(--brand-color-text)] transition-colors hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                        >
                          加入询价单
                        </button>
                      )}
                    </div>

                    {showInquirySecondaryButton && (
                      <p className={`mt-2 text-xs ${uiSurfaces.textSecondary}`}>
                        批量采购请带数量加入询价清单
                      </p>
                    )}

                    {inCart && !requiresInquiry && (
                      <button
                        onClick={() => router.push('/cart')}
                        className={`mt-2 min-h-11 w-full rounded-brand border border-[var(--brand-color-border-secondary)] px-3 py-2.5 text-[13px] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:bg-[var(--brand-color-bg-subtle)] ${uiSurfaces.focusRing}`}
                      >
                        查看购物车 →
                      </button>
                    )}
                  </>
                )}

                {!isAntibodyDataFirst && documentLinks.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--brand-color-hairline)] pt-3.5">
                    <ProductDocumentLinks links={documentLinks} variant="inline" />
                  </div>
                )}
              </div>
            </div>
          </aside>
          </div>

          {sectionLinks.length >= 2 && (
            <nav
              aria-label="详情跳转"
              className="sticky top-[var(--site-header-visible-height,0px)] z-20 -mx-4 overflow-x-auto border-y border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-container)]/95 px-4 md:mx-0 md:rounded-brand-lg md:border lg:top-[var(--site-header-visible-height,6.25rem)]"
            >
              <div className="flex min-w-max items-center gap-1 py-1">
                {sectionLinks.map(({ href, label }) => (
                  <a
                    key={href}
                    href={href}
                    className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3.5 text-[13px] font-medium transition-colors hover:bg-[var(--brand-color-bg-subtle)] md:min-h-9 ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                  >
                    {label}
                  </a>
                ))}
              </div>
            </nav>
          )}

          <div className="min-w-0 space-y-4">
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
              <section className={`rounded-brand-lg p-5 ${uiSurfaces.panel}`}>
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
              <section className="rounded-brand-lg border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-5 text-[var(--brand-color-error-text)]">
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
              <section id="sec-docs" aria-labelledby="technical-documents-heading" className={`scroll-mt-28 rounded-brand-lg p-5 ${uiSurfaces.panel}`}>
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
                  <div className={`rounded-[var(--brand-border-radius-lg)] p-4 transition-all ${uiSurfaces.panel}`}>
                    <div className="relative mb-3 flex h-20 w-full items-center justify-center overflow-hidden rounded-brand border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)]">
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

      {heroLightboxOpen && activeHeroImage ? (
        <Modal
          open
          ariaLabel={`${product.name} ${heroReferenceLabel}预览`}
          onClose={() => setHeroLightboxOpen(false)}
          className="max-w-4xl!"
        >
          <div className="mb-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setHeroLightboxOpen(false)}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-brand border transition-colors hover:border-[var(--brand-color-primary)] ${uiSurfaces.border} ${uiSurfaces.bgLayout} ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
              aria-label="关闭大图"
              data-modal-initial-focus
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <Image
            src={activeHeroImage.url}
            alt={activeHeroImage.caption?.trim() || `${product.brand} ${product.name} ${heroReferenceLabel}`}
            width={1200}
            height={900}
            unoptimized={activeHeroImage.url.startsWith('http://') || activeHeroImage.url.startsWith('https://')}
            className="mx-auto h-auto max-h-[70dvh] w-auto max-w-full rounded-brand object-contain"
          />
          <div className="mt-3 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`font-medium ${uiSurfaces.titleText}`}>{heroReferenceTitle}</span>
              {activeHeroImage.application ? (
                <span className={`${uiSurfaces.badge} font-medium`}>
                  {formatApplicationImageBadgeLabel(activeHeroImage.application)}
                </span>
              ) : null}
            </div>
            {activeHeroImage.caption ? (
              <p className={`whitespace-pre-wrap break-words text-sm ${uiSurfaces.text}`}>
                {activeHeroImage.caption}
              </p>
            ) : null}
          </div>
        </Modal>
      ) : null}

      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
