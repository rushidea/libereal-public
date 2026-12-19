const DEFAULT_PRODUCT_TITLE_BUDGET = 70;

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/gu, ' ');
}

/**
 * Builds a compact metadata title while keeping the complete product name when
 * it fits, and always preserving the full brand and catalog number. The 70
 * Unicode code point budget is a display-size heuristic, not a ranking guarantee.
 */
export function buildProductSeoTitle(
  productName: string,
  brand: string,
  catalogNumber: string,
  maxLength = DEFAULT_PRODUCT_TITLE_BUDGET,
): string {
  const name = normalizeWhitespace(productName);
  const normalizedBrand = normalizeWhitespace(brand);
  const normalizedCatalogNumber = normalizeWhitespace(catalogNumber);
  const suffix = `| ${normalizedBrand} Cat#${normalizedCatalogNumber}`;
  const fullTitle = name ? `${name} ${suffix}` : suffix;
  const titleCharacters = Array.from(fullTitle);

  if (titleCharacters.length <= maxLength) return fullTitle;

  const suffixLength = Array.from(suffix).length;
  const nameBudget = maxLength - suffixLength - 2; // reserve a space and one code point for the ellipsis
  if (nameBudget < 1) return suffix;

  const nameCharacters = Array.from(name);
  if (nameCharacters.length <= nameBudget) return fullTitle;
  return `${nameCharacters.slice(0, nameBudget).join('')}… ${suffix}`;
}

export type ProductSeoDescriptionInput = {
  name: string;
  brand: string;
  catalogNumber: string;
  description?: string | null;
  category?: string | null;
  target?: string | null;
  spec?: string | null;
};

const DEFAULT_PRODUCT_DESCRIPTION_BUDGET = 160;
const MIN_RICH_RAW_DESCRIPTION_LENGTH = 60;

function truncateByCodePoints(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  if (maxLength <= 1) return chars.slice(0, maxLength).join('');
  return `${chars.slice(0, maxLength - 1).join('').trimEnd()}…`;
}

/**
 * Builds a concise, bilingual-friendly product meta description so short
 * English vendor snippets (e.g. "Suitable for IHC-P, ICC, WB, ELISA.") carry
 * full brand, catalog number, and procurement context in search results.
 */
export function buildProductSeoDescription(
  input: ProductSeoDescriptionInput,
  maxLength = DEFAULT_PRODUCT_DESCRIPTION_BUDGET,
): string {
  const name = normalizeWhitespace(input.name);
  const brand = normalizeWhitespace(input.brand);
  const catalogNumber = normalizeWhitespace(input.catalogNumber);
  const rawDesc = normalizeWhitespace(input.description ?? '');
  const category = normalizeWhitespace(input.category ?? '');
  const target = normalizeWhitespace(input.target ?? '');
  const spec = normalizeWhitespace(input.spec ?? '');

  const rawLower = rawDesc.toLowerCase();
  const hasBrand = !brand || rawLower.includes(brand.toLowerCase());
  const hasCatalog = !catalogNumber || rawLower.includes(catalogNumber.toLowerCase());

  if (Array.from(rawDesc).length >= MIN_RICH_RAW_DESCRIPTION_LENGTH && hasBrand && hasCatalog) {
    return truncateByCodePoints(rawDesc, maxLength);
  }

  const headParts = [brand, name].filter(Boolean).join(' ');
  const identity = catalogNumber ? `${headParts}（货号 ${catalogNumber}）` : headParts;
  const details: string[] = [];
  if (category) details.push(category);
  if (target) details.push(`靶点 ${target}`);
  if (spec) details.push(`规格 ${spec}`);

  const detailText = details.length > 0 ? `，${details.join('，')}` : '';
  const tail = 'LIBEREAL 正品生物试剂采购与在线询价。';

  if (rawDesc) {
    const cleanRaw = rawDesc.replace(/[。.!！]+$/u, '');
    const full = `${identity}${detailText}。${cleanRaw}。${tail}`;
    if (Array.from(full).length <= maxLength) return full;

    const fixedPart = `${identity}${detailText}。${tail}`;
    const fixedLen = Array.from(fixedPart).length;
    const rawBudget = maxLength - fixedLen - 1;
    if (rawBudget >= 12) {
      return `${identity}${detailText}。${truncateByCodePoints(cleanRaw, rawBudget)}。${tail}`;
    }
    return truncateByCodePoints(full, maxLength);
  }

  return truncateByCodePoints(`${identity}${detailText}。${tail}`, maxLength);
}
