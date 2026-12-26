import { Prisma } from '@prisma/client';
import { protocolSummaries } from '@/data/protocols-summary';
import { bufferSummaries } from '@/data/buffers-summary';
import { researchTrendTopics } from '@/data/research-trends-navigation';
import { scenes } from '@/data/scenes';
import { getAllWechatArticleMetas } from '@/lib/wechat-articles';
import { prisma } from '@/lib/prisma';
import { canonicalSiteUrl } from '@/lib/site-url';
import {
  SITEMAP_URL_LIMIT,
  STATIC_SITEMAP_PATHS,
  STOREFRONT_SITEMAP_PRODUCT_WHERE,
  brandCanonicalPath,
  isCanonicalSitemapUrl,
  productCanonicalUrl,
} from '@/lib/seo/public-urls';
import type { SitemapUrlEntry } from '@/lib/seo/sitemap-xml';

export const SITEMAP_MIN_DESCRIPTION_LENGTH = 50;
export const SITEMAP_MIN_APPLICATIONS_LENGTH = 10;
export const SITEMAP_MIN_TARGET_LENGTH = 2;

const SITEMAP_QUALITY_PRODUCT_WHERE_SQL = Prisma.sql`
  WHERE p.hazardous = 0
    AND p.isListed = 1
    AND p.loginOnly = 0
    AND p.deletedAt IS NULL
    AND p.catalogNumber != ''
    AND p.brand != ''
    AND p.name != ''
    AND (
      (p.imageUrl IS NOT NULL AND trim(p.imageUrl) != '')
      OR EXISTS (SELECT 1 FROM ProductImage pi WHERE pi.productId = p.id)
    )
    AND (
      length(trim(coalesce(p.description, ''))) >= ${SITEMAP_MIN_DESCRIPTION_LENGTH}
      OR length(trim(coalesce(p.applications, ''))) >= ${SITEMAP_MIN_APPLICATIONS_LENGTH}
      OR length(trim(coalesce(p.target, ''))) >= ${SITEMAP_MIN_TARGET_LENGTH}
    )
`;

function parseSitemapTimestamp(raw: string | number | Date | null | undefined): Date | undefined {
  if (raw === null || raw === undefined) return undefined;
  const parsed = raw instanceof Date ? raw : new Date(typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

async function countDistinctProductSitemapKeys(): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT COUNT(*) AS n FROM (
      SELECT 1
      FROM Product p
      ${SITEMAP_QUALITY_PRODUCT_WHERE_SQL}
      GROUP BY p.brand, p.catalogNumber
    )
  `;
  return Number(rows[0]?.n ?? 0);
}

async function listProductShardLastModified(): Promise<Array<{ shard: string; lastModified?: Date }>> {
  const rows = await prisma.$queryRaw<Array<{ shardIndex: bigint | number; lastMod: string | number | Date | null }>>`
    WITH distinct_products AS (
      SELECT
        MAX(p.updatedAt) AS updatedAt,
        ROW_NUMBER() OVER (ORDER BY p.brand ASC, p.catalogNumber ASC) - 1 AS rn
      FROM Product p
      ${SITEMAP_QUALITY_PRODUCT_WHERE_SQL}
      GROUP BY p.brand, p.catalogNumber
    )
    SELECT
      CAST(rn / ${SITEMAP_URL_LIMIT} AS INTEGER) AS shardIndex,
      MAX(updatedAt) AS lastMod
    FROM distinct_products
    GROUP BY shardIndex
    ORDER BY shardIndex ASC
  `;

  if (rows.length === 0) {
    return [{ shard: 'products-0.xml' }];
  }

  return rows.map((row) => ({
    shard: `products-${Number(row.shardIndex)}.xml`,
    lastModified: parseSitemapTimestamp(row.lastMod),
  }));
}

function getLatestPagesLastModified(): Date | undefined {
  let latest: Date | undefined;
  for (const article of getAllWechatArticleMetas()) {
    const candidate = article.dateModified ?? article.publishedDate ?? article.date;
    const parsed = new Date(candidate);
    if (!Number.isNaN(parsed.getTime()) && (!latest || parsed > latest)) {
      latest = parsed;
    }
  }
  return latest;
}

export async function listProductSitemapShardIds(): Promise<string[]> {
  const total = await countDistinctProductSitemapKeys();
  const shardCount = Math.max(1, Math.ceil(total / SITEMAP_URL_LIMIT));
  return Array.from({ length: shardCount }, (_, index) => `products-${index}.xml`);
}

export async function listSitemapShardHrefs(): Promise<string[]> {
  const productShards = await listProductSitemapShardIds();
  return ['pages.xml', ...productShards].map((shard) => canonicalSiteUrl(`/sitemaps/${shard}`));
}

export async function listSitemapIndexEntries(): Promise<SitemapUrlEntry[]> {
  const productShards = await listProductShardLastModified();
  const latestProductMod = productShards.reduce<Date | undefined>(
    (acc, shard) => (shard.lastModified && (!acc || shard.lastModified > acc) ? shard.lastModified : acc),
    undefined,
  );
  const latestArticleMod = getLatestPagesLastModified();
  const pagesLastModified =
    latestProductMod && latestArticleMod
      ? (latestProductMod > latestArticleMod ? latestProductMod : latestArticleMod)
      : (latestProductMod ?? latestArticleMod);

  return [
    { loc: canonicalSiteUrl('/sitemaps/pages.xml'), lastModified: pagesLastModified },
    ...productShards.map((shard) => ({
      loc: canonicalSiteUrl(`/sitemaps/${shard.shard}`),
      lastModified: shard.lastModified,
    })),
  ];
}

export async function buildPagesSitemapEntries(): Promise<SitemapUrlEntry[]> {
  const [brandGroups, articles] = await Promise.all([
    prisma.product.groupBy({
      by: ['brand'],
      where: STOREFRONT_SITEMAP_PRODUCT_WHERE,
      _max: { updatedAt: true },
    }),
    Promise.resolve(getAllWechatArticleMetas()),
  ]);

  const entries: SitemapUrlEntry[] = STATIC_SITEMAP_PATHS.map((path) => ({
    loc: canonicalSiteUrl(path),
  }));


  const brandLocs = new Map<string, Date | undefined>();
  for (const group of brandGroups) {
    const loc = canonicalSiteUrl(brandCanonicalPath(group.brand));
    const next = group._max.updatedAt ?? undefined;
    const prev = brandLocs.get(loc);
    if (!prev || (next && next > prev)) {
      brandLocs.set(loc, next);
    }
  }
  for (const [loc, lastModified] of brandLocs) {
    const existing = entries.find((entry) => entry.loc === loc);
    if (existing) existing.lastModified = lastModified;
    else entries.push({ loc, lastModified });
  }

  for (const scene of scenes) {
    entries.push({ loc: canonicalSiteUrl(`/scenes/${scene.slug}`) });
  }

  for (const article of articles) {
    entries.push({
      loc: canonicalSiteUrl(`/academic-support/articles/${article.slug}`),
      lastModified: article.publishedDate ?? article.date,
    });
  }

  for (const protocol of protocolSummaries) {
    entries.push({ loc: canonicalSiteUrl(`/protocols/${protocol.id}`) });
  }

  for (const buffer of bufferSummaries) {
    entries.push({ loc: canonicalSiteUrl(`/protocols/buffers/${buffer.id}`) });
  }

  const seenLocs = new Set(entries.map((entry) => entry.loc));
  for (const topic of researchTrendTopics) {
    if (topic.status !== 'published') continue;
    const loc = canonicalSiteUrl(topic.href);
    if (seenLocs.has(loc)) continue;
    seenLocs.add(loc);
    entries.push({ loc });
  }

  return entries.filter((entry) => isCanonicalSitemapUrl(entry.loc));
}

export async function buildProductSitemapEntries(shardIndex: number): Promise<SitemapUrlEntry[]> {
  const offset = shardIndex * SITEMAP_URL_LIMIT;
  const rows = await prisma.$queryRaw<Array<{ brand: string; catalogNumber: string; updatedAt: string | number | Date | null }>>`
    SELECT
      p.brand AS brand,
      p.catalogNumber AS catalogNumber,
      MAX(p.updatedAt) AS updatedAt
    FROM Product p
    ${SITEMAP_QUALITY_PRODUCT_WHERE_SQL}
    GROUP BY p.brand, p.catalogNumber
    ORDER BY p.brand ASC, p.catalogNumber ASC
    LIMIT ${SITEMAP_URL_LIMIT} OFFSET ${offset}
  `;

  const seen = new Set<string>();
  const entries: SitemapUrlEntry[] = [];
  for (const row of rows) {
    const loc = productCanonicalUrl(row.catalogNumber, row.brand);
    if (seen.has(loc)) continue;
    seen.add(loc);
    entries.push({ loc, lastModified: parseSitemapTimestamp(row.updatedAt) });
  }
  return entries;
}
