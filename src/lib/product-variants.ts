import type { Pool } from './inventory/fulfillment-decision';
import type { Product, ProductVariant } from '@/types/Product';

function normalizeSpec(spec: string | null | undefined): string {
  return (spec || '')
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase()
    .replace(/[µμ]/g, 'u')
    .replace(/\s+/g, '');
}

function optionKey(spec: string | null | undefined, price: number): string {
  return `${normalizeSpec(spec)}|${price}`;
}

export function isSameNormalizedSpec(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeSpec(a);
  const right = normalizeSpec(b);
  return Boolean(left && right && left === right);
}

export function parseSpecSortValue(spec: string | null | undefined): { group: number; amount: number } | null {
  const raw = (spec || '').normalize('NFKC').trim();
  if (!raw) return null;
  const normalized = raw.replace(/[µμ]/g, 'u').replace(/,/g, '');
  const match = normalized.match(/^(?:(\d+(?:\.\d+)?)\s*[x×*]\s*)?(\d+(?:\.\d+)?)\s*(nl|ul|ml|l|ng|ug|mg|g|t|tests?|reactions?|rxns?|assays?)\b/i);
  if (!match) return null;
  const multiplier = match[1] ? Number(match[1]) : 1;
  const value = multiplier * Number(match[2]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[3].toLowerCase();
  switch (unit) {
    case 'nl':
      return { group: 1, amount: value * 1e-3 };
    case 'ul':
      return { group: 1, amount: value };
    case 'ml':
      return { group: 1, amount: value * 1e3 };
    case 'l':
      return { group: 1, amount: value * 1e6 };
    case 'ng':
      return { group: 2, amount: value * 1e-3 };
    case 'ug':
      return { group: 2, amount: value };
    case 'mg':
      return { group: 2, amount: value * 1e3 };
    case 'g':
      return { group: 2, amount: value * 1e6 };
    default:
      return { group: 3, amount: value };
  }
}

const CST_SUFFIX_ORDER: Record<string, number> = {
  T: 1,
  S: 2,
  P: 3,
  L: 4,
};

function variantSortPrice(variant: {
  price?: number | null;
  originalPrice?: number | null;
  displayPrice?: { salePrice: number; hasPrice: boolean };
}): number {
  if (variant.displayPrice?.hasPrice && variant.displayPrice.salePrice > 0) {
    return variant.displayPrice.salePrice;
  }
  if (typeof variant.price === 'number' && Number.isFinite(variant.price) && variant.price > 0) {
    return variant.price;
  }
  if (typeof variant.originalPrice === 'number' && Number.isFinite(variant.originalPrice) && variant.originalPrice > 0) {
    return variant.originalPrice;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * 统一规格排序：
 * - CST 优先按 T(试验装) → S(标准装) → P → L(大包装) 排序，再按规格量/价格升序；
 * - 其余品牌同量纲按规格量升序（如 20µL → 40µL → 100µL → 500µL → 1mL），不同量纲按价格升序，无价排后。
 */
export function sortProductVariants<
  T extends {
    catalogNumber: string;
    spec?: string | null;
    price?: number | null;
    originalPrice?: number | null;
    displayPrice?: { salePrice: number; hasPrice: boolean };
  },
>(variants: readonly T[], brand?: string | null): T[] {
  if (variants.length <= 1) return [...variants];
  const isCst = brand === 'CST' || variants.every((v) => /^\d+[TSLP]$/.test(v.catalogNumber));

  return [...variants].sort((a, b) => {
    if (isCst) {
      const rankA = CST_SUFFIX_ORDER[a.catalogNumber.slice(-1)] ?? 99;
      const rankB = CST_SUFFIX_ORDER[b.catalogNumber.slice(-1)] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
    }

    const parsedA = parseSpecSortValue(a.spec);
    const parsedB = parseSpecSortValue(b.spec);
    if (parsedA && parsedB && parsedA.group === parsedB.group && parsedA.amount !== parsedB.amount) {
      return parsedA.amount - parsedB.amount;
    }

    const priceA = variantSortPrice(a);
    const priceB = variantSortPrice(b);
    if (priceA !== priceB) return priceA - priceB;

    if (parsedA && parsedB && parsedA.group !== parsedB.group) {
      return parsedA.group - parsedB.group;
    }

    return a.catalogNumber.localeCompare(b.catalogNumber, 'en', { numeric: true });
  });
}

type PackageVariantInput = Partial<Pool> & {
  id?: string;
  catalogNumber: string;
  spec?: string | null;
  price: number;
  salesUnit?: string | null;
  stockQuantity?: number | null;
  leadTime?: string | null;
  inStock?: boolean;
};

/**
 * 将商品本体与 ProductVariant 包装规格合并为前台可选规格。
 * 本体规格若与某包装重复则保留包装行（带 variantId，便于计价）；
 * 本体有独立规格/价格时（例如单瓶与整箱规格）一并保留。
 * 只有一个包装时仍保留其记录，调用方可直接选用该规格。
 */
export function mergeProductPackageOptions(
  product: Pick<Product, 'catalogNumber' | 'price'> & { spec?: string | null },
  packageVariants: readonly PackageVariantInput[],
): (ProductVariant & {price: number})[] {
  if (packageVariants.length === 0) return [];

  const covered = new Set(
    packageVariants.map((variant) => optionKey(variant.spec, variant.price)),
  );
  const basePrice = product.price ?? 0;
  const baseSpec = product.spec?.trim() || '';
  const options: (ProductVariant & {price: number})[] = [];

  if (baseSpec && basePrice > 0 && !covered.has(optionKey(baseSpec, basePrice))) {
    options.push({
      catalogNumber: product.catalogNumber,
      spec: baseSpec,
      price: basePrice,
    });
  }

  for (const variant of packageVariants) {
    options.push({
      ...(variant.stockMode ? {
        stockMode: variant.stockMode, availableQuantity: variant.availableQuantity, supplierStatus: variant.supplierStatus,
        supplierQuantity: variant.supplierQuantity, supplierLeadTime: variant.supplierLeadTime,
      } : {}),
      id: variant.id,
      catalogNumber: variant.catalogNumber,
      spec: variant.spec?.trim() || '标准规格',
      price: variant.price,
      salesUnit: variant.salesUnit ?? undefined,
      stockQuantity: variant.stockQuantity ?? undefined,
      leadTime: variant.leadTime ?? undefined,
      inStock: variant.inStock,
    });
  }
  return options;
}

const SIZE_SUFFIX_LABELS: Record<string, string> = {
  T: '试验装',
  S: '标准装',
  L: '大包装',
  A: '50μl / 25T',
  B: '100μl / 100T',
  C: '200μl / 大包装',
  D: '500μl',
};

function resolveSizeSuffixLabel(
  variant: Pick<Product, 'catalogNumber'> & { brand?: string | null },
): { suffix: string; label?: string } {
  const catalogNumber = variant.catalogNumber.trim();
  const suffix = catalogNumber.slice(-1);
  // Abcam 规格码常以 `-20uL` / `-1mL` 结尾，末位 `L` 是体积单位而不是大包装后缀。
  if (/(?:[µμu]l|ml)$/i.test(catalogNumber)) {
    return { suffix };
  }
  if (/^[TSL]$/.test(suffix)) {
    const isCstCatalog = variant.brand === 'CST' || /^\d+[TSL]$/.test(catalogNumber);
    return { suffix, label: isCstCatalog ? SIZE_SUFFIX_LABELS[suffix] : undefined };
  }
  if (variant.brand === 'Abcam') {
    return { suffix };
  }
  return { suffix, label: SIZE_SUFFIX_LABELS[suffix] };
}

const CATALOG_SPEC_SUFFIX_RE =
  /[-_](?:(\d+(?:\.\d+)?)\s*[x×*]\s*)?(\d+(?:\.\d+)?)\s*(nl|ul|µl|μl|ml|l|ng|ug|µg|μg|mg|gm|g|kg|ku|mu|un|u|t|tests?|rxns?|reactions?|assays?|pcs?|pk|ea|box|kit|kt|set|tab|vl)(?:cn|-[a-z])?$/i;

const CATALOG_SPEC_UNIT_MAP: Record<string, { label: string; compact?: boolean }> = {
  nl: { label: 'nL' },
  ul: { label: 'µL' },
  'µl': { label: 'µL' },
  'μl': { label: 'µL' },
  ml: { label: 'mL' },
  l: { label: 'L' },
  ng: { label: 'ng' },
  ug: { label: 'µg' },
  'µg': { label: 'µg' },
  'μg': { label: 'µg' },
  mg: { label: 'mg' },
  gm: { label: 'g' },
  g: { label: 'g' },
  kg: { label: 'kg' },
  ku: { label: 'kU' },
  mu: { label: 'MU' },
  un: { label: 'U' },
  u: { label: 'U' },
  t: { label: 'T', compact: true },
  test: { label: 'Tests' },
  tests: { label: 'Tests' },
  rxn: { label: 'rxns' },
  rxns: { label: 'rxns' },
  reaction: { label: 'rxns' },
  reactions: { label: 'rxns' },
  assay: { label: 'assays' },
  assays: { label: 'assays' },
  pc: { label: 'pcs' },
  pcs: { label: 'pcs' },
  pk: { label: 'pk' },
  ea: { label: 'ea' },
  box: { label: 'box' },
  kit: { label: 'kit' },
  kt: { label: 'kit' },
  set: { label: 'set' },
  tab: { label: 'tabs' },
  vl: { label: 'vials' },
};

const PLACEHOLDER_SPEC_VALUES = new Set(['标准规格']);

/**
 * 从带分隔符的货号尾部保守提取包装规格（如 `10104159001-100MG` → `100 mg`、
 * `475870-25MGCN` → `25 mg`、`53048-1MG-F` → `1 mg`、`BUF-5x10ML` → `5×10 mL`）。
 * 纯数字或无明确单位的后缀（如 `SC-9042`、`11-0990-82`、`13358-U`）一律返回 null。
 */
export function extractSpecFromCatalogNumber(catalogNumber: string | null | undefined): string | null {
  const raw = (catalogNumber || '').normalize('NFKC').trim();
  if (!raw) return null;
  const match = raw.match(CATALOG_SPEC_SUFFIX_RE);
  if (!match) return null;
  const multiplier = match[1];
  const amount = match[2];
  const unitInfo = CATALOG_SPEC_UNIT_MAP[match[3].toLowerCase()];
  if (!unitInfo) return null;
  const prefix = multiplier ? `${multiplier}×` : '';
  return unitInfo.compact
    ? `${prefix}${amount}${unitInfo.label}`
    : `${prefix}${amount} ${unitInfo.label}`;
}

/**
 * 前台展示用规格：优先使用已录入且非占位的 `spec`，否则保守回退到货号内嵌规格提取。
 */
export function resolveProductDisplaySpec(
  variant: Pick<Product, 'catalogNumber'> & { spec?: string | null },
): string | null {
  const spec = variant.spec?.trim() || '';
  if (spec && !PLACEHOLDER_SPEC_VALUES.has(spec)) {
    return spec;
  }
  return extractSpecFromCatalogNumber(variant.catalogNumber);
}

/**
 * 规格按钮文案：标题优先用规格（或货号内嵌规格）；若与后缀标签不同则附副标题，避免「500mL / 500mL」重复。
 */
export function getVariantOptionCopy(
  variant: Pick<Product, 'catalogNumber'> & { spec?: string | null; brand?: string | null },
): { title: string; subtitle?: string } {
  const spec = variant.spec?.trim() || '';
  const { suffix, label: suffixLabel } = resolveSizeSuffixLabel(variant);

  if (spec) {
    if (suffixLabel && suffixLabel !== spec) {
      return { title: spec, subtitle: suffixLabel };
    }
    return { title: spec };
  }

  const extractedSpec = extractSpecFromCatalogNumber(variant.catalogNumber);
  if (extractedSpec) {
    if (suffixLabel && suffixLabel !== extractedSpec) {
      return { title: extractedSpec, subtitle: suffixLabel };
    }
    return { title: extractedSpec };
  }

  return { title: suffixLabel || suffix || '标准规格' };
}
