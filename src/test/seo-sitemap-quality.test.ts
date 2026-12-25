import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/wechat-articles', () => ({
  getAllWechatArticleMetas: () => [],
}));

import nextConfig from '../../next.config';
import {
  buildPagesSitemapEntries,
  buildProductSitemapEntries,
  listProductSitemapShardIds,
  listSitemapIndexEntries,
} from '@/lib/seo/sitemap-entries';
import { closeTestDb, getTestDb } from './db-helpers';

const LONG_DESC =
  '高特异性兔单克隆抗体，适用于 Western Blot、免疫组织化学与免疫荧光等多种实验场景，经过严格的靶点敲除与多样本验证，批次间重复性稳定。';
const SHORT_DESC = '常用实验室试剂';

function insertProduct(overrides: {
  id: string;
  catalogNumber: string;
  brand: string;
  name?: string;
  description?: string | null;
  imageUrl?: string | null;
  applications?: string | null;
  target?: string | null;
  hazardous?: number;
  isListed?: number;
  loginOnly?: number;
  deletedAt?: string | null;
}) {
  const db = getTestDb();
  const now = new Date('2026-12-20T00:00:00.000Z').toISOString();
  db.prepare(`
    INSERT INTO Product (
      id, catalogNumber, name, brand, price, category, spec,
      description, imageUrl, applications, target,
      hazardous, isListed, loginOnly, deletedAt, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    overrides.id,
    overrides.catalogNumber,
    overrides.name ?? `Test Product ${overrides.catalogNumber}`,
    overrides.brand,
    100,
    '抗体',
    '100uL',
    overrides.description ?? null,
    overrides.imageUrl ?? null,
    overrides.applications ?? '',
    overrides.target ?? null,
    overrides.hazardous ?? 0,
    overrides.isListed ?? 1,
    overrides.loginOnly ?? 0,
    overrides.deletedAt ?? null,
    now,
    now,
  );
}

function insertProductImage(id: string, productId: string, url: string) {
  const db = getTestDb();
  const now = new Date('2026-12-20T00:00:00.000Z').toISOString();
  db.prepare(`
    INSERT INTO ProductImage (id, productId, url, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, productId, url, now, now);
}

describe('product sitemap Tier A quality filter', () => {
  beforeEach(() => {
    const db = getTestDb();
    db.exec('DELETE FROM ProductImage; DELETE FROM Product;');
    process.env.NEXT_PUBLIC_SITE_URL = 'https://libereal.cn';
  });

  afterAll(() => {
    closeTestDb();
  });

  it('keeps only Tier A products (imageUrl or ProductImage + rich text) and excludes thin/private rows', async () => {
    // Included: imageUrl + desc >= 50
    insertProduct({
      id: 'p-tier-a-desc',
      catalogNumber: 'A001',
      brand: 'CST',
      imageUrl: 'https://cdn.example.com/a001.jpg',
      description: LONG_DESC,
    });
    // Included: ProductImage + applications >= 10 (no imageUrl, no desc)
    insertProduct({
      id: 'p-tier-a-app',
      catalogNumber: 'A002',
      brand: 'Abcam',
      imageUrl: null,
      description: '',
      applications: 'Western Blot, IHC-P, IF',
    });
    insertProductImage('img-a002', 'p-tier-a-app', 'https://cdn.example.com/a002-wb.jpg');
    // Included: imageUrl + target >= 2 (no desc)
    insertProduct({
      id: 'p-tier-a-target',
      catalogNumber: 'A003',
      brand: 'CST',
      imageUrl: 'https://cdn.example.com/a003.jpg',
      description: '',
      target: 'p53',
    });

    // Excluded: no image, no desc
    insertProduct({
      id: 'p-thin-empty',
      catalogNumber: 'X001',
      brand: 'Biosharp',
      imageUrl: null,
      description: '',
    });
    // Excluded: no image, long desc
    insertProduct({
      id: 'p-no-image',
      catalogNumber: 'X002',
      brand: 'Biosharp',
      imageUrl: '',
      description: LONG_DESC,
    });
    // Excluded: imageUrl, short desc, no target/applications
    insertProduct({
      id: 'p-short-desc',
      catalogNumber: 'X003',
      brand: 'LABGIC',
      imageUrl: 'https://cdn.example.com/x003.jpg',
      description: SHORT_DESC,
    });
    // Excluded: hazardous / unlisted / loginOnly / deleted
    insertProduct({
      id: 'p-haz',
      catalogNumber: 'X004',
      brand: 'Sigma-Aldrich',
      imageUrl: 'https://cdn.example.com/x004.jpg',
      description: LONG_DESC,
      hazardous: 1,
    });
    insertProduct({
      id: 'p-unlisted',
      catalogNumber: 'X005',
      brand: 'CST',
      imageUrl: 'https://cdn.example.com/x005.jpg',
      description: LONG_DESC,
      isListed: 0,
    });
    insertProduct({
      id: 'p-login',
      catalogNumber: 'X006',
      brand: 'CST',
      imageUrl: 'https://cdn.example.com/x006.jpg',
      description: LONG_DESC,
      loginOnly: 1,
    });

    const shards = await listProductSitemapShardIds();
    expect(shards).toEqual(['products-0.xml']);

    const indexEntries = await listSitemapIndexEntries();
    expect(indexEntries.map((e) => e.loc)).toEqual([
      'https://libereal.cn/sitemaps/pages.xml',
      'https://libereal.cn/sitemaps/products-0.xml',
    ]);
    expect(indexEntries[1]?.lastModified).toBeInstanceOf(Date);

    const productEntries = await buildProductSitemapEntries(0);
    const locs = productEntries.map((entry) => entry.loc);
    expect(locs).toEqual([
      'https://libereal.cn/products/A002?brand=Abcam',
      'https://libereal.cn/products/A001?brand=CST',
      'https://libereal.cn/products/A003?brand=CST',
    ]);
  });

  it('publishes /research/trends and published topics in pages.xml while excluding internal TRAC preview', async () => {
    const pages = await buildPagesSitemapEntries();
    const locs = pages.map((entry) => entry.loc);

    expect(locs).toContain('https://libereal.cn/research/trends');
    expect(locs).toContain('https://libereal.cn/research/trends/tumor-spatial-immunity');
    expect(locs).toContain('https://libereal.cn/research/trends/ai-virtual-cells-biological-foundation-models');
    expect(locs).not.toContain('https://libereal.cn/research/trends/trac-engineering-components');
  });
});

describe('next.config public content CDN cache headers', () => {
  it('sets s-maxage=3600 only for anonymous public content routes after the no-store catch-all', async () => {
    const rules = await nextConfig.headers?.();
    expect(rules).toBeDefined();

    const catchAllIndex = rules!.findIndex((rule) => rule.source === '/:path((?!_next/static|_next/image).+)');
    expect(catchAllIndex).toBe(0);

    const contentRule = rules!.find((rule) => rule.source === '/protocols');
    expect(contentRule).toBeDefined();
    expect(rules!.indexOf(contentRule!)).toBeGreaterThan(catchAllIndex);
    expect(contentRule?.headers).toEqual([
      { key: 'Cache-Control', value: 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400' },
    ]);
    expect(contentRule?.missing?.map((item) => item.key)).toEqual([
      'authjs.session-token',
      '__Secure-authjs.session-token',
      'next-auth.session-token',
      '__Secure-next-auth.session-token',
    ]);

    const protocolsWildcard = rules!.find((rule) => rule.source.startsWith('/protocols/:path'));
    expect(protocolsWildcard?.source).toContain('user');

    const trendsWildcard = rules!.find((rule) => rule.source.startsWith('/research/trends/:path'));
    expect(trendsWildcard?.source).toContain('trac-engineering-components');

    expect(rules!.some((rule) => rule.source.startsWith('/products/[id]') || rule.source === '/products/:path*')).toBe(false);
    expect(rules!.some((rule) => rule.source.startsWith('/account'))).toBe(false);
  });
});
