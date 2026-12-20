import type { Metadata } from 'next';
import { canonicalSiteUrl } from '@/lib/site-url';

export type SeoPageMetadataInput = {
  title: string;
  description: string;
  path: string;
  type?: 'website' | 'article';
  openGraphTitle?: string;
};

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/gu, ' ');
}

function truncateByCodePoints(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  if (maxLength <= 1) return chars.slice(0, maxLength).join('');
  return `${chars.slice(0, maxLength - 1).join('').trimEnd()}…`;
}

/**
 * Ensures page meta descriptions carry enough context for search snippets
 * without breaking Unicode surrogate pairs.
 */
export function enrichSeoDescription(
  raw: string,
  suffix: string,
  options?: { minLength?: number; maxLength?: number },
): string {
  const minLength = options?.minLength ?? 55;
  const maxLength = options?.maxLength ?? 155;
  const cleanRaw = normalizeWhitespace(raw);
  const cleanSuffix = normalizeWhitespace(suffix);

  if (!cleanRaw) {
    return truncateByCodePoints(cleanSuffix, maxLength);
  }
  if (Array.from(cleanRaw).length >= minLength || !cleanSuffix) {
    return truncateByCodePoints(cleanRaw, maxLength);
  }

  const sep = /[。！？.!?]$/u.test(cleanRaw) ? '' : '。';
  return truncateByCodePoints(`${cleanRaw}${sep}${cleanSuffix}`, maxLength);
}

/**
 * Builds consistent canonical, Open Graph, and Twitter metadata for public
 * storefront pages so child routes never inherit homepage OG signals.
 */
export function buildSeoPageMetadata(input: SeoPageMetadataInput): Metadata {
  const url = canonicalSiteUrl(input.path);
  const ogTitle = input.openGraphTitle ?? input.title;
  return {
    title: input.title,
    description: input.description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      type: input.type ?? 'website',
      locale: 'zh_CN',
      url,
      title: ogTitle,
      description: input.description,
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description: input.description,
    },
  };
}
