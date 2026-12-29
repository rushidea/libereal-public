import { productPool, storefrontStock, variantPool, type Pool } from '@/lib/inventory/fulfillment-decision';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { Metadata } from 'next';
import type { Prisma } from '@prisma/client';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import {
  getCstBaseCatalogNumber,
  isCstCatalogSizeSibling,
  usesCatalogPrefixVariantFallback,
} from '@/lib/product-variant-lookup';
import { getStorefrontProductWhere, isStorefrontProductVisible, STOREFRONT_HIDDEN_HAZARDOUS } from '@/lib/product-visibility';
import { attachDisplayPrice, attachDisplayPrices, attachVariantsDisplayPrice, isProtectedBrandProduct, resolveBrandDisplayPolicy, resolveIsFormalMember, resolveProtectedBrandPolicySet } from '@/lib/product-display';
import { computeBrandDefaultPrice } from '@/lib/supplier-quote-policy';
import { getSafeProductDocumentUrl } from '@/lib/product-detail-content';
import { getProductImageUrl } from '@/lib/productImage';
import { MAX_PRODUCT_IMAGES } from '@/lib/product-application-images';
import { mergeProductReferenceImages } from '@/lib/product-reference-images';
import JsonLd from '@/components/JsonLd';
import { buildBreadcrumbListJsonLd, buildProductJsonLd } from '@/lib/seo/json-ld';
import { productCanonicalPath } from '@/lib/seo/public-urls';
import { decodeProductRouteParam } from '@/lib/product-href';
import { getProductDiscontinuedInfo, type ProductDiscontinuedNotice } from '@/lib/product-discontinued';
import { noindexFollowRobots, noindexRobots } from '@/lib/seo/robots';
import { canonicalSiteUrl, toAbsoluteCanonicalUrl } from '@/lib/site-url';
import { buildProductSeoDescription, buildProductSeoTitle } from '@/lib/seo/product-title';
import ProductDetailClient from './ProductDetailClient';
import { computeStorefrontPointsBadge } from '@/lib/storefront-points-badge';
import { Product } from '@/types/Product';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import { buildProductChoiceBreadcrumbItems } from '@/lib/product-breadcrumbs';
import { mergeProductPackageOptions, sortProductVariants } from '@/lib/product-variants';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ brand?: string; app?: string }>;
}

const productDetailSelect = {
  id: true,
  catalogNumber: true,
  name: true,
  brand: true,
  brandRecordId: true,
  subBrand: true,
  price: true,
  originalPrice: true,
  promotionalPrice: true,
  promotion: true,
  category: true,
  subcategory: true,
  type: true,
  spec: true,
  salesUnit: true,
  target: true,
  aliases: true,
  host: true,
  applications: true,
  reactivity: true,
  description: true,
  specificity: true,
  productUsage: true,
  speciesReactivity: true,
  speciesPredicted: true,
  inStock: true,
  stockQuantity: true,
  inventoryAccounts: productPool,
  deletedAt: true,
  leadTime: true,
  imageUrl: true,
  images: {
    take: MAX_PRODUCT_IMAGES,
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { id: true, url: true, application: true, applicationRaw: true, caption: true, kind: true, sortOrder: true },
  },
  casNumber: true,
  pricingMode: true,
  isListed: true,
  loginOnly: true,
  hazardous: true,
  cloneNumber: true,
  purity: true,
  molecularWeight: true,
  isoelectricPoint: true,
  concentration: true,
  cofaUrl: true,
  sdsUrl: true,
  pmids: true,
  storageTemp: true,
  storageBuffer: true,
  expiryDate: true,
  lotNumber: true,
  attributes: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { id: true, key: true, label: true, value: true, unit: true, sortOrder: true },
  },
  documents: {
    where: { type: { in: ['datasheet', 'manual'] } },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { id: true, type: true, title: true, url: true, language: true, sortOrder: true },
  },
  // costPrice: false — admin only
} satisfies Prisma.ProductSelect;

type ProductDetailRecord = Prisma.ProductGetPayload<{ select: typeof productDetailSelect }>;
type ProductChoice = Pick<ProductDetailRecord, 'id' | 'brand' | 'catalogNumber' | 'name'>;

async function findProductForDetail(rawId: string, brand?: string, canViewLoginOnly = false): Promise<{
  product: ProductDetailRecord | null;
  choices: ProductChoice[];
}> {
  const id = decodeProductRouteParam(rawId);
  const productById = await prisma.product.findUnique({
    where: { id },
    select: productDetailSelect,
  });

  if (productById && !isStorefrontProductVisible(productById, { canViewLoginOnly })) {
    return { product: null, choices: [] };
  }

  if (productById && (!brand || productById.brand === brand)) {
    return { product: productById, choices: [] };
  }

  const products = await prisma.product.findMany({
    where: {
      ...getStorefrontProductWhere(canViewLoginOnly),
      ...(brand ? { brand } : {}),
      catalogNumber: id,
    },
    orderBy: { createdAt: 'asc' },
    ...(brand ? { take: 1 } : {}),
    select: productDetailSelect,
  });

  if (!brand && products.length > 1) {
    return {
      product: null,
      choices: products.map((product) => ({
        id: product.id,
        brand: product.brand,
        catalogNumber: product.catalogNumber,
        name: product.name,
      })),
    };
  }

  return { product: products[0] ?? null, choices: [] };
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const decodedId = decodeProductRouteParam(id);
  const { brand } = await searchParams;
  const canViewLoginOnly = await resolveIsFormalMember();
  const { product, choices } = await findProductForDetail(decodedId, brand, canViewLoginOnly);

  if (choices.length > 0) {
    return {
      title: { absolute: `${decodedId} | 选择品牌` },
      description: `货号 ${decodedId} 对应多个品牌，请选择品牌后查看产品详情。`,
      robots: noindexFollowRobots,
    };
  }

  if (!product) notFound();

  const title = buildProductSeoTitle(product.name, product.brand, product.catalogNumber);
  const description = buildProductSeoDescription({
    name: product.name,
    brand: product.brand,
    catalogNumber: product.catalogNumber,
    description: product.description,
    category: product.category,
    target: product.target,
    spec: product.spec,
  });
  if (product.loginOnly || product.hazardous) {
    return {
      title: { absolute: title },
      description,
      robots: noindexRobots,
    };
  }
  const canonicalUrl = canonicalSiteUrl(productCanonicalPath(product.catalogNumber, product.brand));
  const productImagePath = getProductImageUrl({
    imageUrl: product.imageUrl ?? undefined,
    category: product.category ?? undefined,
    subcategory: product.subcategory ?? undefined,
  });
  const productImageUrl = productImagePath ? toAbsoluteCanonicalUrl(productImagePath) : undefined;

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'website',
      locale: 'zh_CN',
      url: canonicalUrl,
      title,
      description,
      ...(productImageUrl ? { images: [{ url: productImageUrl, alt: product.name }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(productImageUrl ? { images: [productImageUrl] } : {}),
    },
  };
}

export default async function ProductDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const decodedId = decodeProductRouteParam(id);
  const { brand, app } = await searchParams;
  const canViewLoginOnly = await resolveIsFormalMember();

  const { product, choices } = await findProductForDetail(decodedId, brand, canViewLoginOnly);

  if (choices.length > 0) {
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader showNav />
        <div className="mx-auto w-full max-w-7xl px-4">
          <Breadcrumb items={buildProductChoiceBreadcrumbItems(decodedId)} />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center px-4">
          <div className={`w-full max-w-md rounded-brand-lg p-6 ${uiSurfaces.panelStrong}`}>
            <h2 className={`mb-2 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>请选择品牌</h2>
            <p className={`mb-5 text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>货号 {decodedId} 对应多个品牌。</p>
            <div className="space-y-2">
              {choices.map((choice) => (
                <Link
                  key={choice.id}
                  href={`/products/${encodeURIComponent(choice.catalogNumber)}?brand=${encodeURIComponent(choice.brand)}`}
                  className={`block rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3 text-[length:var(--type-body)] transition-colors hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--brand-color-primary-bg)] ${uiSurfaces.focusRing}`}
                >
                  <span className={`block font-medium ${uiSurfaces.titleText}`}>{choice.brand}</span>
                  <span className={`mt-1 block text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>{choice.name}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!product) notFound();

  // Extract base SKU and find all variants
  // CST: T/S/L suffix via catalog prefix fallback; Biosharp etc.: ProductVariant table only.
  // Labselect must not use startsWith(catalogNumber) — it merges unrelated SKUs
  // (FT-10 → FT-100/FT-1000, FT-1000 → FT-1000W).
  const baseSku = usesCatalogPrefixVariantFallback(product.brand)
    ? getCstBaseCatalogNumber(product.catalogNumber)
    : product.catalogNumber;

  const [productCostMeta, productVariants] = await Promise.all([
    prisma.product.findUnique({
      where: { id: product.id },
      select: {
        costPrice: true,
        costTaxBasis: true,
        costVatRate: true,
      },
    }),
    prisma.productVariant.findMany({
      where: { productId: product.id, isActive: true },
      orderBy: { catalogNumber: 'asc' },
      select: {
        id: true,
        catalogNumber: true,
        spec: true,
        price: true,
        originalPrice: true,
        promotionalPrice: true,
        costPrice: true,
        costTaxBasis: true,
        costVatRate: true,
        baseQuantity: true,
        salesUnit: true,
        inventoryAccounts: variantPool,
      },
    }),
  ]);

  const variantCostMetaMap = new Map<
    string,
    {
      costPrice: number | null;
      costTaxBasis: string | null;
      costVatRate: number | null;
      baseQuantity: number;
    }
  >();

  const baseAccount = product.inventoryAccounts?.[0];
  const baseStock = baseAccount ? storefrontStock(baseAccount) : { stockQuantity: product.stockQuantity, inStock: product.inStock };
  let variants: Array<Partial<Pool> & {
    id: string;
    variantId?: string;
    name: string;
    catalogNumber: string;
    brand: string;
    price: number;
    pricingMode: string;
    category: string | null;
    subcategory: string | null;
    type: string | null;
    spec: string | null;
    target: string | null;
    host: string | null;
    applications: string;
    reactivity: string;
    description: string | null;
    inStock: boolean;
    originalPrice: number | null;
    promotionalPrice: number | null;
    promotion: boolean;
    subBrand: string | null;
    hazardous: boolean;
    salesUnit: string | null;
    stockQuantity: number;
    leadTime: string | null;
  }> = [];

  if (productVariants.length > 0) {
    for (const v of productVariants) {
      variantCostMetaMap.set(v.id, {
        costPrice: v.costPrice ?? null,
        costTaxBasis: v.costTaxBasis ?? null,
        costVatRate: v.costVatRate ?? null,
        baseQuantity: v.baseQuantity ?? 1,
      });
    }
    variants = sortProductVariants(productVariants.map((v) => {
      const account = v.inventoryAccounts?.[0];
      const variantHasPrice = v.price > 0 || (v.promotionalPrice != null && v.promotionalPrice > 0);
      return {
        id: product.id,
        variantId: v.id,
        name: product.name,
        catalogNumber: v.catalogNumber,
        brand: product.brand,
        price: v.price,
        pricingMode: product.pricingMode === 'inquiry' ? 'inquiry' : (variantHasPrice ? 'fixed' : 'inquiry'),
        category: product.category,
        subcategory: product.subcategory,
        type: product.type,
        spec: v.spec || product.spec,
        target: product.target,
        host: product.host,
        applications: product.applications,
        reactivity: product.reactivity,
        description: product.description,
        ...(account ? storefrontStock(account) : baseStock),
        originalPrice: v.originalPrice,
        promotionalPrice: v.promotionalPrice,
        promotion: product.promotion,
        subBrand: product.subBrand,
        hazardous: product.hazardous,
        salesUnit: v.salesUnit ?? product.salesUnit,
        leadTime: product.leadTime,
      };
    }), product.brand);
  } else if (usesCatalogPrefixVariantFallback(product.brand)) {
    // 2) CST only: startsWith base SKU, then keep T/S/L size siblings
    const rows = await prisma.product.findMany({
      where: {
        catalogNumber: { startsWith: baseSku },
        brand: product.brand,
        ...getStorefrontProductWhere(canViewLoginOnly),
      },
      include: { inventoryAccounts: productPool },
      orderBy: { catalogNumber: 'asc' },
    });
    variants = sortProductVariants(rows.filter((row) =>
      isCstCatalogSizeSibling(product.catalogNumber, row.catalogNumber),
    ).map(row => ({ ...row, ...(row.inventoryAccounts?.[0] ? storefrontStock(row.inventoryAccounts[0]) : {}) })), product.brand);
    for (const row of variants) {
      const sibling = row as typeof row & {
        costPrice?: number | null;
        costTaxBasis?: string | null;
        costVatRate?: number | null;
      };
      variantCostMetaMap.set(row.id, {
        costPrice: sibling.costPrice ?? null,
        costTaxBasis: sibling.costTaxBasis ?? null,
        costVatRate: sibling.costVatRate ?? null,
        baseQuantity: 1,
      });
    }
  }

  const parsedProduct: Product = {
    id: product.id,
    name: product.name,
    catalogNumber: product.catalogNumber,
    brand: product.brand,
    price: product.price,
    pricingMode: product.pricingMode === 'inquiry' ? 'inquiry' : 'fixed',
    category: product.category ?? undefined,
    subcategory: product.subcategory ?? undefined,
    type: product.type ?? undefined,
    spec: product.spec ?? undefined,
    target: product.target ?? undefined,
    aliases: product.aliases ?? undefined,
    host: product.host ?? undefined,
    applications: JSON.parse(product.applications),
    reactivity: JSON.parse(product.reactivity),
    description: product.description ?? undefined,
    specificity: product.specificity ?? undefined,
    productUsage: product.productUsage ?? undefined,
    speciesReactivity: product.speciesReactivity ?? undefined,
    speciesPredicted: product.speciesPredicted ?? undefined,
    storageTemp: product.storageTemp ?? undefined,
    storageBuffer: product.storageBuffer ?? undefined,
    imageUrl: product.imageUrl ?? undefined,
    leadTime: product.leadTime ?? undefined,
    cloneNumber: product.cloneNumber ?? undefined,
    purity: product.purity ?? undefined,
    molecularWeight: product.molecularWeight ?? undefined,
    concentration: product.concentration ?? undefined,
    cofaUrl: product.cofaUrl ?? undefined,
    sdsUrl: product.sdsUrl ?? undefined,
    casNumber: product.casNumber ?? undefined,
    pmids: JSON.parse(product.pmids),
    attributes: product.attributes,
    documents: product.documents?.filter(({ url }) => getSafeProductDocumentUrl(url) !== null),
    originalPrice: product.originalPrice ?? undefined,
    promotionalPrice: product.promotionalPrice ?? undefined,
    promotion: product.promotion,
    subBrand: product.subBrand ?? undefined,
    hazardous: !!product.hazardous,
    loginOnly: !!product.loginOnly,
    salesUnit: product.salesUnit ?? undefined,
    ...baseStock,
  };

  const parsedVariants: Product[] = variants.map(p => ({
    id: p.id,
    variantId: p.variantId,
    name: p.name,
    catalogNumber: p.catalogNumber,
    brand: p.brand,
    price: p.price,
    pricingMode: p.pricingMode === 'inquiry' ? 'inquiry' : 'fixed',
    category: p.category ?? undefined,
    subcategory: p.subcategory ?? undefined,
    type: p.type ?? undefined,
    spec: p.spec ?? undefined,
    target: p.target ?? undefined,
    host: p.host ?? undefined,
    applications: JSON.parse(p.applications),
    reactivity: JSON.parse(p.reactivity),
    description: p.description ?? undefined,
    inStock: p.inStock,
    originalPrice: p.originalPrice ?? undefined,
    promotionalPrice: p.promotionalPrice ?? undefined,
    promotion: p.promotion,
    subBrand: p.subBrand ?? undefined,
    hazardous: !!p.hazardous,
    salesUnit: p.salesUnit ?? undefined,
    stockQuantity: p.stockQuantity,
    stockMode: p.stockMode, availableQuantity: p.availableQuantity, supplierStatus: p.supplierStatus,
    supplierQuantity: p.supplierQuantity, supplierLeadTime: p.supplierLeadTime,
    leadTime: p.leadTime ?? undefined,
  }));

  const relatedVariants = parsedVariants.filter((variant) => variant.variantId || variant.id !== parsedProduct.id);

  const relatedProducts = await prisma.product.findMany({
    where: {
      category: product.category,
      catalogNumber: { not: product.catalogNumber },
      ...STOREFRONT_HIDDEN_HAZARDOUS,
    },
    include: { inventoryAccounts: productPool },
    take: 4,
  });

  const parsedRelated: Product[] = relatedProducts.map(p => ({
    id: p.id,
    name: p.name,
    catalogNumber: p.catalogNumber,
    brand: p.brand,
    price: p.price,
    pricingMode: p.pricingMode === 'inquiry' ? 'inquiry' : 'fixed',
    category: p.category ?? undefined,
    subcategory: p.subcategory ?? undefined,
    type: p.type ?? undefined,
    spec: p.spec ?? undefined,
    target: p.target ?? undefined,
    host: p.host ?? undefined,
    applications: JSON.parse(p.applications),
    reactivity: JSON.parse(p.reactivity),
    description: p.description ?? undefined,
    inStock: p.inStock,
    stockQuantity: p.stockQuantity, leadTime: p.leadTime ?? undefined,
    ...(p.inventoryAccounts?.[0] ? storefrontStock(p.inventoryAccounts[0]) : {}),
    originalPrice: p.originalPrice ?? undefined,
    promotionalPrice: p.promotionalPrice ?? undefined,
    promotion: p.promotion,
    subBrand: p.subBrand ?? undefined,
    imageUrl: p.imageUrl ?? undefined,
  }));

  // 方案③：服务端按请求者状态计算展示价，剥离 price/originalPrice/promotionalPrice 原始价。
  // 变体走 attachVariantsDisplayPrice：非正式会员仅对具备目录价的规格展示目录价（不泄露会员/促销价）。
  const isFormalMember = await resolveIsFormalMember();
  const protectedBrands = await resolveProtectedBrandPolicySet();
  const brandPolicy = resolveBrandDisplayPolicy(product, protectedBrands);
  const productInquiryOnly = product.pricingMode === 'inquiry' || Boolean(product.loginOnly) || isProtectedBrandProduct(product, protectedBrands);
  const effectivePricingMode: 'fixed' | 'inquiry' = productInquiryOnly || product.pricingMode === 'inquiry' ? 'inquiry' : 'fixed';
  const brandDefaultPrice = !productInquiryOnly && brandPolicy?.defaultDiscountRate != null
    ? computeBrandDefaultPrice(product.originalPrice, brandPolicy.defaultDiscountRate)
    : null;
  const baseProductPrice =
    product.promotionalPrice && product.promotionalPrice > 0
      ? product.promotionalPrice
      : (brandDefaultPrice ?? product.price);
  const rawDisplayProduct = attachDisplayPrice({ ...parsedProduct, brandRecordId: product.brandRecordId, pricingMode: effectivePricingMode }, isFormalMember, protectedBrands);
  const displayProduct = {
    ...rawDisplayProduct,
    pointsBadge: computeStorefrontPointsBadge({
      salePriceYuan: rawDisplayProduct.displayPrice?.hasPrice ? rawDisplayProduct.displayPrice.salePrice : null,
      productCostYuan: productCostMeta?.costPrice ?? null,
      productPriceYuan: baseProductPrice,
      costTaxBasis: productCostMeta?.costTaxBasis ?? null,
      costVatRate: productCostMeta?.costVatRate ?? null,
      pricingMode: effectivePricingMode,
    }),
  };
  const legacyBlanketInquiry = productInquiryOnly && !brandPolicy;
  const variantInquiryOnly = product.pricingMode === 'inquiry' || Boolean(product.loginOnly) || legacyBlanketInquiry;
  const rawDisplayVariants = attachVariantsDisplayPrice(
    relatedVariants,
    isFormalMember && !variantInquiryOnly,
    undefined,
    { inquiryOnly: variantInquiryOnly, brandPolicy, parentOriginalPrice: product.originalPrice },
  );
  const displayVariants = rawDisplayVariants.map((variant) => {
    const meta = variantCostMetaMap.get(variant.variantId ?? variant.id);
    return {
      ...variant,
      pointsBadge: computeStorefrontPointsBadge({
        salePriceYuan: variant.displayPrice?.hasPrice ? variant.displayPrice.salePrice : null,
        variantId: variant.variantId ?? null,
        variantCostYuan: meta?.costPrice ?? null,
        productCostYuan: variant.variantId ? (productCostMeta?.costPrice ?? null) : (meta?.costPrice ?? null),
        productPriceYuan: baseProductPrice,
        variantBaseQuantity: meta?.baseQuantity ?? 1,
        costTaxBasis: meta?.costTaxBasis ?? productCostMeta?.costTaxBasis ?? null,
        costVatRate: meta?.costVatRate ?? productCostMeta?.costVatRate ?? null,
        pricingMode: effectivePricingMode,
      }),
    };
  });
  const displayRelated = attachDisplayPrices(
    parsedRelated.map((item, index) => ({ ...item, brandRecordId: relatedProducts[index].brandRecordId })),
    isFormalMember,
    protectedBrands,
  );
  const guestDisplayPrice = attachDisplayPrice(
    { ...parsedProduct, brandRecordId: product.brandRecordId, pricingMode: effectivePricingMode },
    false,
    protectedBrands,
  ).displayPrice;
  const guestVariantPrices = variantInquiryOnly
    ? []
    : attachVariantsDisplayPrice(
        relatedVariants,
        false,
        undefined,
        { inquiryOnly: variantInquiryOnly, brandPolicy, parentOriginalPrice: product.originalPrice },
      )
        .map((variant) => (variant.displayPrice?.hasPrice ? variant.displayPrice.salePrice : null))
        .filter((price): price is number => price !== null && Number.isFinite(price) && price > 0);
  const includesBasePackage = mergeProductPackageOptions(product, productVariants).some((option) => !option.id);
  const canonicalPath = productCanonicalPath(product.catalogNumber, product.brand);
  const discontinuedInfo = getProductDiscontinuedInfo(product.attributes);
  let discontinuedNotice: ProductDiscontinuedNotice | undefined;
  if (discontinuedInfo.isDiscontinued) {
    let replacementProduct: ProductDiscontinuedNotice['replacementProduct'] = null;
    if (discontinuedInfo.replacementCatalogNumber) {
      const replacement = await prisma.product.findFirst({
        where: {
          ...getStorefrontProductWhere(canViewLoginOnly),
          brand: product.brand,
          catalogNumber: discontinuedInfo.replacementCatalogNumber,
        },
        select: { id: true, catalogNumber: true, name: true, brand: true },
      });
      if (replacement) {
        replacementProduct = {
          id: replacement.id,
          catalogNumber: replacement.catalogNumber,
          name: replacement.name,
          href: productCanonicalPath(replacement.catalogNumber, replacement.brand),
        };
      }
    }
    discontinuedNotice = {
      isDiscontinued: true,
      replacementCatalogNumber: discontinuedInfo.replacementCatalogNumber,
      replacementProduct,
    };
  }
  const referenceImages = mergeProductReferenceImages(product.imageUrl, product.images);
  const productImage = getProductImageUrl({
    imageUrl: product.imageUrl ?? undefined,
    category: product.category ?? undefined,
    subcategory: product.subcategory ?? undefined,
  });
  const suppressSeoIndexing = Boolean(product.loginOnly || product.hazardous);
  const productJsonLd = suppressSeoIndexing
    ? null
    : buildProductJsonLd({
        name: product.name,
        brand: product.brand,
        catalogNumber: product.catalogNumber,
        description: product.description,
        imageUrl: productImage,
        canonicalPath,
        inStock: baseStock.inStock,
        pricingMode: effectivePricingMode,
        guestDisplayPrice,
        variantPrices: guestVariantPrices,
      });

  return (
    <>
      {productJsonLd ? <JsonLd data={productJsonLd} /> : null}
      {suppressSeoIndexing ? null : (
        <JsonLd
          data={buildBreadcrumbListJsonLd([
            { name: '首页', path: '/' },
            { name: '产品中心', path: '/products' },
            ...(product.category
              ? [{ name: product.category, path: `/products/catalog?cat=${encodeURIComponent(product.category)}` }]
              : []),
            ...(product.category && product.subcategory
              ? [{ name: product.subcategory, path: `/products/catalog?cat=${encodeURIComponent(product.category)}&sub=${encodeURIComponent(product.subcategory)}` }]
              : []),
            { name: product.name },
          ])}
        />
      )}
      <ProductDetailClient
        key={canonicalPath}
        product={displayProduct}
        variants={displayVariants as Product[]}
        related={displayRelated as Product[]}
        referenceImages={referenceImages}
        initialApplication={app}
        includesBasePackage={includesBasePackage}
        discontinuedNotice={discontinuedNotice}
      />
    </>
  );
}
