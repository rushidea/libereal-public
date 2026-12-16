import type { AddonRuleConfig, CartLine, CatalogRuleFilter, GiftRuleConfig, RuleConfig } from './types';

type ProductIdentity = Pick<CartLine['product'], 'brand' | 'catalogNumber' | 'name' | 'hasProductPromotionalPrice' | 'serverVerified'>
  & { category?: string | null; subcategory?: string | null; spec?: string | null;
    promotionPricingEvidence?: CartLine['product']['promotionPricingEvidence'] };

export function normalizePromoSpec(value?: string | null): string {
  return (value ?? '').normalize('NFKC').toLowerCase().replace(/[µμ]/g, 'u').replace(/\s+/g, '');
}

export function hasValidPromoPrice(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  const cents = Math.round((value + Number.EPSILON) * 100);
  return Number.isSafeInteger(cents) && cents > 0;
}

export function alreadyHasPromotionalPrice(product: ProductIdentity) {
  return Boolean(product.hasProductPromotionalPrice || hasValidPromoPrice(product.promotionPricingEvidence?.product.promotionalPrice)
    || hasValidPromoPrice(product.promotionPricingEvidence?.variant?.promotionalPrice));
}

function matchesSpec(value: string | null | undefined, specs: string[] | undefined) {
  const actual = normalizePromoSpec(value);
  return Boolean(actual && specs?.some((spec) => normalizePromoSpec(spec) === actual));
}

export function matchesCatalogRuleFilter(product: ProductIdentity, rule: CatalogRuleFilter): boolean {
  return product.serverVerified !== false && matchesCatalogAttributes(product, rule);
}

function matchesCatalogAttributes(product: ProductIdentity, rule: CatalogRuleFilter): boolean {
  if (rule.excludeProductPromotionalPrice && alreadyHasPromotionalPrice(product)) return false;
  if (rule.excludeExactTerms?.includes(product.catalogNumber)
    || rule.excludeTermPrefixes?.some((term) => term && product.catalogNumber.startsWith(term))) return false;
  const { category, subcategory, spec } = product;
  if (rule.allowedCategories?.length && (!category || !rule.allowedCategories.includes(category))) return false;
  if (rule.allowedSubcategories?.length && (!subcategory || !rule.allowedSubcategories.includes(subcategory))) return false;
  if ((category && rule.excludeCategories?.includes(category)) || (subcategory && rule.excludeSubcategories?.includes(subcategory))) return false;
  if (rule.allowedSpecs?.length && !matchesSpec(spec, rule.allowedSpecs)) return false;
  if (rule.excludeSpecs?.length && matchesSpec(spec, rule.excludeSpecs)) return false;
  const name = product.name?.toLowerCase() ?? '';
  const contains = (word: string) => Boolean(word.trim()) && name.includes(word.trim().toLowerCase());
  return (!rule.nameIncludes?.length || rule.nameIncludes.every(contains))
    && (!rule.nameIncludesAny?.length || rule.nameIncludesAny.some(contains))
    && !rule.excludeNameIncludes?.some(contains);
}

export function matchesCatalogRule(product: ProductIdentity, rule: Extract<RuleConfig, { type: 'buy-n-get-m' | 'stack-discount' | 'fixed-price' }>): boolean {
  if (rule.brand && rule.brand !== product.brand) return false;
  const selected = rule.terms?.length || rule.exactTerms?.length
    ? rule.exactTerms?.includes(product.catalogNumber) || rule.terms?.some((term) => product.catalogNumber.startsWith(term))
    : rule.matchAllInBrand && rule.brand;
  return Boolean(selected) && matchesCatalogRuleFilter(product, rule);
}

export type AddonMainScope = Pick<AddonRuleConfig, 'eligibleBrand' | 'eligibleTerms' | 'eligibleNameIncludes' | 'eligibleExactTerms'> & CatalogRuleFilter;

export function matchesAddonMain(rule: AddonMainScope, product: ProductIdentity): boolean {
  return product.serverVerified !== false && matchesAddonMainScope(rule, product);
}

/** Compare a claimed identity to the rule scope without granting it any qualifying quantity. */
export function matchesAddonMainScope(rule: AddonMainScope, product: ProductIdentity): boolean {
  if (product.brand !== rule.eligibleBrand || !matchesCatalogAttributes(product, rule)) return false;
  return Boolean(rule.eligibleTerms?.some((term) => product.catalogNumber.startsWith(term))
    || rule.eligibleExactTerms?.includes(product.catalogNumber)
    || (rule.eligibleNameIncludes?.length && rule.eligibleNameIncludes.every((term) => product.name?.toLowerCase().includes(term.toLowerCase())))
    || (rule.matchAllInBrand && rule.eligibleBrand && !rule.eligibleTerms?.length && !rule.eligibleExactTerms?.length && !rule.eligibleNameIncludes?.length));
}

export function isEligibleMainProduct(rule: AddonRuleConfig | GiftRuleConfig, product: ProductIdentity): boolean {
  if (rule.type === 'addon') return matchesAddonMain(rule, product);
  if (rule.matchAllInBrand && !rule.eligibleBrand) return false;
  if ((rule.eligibleBrand && product.brand !== rule.eligibleBrand) || !matchesCatalogRuleFilter(product, rule)) return false;
  return !rule.eligibleTerms?.length || rule.eligibleTerms.some((term) => product.catalogNumber.startsWith(term));
}

export function isAddonProduct(rule: AddonRuleConfig, product: ProductIdentity): boolean {
  return (!rule.addonBrand || product.brand === rule.addonBrand)
    && (!rule.excludeProductPromotionalPrice || !alreadyHasPromotionalPrice(product))
    && (!rule.addonSpecs?.length || matchesSpec(product.spec, rule.addonSpecs))
    && (rule.addonOptions?.length
      ? rule.addonOptions.some((option) => option.catalogNumber === product.catalogNumber)
      : rule.addonTerms.some((term) => product.catalogNumber.startsWith(term))
        || Boolean(rule.addonExactTerms?.includes(product.catalogNumber)));
}

export function isGiftProduct(rule: GiftRuleConfig, product: ProductIdentity): boolean {
  return (!rule.giftBrand || product.brand === rule.giftBrand)
    && (!rule.excludeProductPromotionalPrice || !alreadyHasPromotionalPrice(product))
    && rule.giftTerms.some((term) => product.catalogNumber.startsWith(term));
}
