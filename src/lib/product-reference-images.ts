import fs from 'node:fs';
import path from 'node:path';
import { canonicalProductImageAssetKey, isProductImageRenditionUrl } from '@/lib/product-application-images';
import { isValidProductImageUrl } from '@/lib/productImage';

export { canonicalProductImageAssetKey };

const GENERIC_FALLBACK_RE = /\/general\.(?:webp|png|jpe?g|gif|svg)$/i;
const MAX_SIBLING_INDEX = 5;

export type ProductReferenceImage = {
  url: string;
  application?: string | null;
  applicationRaw?: string | null;
  caption?: string | null;
  kind?: string;
};

export function isGenericFallbackProductImage(url: string): boolean {
  const clean = url.trim().split('?')[0]?.split('#')[0] ?? '';
  return GENERIC_FALLBACK_RE.test(clean);
}

/**
 * Resolves manufacturer reference image URLs for product detail pages.
 * Excludes generic fallback placeholders (`/general.webp`) and discovers
 * numbered sibling images (e.g., `sg07-2.webp`, `201011201-2.webp`, `-3.webp`).
 */
export function getProductReferenceImages(
  imageUrl?: string | null,
  publicRoot = path.join(process.cwd(), 'public'),
): string[] {
  if (!isValidProductImageUrl(imageUrl)) return [];
  const trimmed = imageUrl.trim();
  if (isGenericFallbackProductImage(trimmed)) return [];

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return [trimmed];
  }

  const cleanPath = trimmed.split('?')[0]?.split('#')[0] ?? '';
  if (!cleanPath.startsWith('/')) return [];

  const resolvedPublicRoot = path.resolve(publicRoot);
  const absPrimary = path.resolve(resolvedPublicRoot, cleanPath.replace(/^\/+/, ''));
  if (!absPrimary.startsWith(resolvedPublicRoot + path.sep)) {
    return [];
  }

  try {
    if (!fs.statSync(absPrimary).isFile()) return [];
  } catch {
    return [];
  }

  const urls = [cleanPath];
  const parsed = path.posix.parse(cleanPath);
  const baseName = parsed.name.endsWith('-1') ? parsed.name.slice(0, -2) : parsed.name;
  if (!baseName || !parsed.ext) return urls;

  for (let idx = 2; idx <= MAX_SIBLING_INDEX; idx += 1) {
    const siblingUrl = path.posix.join(parsed.dir, `${baseName}-${idx}${parsed.ext}`);
    if (urls.includes(siblingUrl)) continue;
    const absSibling = path.resolve(resolvedPublicRoot, siblingUrl.replace(/^\/+/, ''));
    if (!absSibling.startsWith(resolvedPublicRoot + path.sep)) continue;
    try {
      if (fs.statSync(absSibling).isFile()) {
        urls.push(siblingUrl);
      }
    } catch {
      // No additional numbered reference image for this index.
    }
  }

  return urls;
}

function pickPreferredValue<T extends string | null | undefined>(
  existing: T,
  incoming: T,
): T {
  const hasExisting = typeof existing === 'string' ? existing.trim().length > 0 : false;
  if (hasExisting) return existing;
  const hasIncoming = typeof incoming === 'string' ? incoming.trim().length > 0 : false;
  return hasIncoming ? incoming : existing;
}

export function mergeProductReferenceImages(
  imageUrl: string | null | undefined,
  productImages: readonly ProductReferenceImage[] = [],
  publicRoot?: string,
): ProductReferenceImage[] {
  const images = new Map<string, ProductReferenceImage>();
  for (const { url, application, applicationRaw, caption, kind } of productImages) {
    if (!isValidProductImageUrl(url)) continue;
    const src = url.trim();
    const key = canonicalProductImageAssetKey(src);
    const existing = images.get(key);
    if (!existing) {
      images.set(key, { url: src, application, applicationRaw, caption, kind });
      continue;
    }
    const preferredUrl = isProductImageRenditionUrl(existing.url) && !isProductImageRenditionUrl(src)
      ? src
      : existing.url;
    images.set(key, {
      url: preferredUrl,
      application: pickPreferredValue(existing.application, application),
      applicationRaw: pickPreferredValue(existing.applicationRaw, applicationRaw),
      caption: pickPreferredValue(existing.caption, caption),
      kind: pickPreferredValue(existing.kind, kind),
    });
  }
  for (const url of getProductReferenceImages(imageUrl, publicRoot)) {
    const key = canonicalProductImageAssetKey(url);
    const existing = images.get(key);
    if (!existing) {
      images.set(key, { url });
    } else if (isProductImageRenditionUrl(existing.url) && !isProductImageRenditionUrl(url)) {
      images.set(key, { ...existing, url });
    }
  }
  return [...images.values()];
}
