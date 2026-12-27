import type { Prisma } from '@prisma/client';
import { brandDescriptions } from '@/data/brands';
import { productCategories } from '@/data/categories';
import { canonicalizeCategoryName, uniqueCanonicalSubcategory } from '@/data/category-aliases';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { MAX_PRODUCT_IMAGE_CAPTION_LENGTH, MAX_PRODUCT_IMAGES } from '@/lib/product-application-images';
import {
  normalizeApplicationToken,
  PRODUCT_ATTRIBUTE_FACET_REGISTRY,
  type ProductAttributeFacetKey,
} from '@/lib/product-facet-profiles';
import { isValidProductImageUrl } from '@/lib/productImage';
import { redactBrainV2 } from './brain-v2-redaction';
import { BrainV2Error } from './brain-v2-route';

type Db = Prisma.TransactionClient;

export const CANONICAL_CLONALITY_VALUES = ['单克隆抗体', '多克隆抗体'] as const;

export const CANONICAL_APPLICATION_TOKENS = [
  'WB',
  'Simple Western',
  'ELISA',
  'IHC',
  'IHC-P',
  'IHC-Fr',
  'mIHC',
  'IF/ICC',
  'IP',
  'Flow Cytometry',
  'ChIP',
  'ChIP-seq',
  'CUT&RUN',
  'CUT&Tag',
  'Dot Blot',
  'Functional Studies',
  'Mass Spectrometry',
  'Peptide Array',
  'Single Cell Analysis',
  'eCLIP',
] as const;

const CLONALITY_MONOCLONAL = new Set([
  'monoclonal',
  'mab',
  'monoclonal antibody',
  'recombinant monoclonal',
  'recombinant monoclonal antibody',
  '单抗',
  '单克隆',
  '单克隆抗体',
  '重组单抗',
  '重组单克隆抗体',
]);

const CLONALITY_POLYCLONAL = new Set([
  'polyclonal',
  'pab',
  'polyclonal antibody',
  'recombinant polyclonal',
  'recombinant polyclonal antibody',
  '多抗',
  '多克隆',
  '多克隆抗体',
  '重组多抗',
  '重组多克隆抗体',
]);

const INTERNAL_DOMAIN_RE = /^(?:localhost|(?:.+\.)?(?:local|internal|localhost|invalid|test))$/i;
const DOTTED_IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function isSafePublicHttpsUrlBase(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1_000) return false;
  if (redactBrainV2(trimmed) !== trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host.includes('.')) return false;
    if (host.startsWith('[') || host.endsWith(']')) return false;
    if (DOTTED_IPV4_RE.test(host)) return false;
    if (INTERNAL_DOMAIN_RE.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSafePublicHttpsImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return isSafePublicHttpsUrlBase(trimmed) && isValidProductImageUrl(trimmed);
}

export function isSafePublicHttpsDocumentUrl(raw: string): boolean {
  return isSafePublicHttpsUrlBase(raw);
}

export function validateExternalImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!isSafePublicHttpsImageUrl(trimmed)) {
    throw new BrainV2Error(400, 'INVALID_EXTERNAL_IMAGE_URL');
  }
  return trimmed;
}

export function validateExternalDocumentUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!isSafePublicHttpsDocumentUrl(trimmed)) {
    throw new BrainV2Error(400, 'INVALID_EXTERNAL_DOCUMENT_URL');
  }
  return trimmed;
}

export type HarnessImageInput = {
  url: string;
  application?: string | null;
  applicationRaw?: string | null;
  caption?: string | null;
  kind?: 'validation' | 'packshot' | 'gallery';
  sortOrder?: number;
};

export function normalizeHarnessImages(images: readonly HarnessImageInput[]) {
  if (images.length > MAX_PRODUCT_IMAGES) {
    throw new BrainV2Error(400, 'INVALID_EXTERNAL_IMAGE_URL');
  }
  const deduped = new Set<string>();
  return images.map((img, index) => {
    const url = validateExternalImageUrl(img.url);
    if (deduped.has(url)) {
      throw new BrainV2Error(400, 'INVALID_EXTERNAL_IMAGE_URL');
    }
    deduped.add(url);
    const applicationRaw = img.applicationRaw?.trim() || (img.application?.trim() || null);
    const normalizedApp = img.application?.trim() ? normalizeApplicationToken(img.application) : null;
    if (img.application?.trim() && !normalizedApp) {
      throw new BrainV2Error(400, 'INVALID_PRODUCT_ATTRIBUTE');
    }
    const caption = img.caption?.trim() || null;
    if (caption && caption.length > MAX_PRODUCT_IMAGE_CAPTION_LENGTH) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    return {
      url,
      application: normalizedApp,
      applicationRaw: applicationRaw ? applicationRaw.slice(0, 100) : null,
      caption,
      kind: img.kind ?? 'validation',
      sortOrder: img.sortOrder ?? index,
    };
  });
}

export function validateCanonicalCatalogTaxonomy(input: {
  category: string | null | undefined;
  subcategory: string | null | undefined;
  type?: string | null | undefined;
}): { category: string; subcategory: string; type: string | null } {
  const rawCategory = (input.category ?? '').trim();
  const rawSubcategory = (input.subcategory ?? '').trim();
  const rawType = (input.type ?? '').trim();
  if (!rawCategory || !rawSubcategory) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_TAXONOMY');
  }
  const canonicalCategory = canonicalizeCategoryName(rawCategory);
  const categoryNode = productCategories.find(entry => entry.name === canonicalCategory);
  if (!categoryNode) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_TAXONOMY');
  }
  const canonicalSub = uniqueCanonicalSubcategory(rawSubcategory) ?? rawSubcategory;
  const subNode = categoryNode.sub.find(entry => entry.name === rawSubcategory || entry.name === canonicalSub);
  if (!subNode) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_TAXONOMY');
  }
  if (rawType) {
    if (subNode.child?.length && !subNode.child.includes(rawType)) {
      throw new BrainV2Error(400, 'INVALID_PRODUCT_TAXONOMY');
    }
    return { category: categoryNode.name, subcategory: subNode.name, type: rawType };
  }
  return { category: categoryNode.name, subcategory: subNode.name, type: null };
}

export function findBrandDescriptor(brand: string) {
  const needle = brand.trim().toLowerCase();
  if (!needle) return null;
  for (const [key, info] of Object.entries(brandDescriptions)) {
    if (
      key.toLowerCase() === needle
      || info.name.toLowerCase() === needle
      || (info.aliases ?? []).some(alias => alias.toLowerCase() === needle)
    ) {
      return { key, info };
    }
  }
  return null;
}

export function getBrandSubBrands(brand: string): string[] {
  const found = findBrandDescriptor(brand);
  return found ? (found.info.subBrands ?? []).map(sub => sub.name) : [];
}

export function validateCanonicalSubBrand(brand: string, subBrand: string | null | undefined): string | null {
  const trimmed = (subBrand ?? '').trim();
  if (!trimmed) return null;
  const brandTrimmed = brand.trim();
  if (trimmed.toLowerCase() === brandTrimmed.toLowerCase()) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_SUBBRAND');
  }
  const found = findBrandDescriptor(brandTrimmed);
  if (!found) {
    return trimmed;
  }
  const allowed = found.info.subBrands ?? [];
  if (allowed.length === 0) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_SUBBRAND');
  }
  const matched = allowed.find(entry => entry.name.toLowerCase() === trimmed.toLowerCase());
  if (!matched) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_SUBBRAND');
  }
  return matched.name;
}

export type HarnessAttributeInput = {
  key: ProductAttributeFacetKey;
  value: string;
  unit?: string | null;
};

export function normalizeHarnessAttributeValue(key: ProductAttributeFacetKey, rawValue: string): string {
  const trimmed = rawValue.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > 160) {
    throw new BrainV2Error(400, 'INVALID_PRODUCT_ATTRIBUTE');
  }
  if (key === 'clonality') {
    const lower = trimmed.toLowerCase();
    if (CLONALITY_MONOCLONAL.has(lower)) return '单克隆抗体';
    if (CLONALITY_POLYCLONAL.has(lower)) return '多克隆抗体';
    throw new BrainV2Error(400, 'INVALID_PRODUCT_ATTRIBUTE');
  }
  return trimmed;
}

export async function normalizeAndSyncHarnessAttributes(
  tx: Db,
  productId: string,
  attributes: readonly HarnessAttributeInput[],
): Promise<{ rows: Array<{ key: string; value: string; unit: string | null }>; changed: boolean }> {
  const facetKeys = Object.keys(PRODUCT_ATTRIBUTE_FACET_REGISTRY);
  const existingRows = await tx.productAttribute.findMany({
    where: { productId },
    select: { id: true, key: true, value: true, unit: true, source: true },
  });
  const productFieldKeys = new Set(
    existingRows
      .filter(r => r.source === 'product_fields')
      .map(r => `${r.key}\0${r.value}`),
  );
  const replaceableWhere: Prisma.ProductAttributeWhereInput = {
    productId,
    OR: [
      { source: 'harness_v2' },
      {
        key: { in: facetKeys },
        OR: [{ source: null }, { source: { not: 'product_fields' } }],
      },
    ],
  };
  const previousReplaceable = existingRows.filter(
    r => r.source === 'harness_v2' || (facetKeys.includes(r.key) && r.source !== 'product_fields'),
  );
  const seen = new Set<string>();
  const rows: Array<{
    productId: string;
    key: string;
    label: string;
    value: string;
    normalizedValue: string;
    unit: string | null;
    source: string;
    sortOrder: number;
  }> = [];
  for (const attr of attributes) {
    if (!Object.hasOwn(PRODUCT_ATTRIBUTE_FACET_REGISTRY, attr.key)) {
      throw new BrainV2Error(400, 'INVALID_PRODUCT_ATTRIBUTE');
    }
    const value = normalizeHarnessAttributeValue(attr.key, attr.value);
    const dedupeKey = `${attr.key}\0${value}`;
    if (seen.has(dedupeKey) || productFieldKeys.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const unit = attr.unit?.trim() || null;
    rows.push({
      productId,
      key: attr.key,
      label: PRODUCT_ATTRIBUTE_FACET_REGISTRY[attr.key],
      value,
      normalizedValue: value.trim().toLocaleLowerCase(),
      unit,
      source: 'harness_v2',
      sortOrder: rows.length,
    });
  }
  const normalizeSig = (list: ReadonlyArray<{ key: string; value: string; unit: string | null }>) =>
    JSON.stringify(
      [...list]
        .map(r => ({ key: r.key, value: r.value, unit: r.unit ?? null }))
        .sort((a, b) => a.key.localeCompare(b.key) || a.value.localeCompare(b.value) || (a.unit ?? '').localeCompare(b.unit ?? '')),
    );
  const changed = normalizeSig(previousReplaceable) !== normalizeSig(rows);
  if (!changed) {
    return { rows: rows.map(r => ({ key: r.key, value: r.value, unit: r.unit })), changed: false };
  }
  await tx.productAttribute.deleteMany({ where: replaceableWhere });
  if (rows.length > 0) {
    await tx.productAttribute.createMany({ data: rows });
  }
  return { rows: rows.map(r => ({ key: r.key, value: r.value, unit: r.unit })), changed: true };
}

export function hashProductSnapshot(
  product: {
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
    isListed: boolean;
    pricingMode: string;
    price: number;
    originalPrice: number | null;
    promotionalPrice: number | null;
    minimumSalePrice: number | null;
    costPrice: number | null;
    costTaxBasis: string | null;
    costVatRate: number | null;
    imageUrl: string | null;
    updatedAt: Date;
  },
  variants: ReadonlyArray<{
    id: string;
    catalogNumber: string;
    spec: string;
    isActive: boolean;
    price: number;
    originalPrice: number | null;
    promotionalPrice: number | null;
    minimumSalePrice: number | null;
    costPrice: number | null;
    costTaxBasis: string | null;
    costVatRate: number | null;
  }>,
  images: ReadonlyArray<{
    id: string;
    url: string;
    application: string | null;
    caption: string | null;
    kind: string;
    sortOrder: number;
  }>,
  attributes: ReadonlyArray<{
    key: string;
    value: string;
    unit: string | null;
    source: string | null;
  }>,
): string {
  return pricingContentHash({
    subject: 'catalog_product',
    id: product.id,
    catalogNumber: product.catalogNumber,
    name: product.name,
    brand: product.brand,
    subBrand: product.subBrand,
    category: product.category,
    subcategory: product.subcategory,
    type: product.type,
    spec: product.spec,
    salesUnit: product.salesUnit,
    isListed: product.isListed,
    pricingMode: product.pricingMode,
    price: product.price,
    originalPrice: product.originalPrice,
    promotionalPrice: product.promotionalPrice,
    minimumSalePrice: product.minimumSalePrice,
    costPrice: product.costPrice,
    costTaxBasis: product.costTaxBasis,
    costVatRate: product.costVatRate,
    imageUrl: product.imageUrl,
    updatedAt: product.updatedAt.toISOString(),
    variants: [...variants]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(v => ({
        id: v.id,
        catalogNumber: v.catalogNumber,
        spec: v.spec,
        isActive: v.isActive,
        price: v.price,
        originalPrice: v.originalPrice,
        promotionalPrice: v.promotionalPrice,
        minimumSalePrice: v.minimumSalePrice,
        costPrice: v.costPrice,
        costTaxBasis: v.costTaxBasis,
        costVatRate: v.costVatRate,
      })),
    images: [...images]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
      .map(img => ({
        id: img.id,
        url: img.url,
        application: img.application,
        caption: img.caption,
        kind: img.kind,
        sortOrder: img.sortOrder,
      })),
    attributes: [...attributes]
      .sort((a, b) => a.key.localeCompare(b.key) || a.value.localeCompare(b.value) || (a.source ?? '').localeCompare(b.source ?? ''))
      .map(a => ({ key: a.key, value: a.value, unit: a.unit, source: a.source })),
  });
}

export async function brainV2ProductVersion(tx: Db, productId: string): Promise<string> {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      catalogNumber: true,
      name: true,
      brand: true,
      subBrand: true,
      category: true,
      subcategory: true,
      type: true,
      spec: true,
      salesUnit: true,
      isListed: true,
      pricingMode: true,
      price: true,
      originalPrice: true,
      promotionalPrice: true,
      minimumSalePrice: true,
      costPrice: true,
      costTaxBasis: true,
      costVatRate: true,
      imageUrl: true,
      updatedAt: true,
      variants: {
        select: {
          id: true,
          catalogNumber: true,
          spec: true,
          isActive: true,
          price: true,
          originalPrice: true,
          promotionalPrice: true,
          minimumSalePrice: true,
          costPrice: true,
          costTaxBasis: true,
          costVatRate: true,
        },
      },
      images: {
        select: { id: true, url: true, application: true, caption: true, kind: true, sortOrder: true },
      },
      attributes: {
        select: { key: true, value: true, unit: true, source: true },
      },
    },
  });
  if (!product) throw new BrainV2Error(404, 'PRODUCT_NOT_FOUND');
  return hashProductSnapshot(product, product.variants, product.images, product.attributes);
}

export function hashInventoryAccountSnapshot(
  productId: string,
  variantId: string | null,
  account: {
    id: string;
    stockMode: string;
    actualQuantity: number;
    availableQuantity: number;
    reservedQuantity: number;
    inboundQuantity: number;
    updatedAt: Date;
  } | null,
  batches: ReadonlyArray<{
    id: string;
    batchNumber: string;
    status: string;
    receiptType: string;
    quantity: number;
    reservedQuantity: number;
    expiryDate: Date | null;
    supplierRef: string | null;
    updatedAt: Date;
  }> = [],
): string {
  if (!account) {
    return pricingContentHash({
      subject: 'inventory_account',
      productId,
      variantId,
      exists: false,
    });
  }
  return pricingContentHash({
    subject: 'inventory_account',
    id: account.id,
    productId,
    variantId,
    stockMode: account.stockMode,
    actualQuantity: account.actualQuantity,
    availableQuantity: account.availableQuantity,
    reservedQuantity: account.reservedQuantity,
    inboundQuantity: account.inboundQuantity,
    updatedAt: account.updatedAt.toISOString(),
    batches: [...batches]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(b => ({
        id: b.id,
        batchNumber: b.batchNumber,
        status: b.status,
        receiptType: b.receiptType,
        quantity: b.quantity,
        reservedQuantity: b.reservedQuantity,
        expiryDate: b.expiryDate?.toISOString() ?? null,
        supplierRef: b.supplierRef,
        updatedAt: b.updatedAt.toISOString(),
      })),
  });
}

export async function brainV2InventoryVersion(tx: Db, productId: string, variantId: string | null): Promise<string> {
  const account = await tx.inventoryAccount.findFirst({
    where: { productId, variantId },
    select: {
      id: true,
      stockMode: true,
      actualQuantity: true,
      availableQuantity: true,
      reservedQuantity: true,
      inboundQuantity: true,
      updatedAt: true,
      batches: {
        select: {
          id: true,
          batchNumber: true,
          status: true,
          receiptType: true,
          quantity: true,
          reservedQuantity: true,
          expiryDate: true,
          supplierRef: true,
          updatedAt: true,
        },
        orderBy: { id: 'asc' },
      },
    },
  });
  return hashInventoryAccountSnapshot(productId, variantId, account, account?.batches ?? []);
}

export function brainV2BrandPricingVersion(brand: {
  id: string;
  name: string;
  isActive: boolean;
  defaultDiscountRate: number | null;
  supplierQuoteRequiredAbove: number | null;
  updatedAt: Date;
}): string {
  return pricingContentHash({
    subject: 'brand_pricing',
    id: brand.id,
    name: brand.name,
    isActive: brand.isActive,
    defaultDiscountRate: brand.defaultDiscountRate,
    supplierQuoteRequiredAbove: brand.supplierQuoteRequiredAbove,
    updatedAt: brand.updatedAt.toISOString(),
  });
}
