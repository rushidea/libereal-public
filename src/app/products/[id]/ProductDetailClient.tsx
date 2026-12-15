'use client';

import { useState, useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getProductCartKey, useCart } from '@/context/CartContext';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Package, ShoppingCart, Check,
  Tag, FlaskConical, Target, Activity, Box, Info, AlertTriangle,
} from 'lucide-react';


import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { Product } from '@/types/Product';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { productCategories } from '@/data/categories';
import { getProductImageAlt, getProductImageUrl } from '@/lib/productImage';
import { KeyValueList, StatusDot } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getEffectiveProductPrice } from '@/lib/product-pricing';
import { getVariantOptionCopy, mergeProductPackageOptions } from '@/lib/product-variants';
import { acquireKnocketSuppression } from '@/lib/suppress-knocket';
import type { ProductVariant } from '@/types/Product';
import { getCartPromotionQualificationViews } from '@/lib/cart-promotions/detect';
import { isEligibleMainProduct } from '@/lib/cart-promotions/matching';
import { PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import type { AddonRuleConfig } from '@/lib/cart-promotions/types';
import { getProductFulfillmentPresentation } from '@/lib/product-fulfillment';
import { productCanonicalPath } from '@/lib/seo/public-urls';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';

interface ProductDetailClientProps {
  product: Product;
  variants: Product[];
  related: Product[];
}

/**
 * Smart label fallback: if the variant's spec is informative, prefer it over the suffix-derived label.
 */
function variantLabel(v: Product): string {
  return getVariantOptionCopy(v).title;
}

export default function ProductDetailClient({ product, variants, related }: ProductDetailClientProps) {
  const { addItem, removeItem, isInCart, items } = useCart();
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
  const packageOptions = packagingVariants.map((variant) => ({
    id: variant.variantId,
    catalogNumber: variant.catalogNumber,
    spec: variant.spec || variantLabel(variant),
    price: getEffectiveProductPrice(variant),
    salesUnit: variant.salesUnit,
    stockQuantity: variant.stockQuantity,
    leadTime: variant.leadTime,
    inStock: variant.inStock,
  }));
  const mergedPackageOptions = mergeProductPackageOptions(product, packageOptions);
  const usePackageOptions = mergedPackageOptions.length > 0;

  const resolveProductOption = (option: ProductVariant): Product => {
    if (option.id) {
      const matched = packagingVariants.find((variant) => variant.variantId === option.id);
      if (matched) {
        return {
          ...matched,
          variantId: option.id,
          catalogNumber: option.catalogNumber,
          price: option.price,
          spec: option.spec,
        };
      }
    }
    return {
      ...product,
      variantId: undefined,
      catalogNumber: option.catalogNumber,
      price: option.price,
      spec: option.spec,
    };
  };

  const allVariants = (
    usePackageOptions
      ? mergedPackageOptions.map(resolveProductOption)
      : [product, ...variants]
  ).filter((variant) => variant.catalogNumber);
  const hasVariants = allVariants.length > 1;

  const [selectedVariant, setSelectedVariant] = useState<Product>(() => {
    if (!usePackageOptions) return product;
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
  const selectedHasPrice = selectedDisplay.hasPrice;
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
    router.push(`/products/catalog?cat=${encodeURIComponent(category.name)}`);
  };

  const handleL2Click = (l1: typeof productCategories[0], l2Idx: number) => {
    const subcategory = l1.sub[l2Idx];
    setMenuOpen(false);
    router.push(`/products/catalog?cat=${encodeURIComponent(l1.name)}&sub=${encodeURIComponent(subcategory.name)}`);
  };

  const handleL3Click = (child: string) => {
    setMenuOpen(false);
    if (l1IndexNav === null || l2IndexNav === null) return;
    const l1 = productCategories[l1IndexNav];
    const l2 = l1.sub[l2IndexNav];
    router.push(`/products/catalog?cat=${encodeURIComponent(l1.name)}&sub=${encodeURIComponent(l2.name)}&type=${encodeURIComponent(child)}`);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!document.getElementById('products-nav')?.contains(e.target as Node)) {
        setMenuOpen(false);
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
    if (inCart) {
      removeItem(selectedCartKey);
      return;
    }
    // 详情页已展示规格选择，直接加入当前选型，不再弹出规格对话框。
    addItem(selectedVariant);
  };

  const specs = [
    { label: '品牌', value: selectedVariant.brand, icon: Tag },
    { label: '货号', value: selectedVariant.catalogNumber, icon: Box },
    { label: '规格', value: selectedVariant.spec, icon: Package },
    { label: '类型', value: selectedVariant.type, icon: FlaskConical },
    { label: '靶点', value: selectedVariant.target, icon: Target },
    { label: '宿主', value: selectedVariant.host, icon: Activity },
    // === P2-1: 生物医药专业字段 ===
    { label: '货期', value: selectedVariant.leadTime, icon: Package },
    { label: '储存温度', value: product.storageTemp, icon: Activity },
    { label: '克隆号', value: product.cloneNumber, icon: Info },
    { label: '纯度', value: product.purity, icon: Check },
    ...(product.molecularWeight ? [{ label: '分子量', value: `${product.molecularWeight} kDa`, icon: Activity }] : []),
    ...(product.concentration ? [{ label: '浓度', value: product.concentration, icon: Activity }] : []),
  ].filter(s => s.value);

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
        {/* Main content */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left: Image + Details */}
          <div className="lg:col-span-2 space-y-6">
            {/* Product card */}
            <div className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panelStrong}`}>
              {/* Image */}
              <div className="relative flex h-56 w-full items-center justify-center overflow-hidden bg-gradient-to-br from-white/70 to-white/30 backdrop-blur-sm dark:from-slate-100/80 dark:to-slate-200/40">
                {getProductImageUrl(product) ? (
                  <Image
                    src={getProductImageUrl(product)!}
                    alt={getProductImageAlt(product)}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <Package size={64} className="text-[var(--brand-color-text-secondary)]" />
                )}
              </div>

              {/* Basic info */}
              <div className="p-6">
                <div className="flex items-start gap-3 mb-4">
                  <div className="bg-brand-100/70 backdrop-blur-sm rounded-xl p-2.5 flex-shrink-0 border border-brand-200/50">
                    <Tag className="w-5 h-5 text-brand-600" />
                  </div>
                  <div>
                    <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] text-[var(--brand-color-text)] libereal-heading-balance">{selectedVariant.name}</h1>
                    <p className="text-gray-500 text-[length:var(--type-body)] mt-1">
                      {product.brand === 'Thermo Fisher' && product.subBrand
                        ? `${product.subBrand} · `
                        : ''}
                      {selectedVariant.brand} · Cat# {selectedVariant.catalogNumber}
                    </p>
                  </div>
                </div>

                {/* Stock badge */}
                <div className="mb-6 flex flex-wrap items-center gap-2">
                  <StatusDot label={inventory.label} tone={inventory.tone} />
                  {inventory.detail ? <span className="text-[length:var(--type-meta)] text-gray-500">{inventory.detail}</span> : null}
                  {product.hazardous && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[length:var(--type-meta)] font-medium border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)] dark:text-red-200">
                      ⚠️ 危险化学品 · 暂不可订购
                    </span>
                  )}
                  {selectedDisplay.isPromo && (
                    <span className={`inline-flex items-center gap-1 rounded-full border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-2.5 py-1 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                      🔥 促销中
                    </span>
                  )}
                </div>

                {/* Specs table */}
                <div className="border-t border-white/30 pt-5">
                  <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-gray-800 mb-3 flex items-center gap-2">
                    <Info className="w-4 h-4 text-brand-500" />
                    产品信息
                  </h3>
                  <div className="dv-kv-list sm:grid sm:grid-cols-2">
                    {specs.map(({ label, value, icon: Icon }) => (
                      <div key={label} className="flex items-baseline gap-2.5 rounded-xl border border-white/60 bg-white/60 px-3 py-2.5 backdrop-blur-sm dark:border-slate-300/70 dark:bg-slate-100/58">
                        <Icon className="w-4 h-4 text-[var(--brand-color-text-secondary)] mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{label}</p>
                          <p className="text-[length:var(--type-body)] font-medium text-gray-800">{value || '-'}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Description */}
                {product.description && (
                  <div className="border-t border-white/30 mt-5 pt-5">
                    <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-gray-800 mb-2">产品描述</h3>
                    <p className="text-[length:var(--type-body)] text-gray-600 leading-relaxed">{product.description}</p>
                  </div>
                )}

                {(product.specificity || product.productUsage || product.speciesReactivity || product.speciesPredicted) && (
                  <div className="mt-5 border-t border-white/30 pt-5">
                    <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] mb-3 text-gray-800">抗体资料</h3>
                    <dl className="space-y-3 text-[length:var(--type-body)]">
                      {product.specificity && (
                        <div>
                          <dt className="text-[length:var(--type-meta)] font-medium text-gray-500">特异性</dt>
                          <dd className="mt-1 leading-6 text-gray-700">{product.specificity}</dd>
                        </div>
                      )}
                      {product.productUsage && (
                        <div>
                          <dt className="text-[length:var(--type-meta)] font-medium text-gray-500">推荐用途</dt>
                          <dd className="mt-1 leading-6 text-gray-700">{product.productUsage}</dd>
                        </div>
                      )}
                      {product.speciesReactivity && (
                        <div>
                          <dt className="text-[length:var(--type-meta)] font-medium text-gray-500">已验证物种</dt>
                          <dd className="mt-1 leading-6 text-gray-700">{product.speciesReactivity}</dd>
                        </div>
                      )}
                      {product.speciesPredicted && (
                        <div>
                          <dt className="text-[length:var(--type-meta)] font-medium text-gray-500">预测反应物种</dt>
                          <dd className="mt-1 leading-6 text-gray-700">{product.speciesPredicted}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}

                {/* Applications */}
                {product.applications && product.applications.length > 0 && (
                  <div className="border-t border-white/30 mt-5 pt-5">
                    <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-gray-800 mb-2">应用</h3>
                    <div className="flex flex-wrap gap-2">
                      {product.applications.map((app, i) => (
                        <span key={i} className="px-2.5 py-1 bg-white/60 backdrop-blur-sm text-gray-600 text-[length:var(--type-meta)] rounded-full border border-white/50 dark:border-slate-300/70 dark:bg-slate-100/58 dark:text-slate-600">{app}</span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Reactivity */}
                {product.reactivity && product.reactivity.length > 0 && (
                  <div className="border-t border-white/30 mt-5 pt-5">
                    <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-gray-800 mb-2">反应性</h3>
                    <div className="flex flex-wrap gap-2">
                      {product.reactivity.map((r, i) => (
                        <span key={i} className="px-2.5 py-1 bg-white/60 backdrop-blur-sm text-gray-600 text-[length:var(--type-meta)] rounded-full border border-white/50 dark:border-slate-300/70 dark:bg-slate-100/58 dark:text-slate-600">{r}</span>
                      ))}
                    </div>
                  </div>
                )}

                {/* === P2-1: 生物医药专业信息 === */}
                {(product.storageTemp || product.storageBuffer || product.lotNumber || product.expiryDate || product.cloneNumber || product.purity) && (
                  <div className="border-t border-white/30 mt-5 pt-5">
                    <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-gray-800 mb-3 flex items-center gap-2">
                      <Info className="w-4 h-4 text-brand-600" />
                      储存与质量信息
                    </h3>
                    <KeyValueList
                      className="tabular-nums"
                      items={[
                        { label: '储存温度', value: product.storageTemp },
                        { label: '储存缓冲液', value: product.storageBuffer },
                        { label: '批号 / Lot', value: product.lotNumber, code: true },
                        { label: '有效期', value: product.expiryDate },
                        { label: '克隆号', value: product.cloneNumber, code: true },
                        { label: '纯度', value: product.purity },
                        { label: '分子量', value: product.molecularWeight != null ? `${product.molecularWeight} kDa` : null },
                        { label: '等电点 (pI)', value: product.isoelectricPoint },
                        { label: '浓度', value: product.concentration },
                      ]
                        .filter(({ value }) => value != null && value !== '')
                        .map(({ label, value, code }) => ({ id: label, label, value: code ? <span className={uiSurfaces.inlineCode}>{value}</span> : value }))}
                    />
                  </div>
                )}

                {/* CoA / SDS / PMIDs 下载和引用 */}
                {(product.cofaUrl || product.sdsUrl || (product.pmids && product.pmids.length > 0)) && (
                  <div className="border-t border-white/30 mt-5 pt-5">
                    <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-gray-800 mb-3">证书与文献</h3>
                    <div className="flex flex-wrap gap-2 mb-3">
                      {product.cofaUrl && (
                        <a
                          href={product.cofaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/70 hover:bg-white border border-gray-200 text-gray-700 text-[length:var(--type-meta)] rounded-lg transition-colors"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg>
                          CoA 证书 (PDF)
                        </a>
                      )}
                      {product.sdsUrl && (
                        <a
                          href={product.sdsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/70 hover:bg-white border border-gray-200 text-gray-700 text-[length:var(--type-meta)] rounded-lg transition-colors"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg>
                          SDS 安全表
                        </a>
                      )}
                    </div>
                    {product.pmids && product.pmids.length > 0 && (
                      <div className="rounded-lg border border-white/50 bg-white/60 p-3 backdrop-blur-sm dark:border-slate-300/70 dark:bg-slate-100/58">
                        <div className="text-[length:var(--type-meta)] text-gray-500 mb-2">引用文献 (PubMed)</div>
                        <div className="flex flex-wrap gap-1.5">
                          {product.pmids.map((pmid) => (
                            <a
                              key={pmid}
                              href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`rounded border border-brand-200 bg-brand-50 px-2 py-0.5 font-mono text-[length:var(--type-meta)] transition-colors hover:bg-brand-100 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
                            >
                              PMID: {pmid}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Hazardous product warning */}
                {product.hazardous && (
                  <div className="border-t border-white/30 mt-5 pt-5">
                    <div className="rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-4">
                      <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-error-text)] dark:text-red-200 mb-2 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4" />
                        危险化学品安全提示
                      </h3>
                      <ul className="text-[length:var(--type-meta)] text-[var(--brand-color-error-text)] dark:text-red-200 space-y-1">
                        <li>• 请在通风良好的环境下操作</li>
                        <li>• 佩戴防护手套、护目镜和实验服</li>
                        <li>• 远离火源和热源，避免阳光直射</li>
                        <li>• 详情请参阅产品安全数据表 (SDS)</li>
                      </ul>
                    </div>
                  </div>
                )}

              </div>
            </div>
          </div>

          {/* Right: Price + Cart */}
          <div className="lg:col-span-1">
            <div className={`sticky top-28 rounded-[var(--brand-border-radius-lg)] p-6 ${uiSurfaces.panelStrong}`}>
              {/* Variant selector for CST products with multiple sizes */}
                {hasVariants && (
                  <div
                    data-product-variant-panel
                    className="relative z-20 mb-5 rounded-xl border border-white/50 bg-white/60 p-4 backdrop-blur-sm dark:border-slate-300/70 dark:bg-slate-100/58"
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
                            className={`px-4 py-2 rounded-xl text-[length:var(--type-body)] font-medium transition-all ${uiSurfaces.focusRing} ${
 isSelected
 ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] shadow-md'
 : `border border-slate-300 bg-[var(--brand-color-bg-container)] hover:border-brand-400 hover:bg-[var(--brand-color-bg-hover)] dark:border-slate-400/80 dark:hover:border-brand-500 ${uiSurfaces.text} ${uiSurfaces.textInteractiveHover}`
 }`}
                          >
                            <div className="flex flex-col items-center">
                              <span>{title}</span>
                              {subtitle ? (
                                <span className={`text-[length:var(--type-meta)] ${isSelected ? 'text-[var(--brand-color-primary-text)]' : uiSurfaces.textSecondary}`}>
                                  {subtitle}
                                </span>
                              ) : null}
                              <span className="mt-1">
                                {(() => {
                                  // 非正式会员的变体无价格 → "登录查看"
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
                <div className="mb-5 tabular-nums">
                  <div className="flex items-baseline gap-2 mb-1">
                    {!selectedHasPrice ? (
                      <span className="text-[length:var(--type-display-mobile)] font-medium text-[var(--brand-color-text-secondary)]">待报价</span>
                    ) : (
                      <>
                        <span className={`text-[length:var(--type-display-mobile)] font-medium ${selectedDisplay.showGuestDiscount || selectedVariant.promotion ? uiSurfaces.textInteractive : uiSurfaces.text}`}>
                          {formatPrice(selectedPrice)}
                        </span>
                        {selectedDisplay.strikethroughPrice ? (
                          <span className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] line-through">
                            {formatPrice(selectedDisplay.strikethroughPrice)}
                          </span>
                        ) : null}
                        {selectedVariant.salesUnit ? <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">/{selectedVariant.salesUnit}</span> : null}
                      </>
                    )}
                  </div>
                  {selectedHasPrice && selectedDisplay.strikethroughPrice && selectedDisplay.strikethroughPrice > selectedPrice ? (
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                      节省 {formatPrice(selectedDisplay.strikethroughPrice - selectedPrice)}
                    </p>
                  ) : null}
                  {selectedPointsBadge && (
                    <div
                      data-testid="product-points-badge"
                      className={`mt-2.5 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border px-3 py-1 text-[length:var(--type-meta)] font-medium tabular-nums ${POINTS_BADGE_TONE_CLASSES[selectedPointsBadge.badgeGroup]}`}
                    >
                      <span>{selectedPointsBadge.badgeLabel}</span>
                      {selectedPointsBadge.maxRedemptionCapPct > 0 && (
                        <span>最高抵扣 {selectedPointsBadge.maxRedemptionCapPct}%</span>
                      )}
                      {selectedPointsBadge.rebatePct > 0 && (
                        <span>实付返利 {selectedPointsBadge.rebatePct}%</span>
                      )}
                    </div>
                  )}
                </div>

                {selectedPromotionViews.length > 0 && (
                  <section aria-label="促销活动" className="mb-5 rounded-xl border border-brand-200/60 bg-brand-50/60 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.textInteractive}`}>促销活动</h3>
                        <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>加入购物车后，系统会实时核对活动条件</p>
                      </div>
                      <Tag className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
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
                            <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.text}`}>{rule.name}</p>
                            <p className={`mt-1 text-[length:var(--type-meta)] leading-5 ${uiSurfaces.textSecondary}`}>{rule.description}</p>
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-100" role="progressbar" aria-label={`${rule.name}活动进度`} aria-valuemin={0} aria-valuemax={thresholdQuantity} aria-valuenow={Math.min(currentQuantity, thresholdQuantity)}>
                              <div className="h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${progress}%` }} />
                            </div>
                            <div className={`mt-1.5 flex items-center justify-between gap-3 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                              <span>{message}</span>
                              <span className="shrink-0 font-medium tabular-nums">付费加购价 {formatPrice(rule.addonPrice)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

              {/* Add to cart */}
              <button
                onClick={handleToggleCart}
                disabled={!selectedVariant.inStock || selectedVariant.hazardous}
                className={`w-full py-3.5 rounded-xl font-medium text-[length:var(--type-card-title)] flex items-center justify-center gap-2 transition-all ${
 inCart
 ? `border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`
 : selectedVariant.hazardous
 ? 'bg-gray-200/80 backdrop-blur-sm text-[var(--brand-color-text-secondary)] cursor-not-allowed border border-gray-200/50'
 : selectedVariant.inStock
 ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] shadow-md hover:shadow-lg'
 : 'bg-gray-200/80 backdrop-blur-sm text-[var(--brand-color-text-secondary)] cursor-not-allowed border border-gray-200/50'
 }`}
              >
                {inCart ? (
                  <><Check className="w-5 h-5" /> {selectedHasPrice ? '已加入购物车' : '已加入询价清单'}</>
                ) : selectedVariant.hazardous ? (
                  <><AlertTriangle className="w-5 h-5" /> 危险化学品暂不可订购</>
                ) : (
                  <><ShoppingCart className="w-5 h-5" /> {!selectedHasPrice ? '加入询价清单' : selectedVariant.inStock ? '加入购物车' : '缺货'}</>
                )}
              </button>

              {inCart && (
                <button
                  onClick={() => router.push('/cart')}
                  className={`mt-2 w-full rounded-xl border border-brand-200/50 py-2.5 text-[length:var(--type-body)] font-medium transition-colors hover:bg-brand-50/80 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
                >
                  查看购物车 →
                </button>
              )}

            </div>
          </div>
        </div>

        {/* Related products */}
        {related.length > 0 && (
          <div className="mt-12">
            <h2 className="text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] text-gray-900 mb-5">同类产品推荐</h2>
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
                    <p className="text-[length:var(--type-meta)] text-gray-500 mb-1">{p.brand}</p>
                    <p className="text-[length:var(--type-body)] font-medium text-gray-800 line-clamp-2 mb-2 group-hover:text-[var(--brand-color-text-interactive-hover)] transition-colors">
                      {p.name}
                    </p>
                    <p className="text-[length:var(--type-body)] font-medium text-gray-900">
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
