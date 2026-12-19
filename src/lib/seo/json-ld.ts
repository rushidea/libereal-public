import type { ProductDisplayPrice } from '@/lib/product-pricing';
import {
  SITE_BRAND_NAME,
  SITE_DISPLAY_NAME,
  SITE_HOME_DESCRIPTION,
  SITE_LEGAL_NAME,
} from '@/lib/seo/site-identity';
import { canonicalSiteUrl, getCanonicalSiteOrigin, toAbsoluteCanonicalUrl } from '@/lib/site-url';

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function buildOrganizationJsonLd() {
  const origin = getCanonicalSiteOrigin();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: SITE_LEGAL_NAME,
    legalName: SITE_LEGAL_NAME,
    alternateName: SITE_BRAND_NAME,
    url: origin,
    logo: canonicalSiteUrl('/brand-logo-transparent.png'),
    description: SITE_HOME_DESCRIPTION,
  };
}

export function buildWebSiteJsonLd() {
  const origin = getCanonicalSiteOrigin();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    url: origin,
    name: SITE_DISPLAY_NAME,
    alternateName: SITE_BRAND_NAME,
    description: SITE_HOME_DESCRIPTION,
    inLanguage: 'zh-CN',
    publisher: {
      '@id': `${origin}/#organization`,
    },
  };
}

export type ArticleJsonLdInput = {
  headline: string;
  description: string;
  canonicalPath: string;
  imageUrl?: string;
  datePublished: string;
  dateModified: string;
  articleSection?: string;
  keywords?: string[];
  wordCount?: number;
  authorName?: string;
};

/**
 * Article structured data for /discoveries/[slug].
 *
 * publisher/author reference the root layout Organization by @id instead of
 * re-declaring it, so the logo and legal name stay defined in exactly one place.
 */
export function buildArticleJsonLd(input: ArticleJsonLdInput) {
  const origin = getCanonicalSiteOrigin();
  const url = canonicalSiteUrl(input.canonicalPath);
  const image = input.imageUrl ? toAbsoluteCanonicalUrl(input.imageUrl) : undefined;
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${url}#article`,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    headline: input.headline,
    description: input.description,
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    inLanguage: 'zh-CN',
    isPartOf: { '@id': `${origin}/#website` },
    author: {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: input.authorName ?? SITE_LEGAL_NAME,
    },
    publisher: { '@id': `${origin}/#organization` },
  };
  if (image) jsonLd.image = [image];
  if (input.articleSection) jsonLd.articleSection = input.articleSection;
  if (input.keywords?.length) jsonLd.keywords = input.keywords;
  if (typeof input.wordCount === 'number' && input.wordCount > 0) jsonLd.wordCount = input.wordCount;

  return jsonLd;
}

export type BreadcrumbJsonLdItem = {
  name: string;
  path?: string;
};

export function buildBreadcrumbListJsonLd(items: BreadcrumbJsonLdItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      ...(item.path ? { item: canonicalSiteUrl(item.path) } : {}),
    })),
  };
}

export type FaqJsonLdItem = {
  q: string;
  a: string;
};

export function buildFaqPageJsonLd(items: FaqJsonLdItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };
}

export type TechArticleJsonLdInput = {
  headline: string;
  description: string;
  canonicalPath: string;
  articleSection?: string;
  inLanguage?: string;
};

export function buildTechArticleJsonLd(input: TechArticleJsonLdInput) {
  const origin = getCanonicalSiteOrigin();
  const url = canonicalSiteUrl(input.canonicalPath);
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: input.headline,
    description: input.description,
    url,
    mainEntityOfPage: url,
    inLanguage: input.inLanguage ?? 'zh-CN',
    author: { '@id': `${origin}/#organization` },
    publisher: { '@id': `${origin}/#organization` },
  };
  if (input.articleSection?.trim()) {
    jsonLd.articleSection = input.articleSection.trim();
  }
  return jsonLd;
}

export type ProductJsonLdInput = {
  name: string;
  brand: string;
  catalogNumber: string;
  description?: string | null;
  imageUrl?: string | null;
  canonicalPath: string;
  pricingMode?: string | null;
  guestDisplayPrice: ProductDisplayPrice;
  variantPrices?: number[];
  inStock: boolean;
};

export function buildProductJsonLd(input: ProductJsonLdInput) {
  const canOffer =
    input.pricingMode !== 'inquiry' &&
    input.guestDisplayPrice.hasPrice &&
    Number.isFinite(input.guestDisplayPrice.salePrice) &&
    input.guestDisplayPrice.salePrice > 0;

  // Google Rich Results requires Product markup to include offers, review, or aggregateRating.
  // Never emit fabricated ratings/reviews or bare Product nodes for inquiry-only SKUs.
  if (!canOffer) {
    return null;
  }

  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = canonicalSiteUrl(input.canonicalPath);
  const image = input.imageUrl ? toAbsoluteCanonicalUrl(input.imageUrl) : undefined;
  const availability = input.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
  const seller = { '@id': `${origin}/#organization` };
  // Owner-approved policy: reagent products do not accept non-defective returns;
  // shipping terms vary per storage condition and are confirmed manually, so shippingDetails is intentionally omitted.
  const hasMerchantReturnPolicy = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'CN',
    returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
    merchantReturnLink: canonicalSiteUrl('/legal/sales-terms'),
  };

  const positivePrices = [
    input.guestDisplayPrice.salePrice,
    ...(input.variantPrices ?? []),
  ].filter((price) => Number.isFinite(price) && price > 0);
  const minPrice = Math.min(...positivePrices);
  const maxPrice = Math.max(...positivePrices);

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.name,
    sku: input.catalogNumber,
    mpn: input.catalogNumber,
    brand: {
      '@type': 'Brand',
      name: input.brand,
    },
    url: canonicalUrl,
  };
  if (input.description?.trim()) jsonLd.description = input.description.trim();
  if (image) jsonLd.image = image;

  if (positivePrices.length > 1 && minPrice < maxPrice) {
    jsonLd.offers = {
      '@type': 'AggregateOffer',
      lowPrice: minPrice,
      highPrice: maxPrice,
      offerCount: positivePrices.length,
      priceCurrency: 'CNY',
      availability,
      url: canonicalUrl,
      seller,
      hasMerchantReturnPolicy,
    };
  } else {
    jsonLd.offers = {
      '@type': 'Offer',
      price: input.guestDisplayPrice.salePrice,
      priceCurrency: 'CNY',
      availability,
      itemCondition: 'https://schema.org/NewCondition',
      url: canonicalUrl,
      seller,
      hasMerchantReturnPolicy,
    };
  }

  return jsonLd;
}
