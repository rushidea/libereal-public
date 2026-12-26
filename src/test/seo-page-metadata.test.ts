import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/wechat-articles', () => ({
  getAllWechatArticleMetas: () => [],
}));

import { buildSeoPageMetadata, enrichSeoDescription } from '@/lib/seo/page-metadata';
import { metadata as aboutMetadata } from '@/app/about/page';
import { metadata as academicSupportMetadata } from '@/app/academic-support/page';
import { metadata as academicJournalsMetadata } from '@/app/academic-support/journals/page';
import { metadata as academicArticlesMetadata } from '@/app/academic-support/articles/page';
import { metadata as brandsMetadata } from '@/app/brands/layout';
import { metadata as contactMetadata } from '@/app/contact/page';
import { metadata as cookiesMetadata } from '@/app/cookies/page';
import { metadata as faqMetadata } from '@/app/faq/page';
import { metadata as helpMetadata } from '@/app/help/layout';
import { metadata as legalMetadata } from '@/app/legal/page';
import { metadata as salesTermsMetadata } from '@/app/legal/sales-terms/page';
import { metadata as privacyMetadata } from '@/app/privacy/page';
import { metadata as catalogMetadata } from '@/app/products/catalog/layout';
import { metadata as promiseMetadata } from '@/app/promise/page';
import { metadata as protocolsMetadata } from '@/app/protocols/layout';
import { metadata as researchToolsMetadata } from '@/app/research-tools/page';
import { metadata as researchToolsCalculatorsMetadata } from '@/app/research-tools/calculators/page';
import { metadata as researchToolsSpectraMetadata } from '@/app/research-tools/spectra/page';
import { metadata as researchToolsCdMarkersMetadata } from '@/app/research-tools/cd-markers/page';
import { metadata as researchTrendsMetadata } from '@/app/research/trends/page';
import { metadata as tumorSpatialImmunityMetadata } from '@/app/research/trends/tumor-spatial-immunity/page';
import { metadata as tracEngineeringMetadata } from '@/app/research/trends/trac-engineering-components/page';
import { generateMetadata as generateResearchTrendMetadata } from '@/app/research/trends/[slug]/page';
import { metadata as resourcesMetadata } from '@/app/resources/page';
import { metadata as publicToolsMetadata } from '@/app/public-tools/page';
import { metadata as scenesMetadata } from '@/app/scenes/page';
import { metadata as supportMetadata } from '@/app/support/layout';
import { metadata as termsMetadata } from '@/app/terms/page';
import { canonicalSiteUrl } from '@/lib/site-url';

const STATIC_PAGES = [
  ['/about', aboutMetadata],
  ['/academic-support', academicSupportMetadata],
  ['/academic-support/journals', academicJournalsMetadata],
  ['/academic-support/articles', academicArticlesMetadata],
  ['/brands', brandsMetadata],
  ['/contact', contactMetadata],
  ['/cookies', cookiesMetadata],
  ['/faq', faqMetadata],
  ['/help', helpMetadata],
  ['/legal', legalMetadata],
  ['/legal/sales-terms', salesTermsMetadata],
  ['/privacy', privacyMetadata],
  ['/products/catalog', catalogMetadata],
  ['/promise', promiseMetadata],
  ['/protocols', protocolsMetadata],
  ['/research-tools', researchToolsMetadata],
  ['/research-tools/calculators', researchToolsCalculatorsMetadata],
  ['/research-tools/spectra', researchToolsSpectraMetadata],
  ['/research-tools/cd-markers', researchToolsCdMarkersMetadata],
  ['/research/trends', researchTrendsMetadata],
  ['/research/trends/tumor-spatial-immunity', tumorSpatialImmunityMetadata],
  ['/resources', resourcesMetadata],
  ['/public-tools', publicToolsMetadata],
  ['/scenes', scenesMetadata],
  ['/support', supportMetadata],
  ['/terms', termsMetadata],
] as const;

describe('seo page metadata helpers', () => {
  it('enriches short descriptions and preserves long ones within budget', () => {
    const shortResult = enrichSeoDescription(
      'IHC 染色背景脏？排查清单',
      'LIBEREAL 实验室科普与生物科研实践指南。',
    );
    expect(shortResult).toContain('IHC 染色背景脏？排查清单');
    expect(shortResult).toContain('LIBEREAL 实验室科普');
    expect(Array.from(shortResult).length).toBeLessThanOrEqual(155);

    const longInput = '这是一段已经足够完整的生物科研技术页面摘要说明，涵盖了核心实验原理、关键操作步骤、常用对照设置与结果判读要点，无需额外补充后缀即可直接作为搜索摘要展示。';
    expect(enrichSeoDescription(longInput, '额外后缀')).toBe(longInput);
  });

  it('keeps Unicode surrogate pairs intact when truncating', () => {
    const emoji = '🧪'.repeat(200);
    const out = enrichSeoDescription(emoji, '', { minLength: 10, maxLength: 20 });
    expect(Array.from(out).length).toBe(20);
    expect(out.endsWith('…')).toBe(true);
  });

  it('builds matching canonical, Open Graph, and Twitter metadata', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://libereal.cn';
    const meta = buildSeoPageMetadata({
      title: '实验方案库与常用缓冲液配方',
      description: '汇总标准生命科学实验操作指南、常用缓冲液配方与科研计算工具。',
      path: '/protocols',
    });
    expect(meta.alternates?.canonical).toBe('https://libereal.cn/protocols');
    expect(meta.openGraph).toMatchObject({
      type: 'website',
      locale: 'zh_CN',
      url: 'https://libereal.cn/protocols',
      title: '实验方案库与常用缓冲液配方',
    });
    expect(meta.twitter).toMatchObject({
      card: 'summary_large_image',
      title: '实验方案库与常用缓冲液配方',
    });
  });
});

describe('public static page SEO metadata', () => {
  it.each(STATIC_PAGES)('%s exports rich title, description, canonical, and matching OG URL', (path, meta) => {
    const title = typeof meta.title === 'string' ? meta.title : '';
    const description = meta.description ?? '';
    const expectedCanonical = canonicalSiteUrl(path);

    expect(Array.from(title).length, `${path} title too short: ${title}`).toBeGreaterThanOrEqual(10);
    expect(Array.from(description).length, `${path} description too short: ${description}`).toBeGreaterThanOrEqual(55);
    expect(Array.from(description).length, `${path} description too long: ${description}`).toBeLessThanOrEqual(165);
    expect(meta.alternates?.canonical).toBe(expectedCanonical);
    expect(meta.openGraph).toMatchObject({
      url: expectedCanonical,
      locale: 'zh_CN',
    });
    expect(meta.twitter).toMatchObject({
      card: 'summary_large_image',
    });
  });

  it('allows indexing published research trend topics while keeping internal TRAC preview noindex', async () => {
    const publishedMeta = await generateResearchTrendMetadata({
      params: Promise.resolve({ slug: 'ai-virtual-cells-biological-foundation-models' }),
    });
    expect(publishedMeta.robots).toBeUndefined();
    expect(publishedMeta.alternates?.canonical).toBe(
      canonicalSiteUrl('/research/trends/ai-virtual-cells-biological-foundation-models'),
    );
    expect(Array.from(publishedMeta.description ?? '').length).toBeGreaterThanOrEqual(55);

    expect(researchTrendsMetadata.robots).toBeUndefined();
    expect(tumorSpatialImmunityMetadata.robots).toBeUndefined();
    expect(tracEngineeringMetadata.robots).toMatchObject({ index: false, follow: false });
  });
});
