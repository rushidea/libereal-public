import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import JsonLd from '@/components/JsonLd';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getAllWechatArticleMetas, getAllWechatArticleSlugs, getWechatArticleBySlug } from '@/lib/wechat-articles';
import { buildArticleJsonLd, buildBreadcrumbListJsonLd } from '@/lib/seo/json-ld';
import { SITE_DISPLAY_NAME } from '@/lib/seo/site-identity';
import { canonicalSiteUrl, toAbsoluteCanonicalUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

const PUBLISHER = 'LIBEREAL 天放生物';

export function generateStaticParams() {
  return getAllWechatArticleSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = getWechatArticleBySlug(slug);
  if (!article) return { title: '文章未找到' };

  const url = canonicalSiteUrl(`/discoveries/${slug}`);
  const cover = article.cover ? toAbsoluteCanonicalUrl(article.cover) : undefined;
  return {
    title: article.title,
    description: article.summary,
    alternates: { canonical: url },
    // A page-level openGraph replaces (not merges with) the root layout one, so
    // siteName/locale must be repeated here or they disappear on article pages.
    openGraph: {
      type: 'article',
      title: article.title,
      description: article.summary,
      url,
      siteName: SITE_DISPLAY_NAME,
      locale: 'zh_CN',
      publishedTime: article.publishedDate ?? article.date,
      modifiedTime: article.dateModified ?? article.publishedDate ?? article.date,
      // Cover is 16:9; omit width/height rather than report the 2:1 size that
      // summary_large_image recommends but the asset does not have.
      images: cover ? [{ url: cover, alt: article.title }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: article.title,
      description: article.summary,
      images: cover ? [cover] : undefined,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
  };
}

function formatDate(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return `${parsed.getFullYear()} 年 ${parsed.getMonth() + 1} 月 ${parsed.getDate()} 日`;
}

function sharedTagCount(a?: string[], b?: string[]): number {
  if (!a?.length || !b?.length) return 0;
  const bSet = new Set(b);
  return a.filter((tag) => bSet.has(tag)).length;
}

export default async function WechatArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = getWechatArticleBySlug(slug);
  if (!article) notFound();

  const displayDate = article.publishedDate ?? article.date;
  const modifiedDate = article.dateModified ?? displayDate;
  const jsonLd = buildArticleJsonLd({
    headline: article.title,
    description: article.summary,
    canonicalPath: `/discoveries/${slug}`,
    imageUrl: article.cover,
    datePublished: displayDate,
    dateModified: modifiedDate,
    articleSection: article.category,
    keywords: article.tags,
    wordCount: article.wordCount,
    authorName: PUBLISHER,
  });

  // Metas are sorted newest first, so index + 1 is the older neighbour.
  const allArticles = getAllWechatArticleMetas();
  const currentIndex = allArticles.findIndex((item) => item.slug === slug);
  const newerArticle = currentIndex > 0 ? allArticles[currentIndex - 1] : null;
  const olderArticle =
    currentIndex !== -1 && currentIndex < allArticles.length - 1
      ? allArticles[currentIndex + 1]
      : null;
  const relatedArticles = allArticles
    .filter((item) => item.slug !== slug)
    .map((item) => ({
      item,
      score:
        (item.category && item.category === article.category ? 2 : 0) +
        sharedTagCount(item.tags, article.tags),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ item }) => item);

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto max-w-3xl px-4 pb-14 sm:px-6">
        <nav aria-label="面包屑" className="mb-6 flex flex-wrap items-center gap-1.5 text-sm text-slate-500 dark:text-slate-600">
          <Link href="/" className="transition hover:text-[var(--brand-color-text)]">
            首页
          </Link>
          <span aria-hidden="true">/</span>
          <Link href="/discoveries" className="transition hover:text-[var(--brand-color-text)]">
            发现
          </Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-slate-700 dark:text-slate-800">
            {article.title}
          </span>
        </nav>

        <article className={`overflow-hidden rounded-lg ${uiSurfaces.panel}`}>
          <div className="relative aspect-[16/9] w-full bg-slate-200/60">
            <Image
              src={article.cover}
              alt={article.title}
              fill
              priority
              sizes="(max-width: 768px) 100vw, 768px"
              className="object-cover"
            />
          </div>

          <div className="px-5 py-6 sm:px-8 sm:py-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-600">
              {article.issue ? (
                <span className="font-semibold text-brand-700 dark:text-brand-800">{article.issue}</span>
              ) : null}
              <time dateTime={displayDate} className="font-mono tabular-nums">{formatDate(displayDate)}</time>
            </div>

            <h1 className="mt-3 text-2xl font-semibold leading-9 text-slate-950 text-pretty dark:text-slate-900 sm:text-3xl">
              {article.title}
            </h1>

            <div
              className="prose prose-slate dark:prose-invert mt-6 max-w-none prose-a:text-brand-700 dark:prose-a:text-brand-400 prose-img:rounded-lg"
              dangerouslySetInnerHTML={{ __html: article.contentHtml }}
            />

            {article.tags?.length ? (
              <ul className="mt-8 flex flex-wrap gap-2" aria-label="文章标签">
                {article.tags.map((tag) => (
                  <li key={tag}>
                    <Link
                      href={`/discoveries/topics/${encodeURIComponent(tag)}`}
                      className="inline-flex rounded-full border border-slate-200/80 px-3 py-1 text-xs text-slate-600 transition hover:border-brand-500 hover:text-brand-700 dark:border-slate-400/50 dark:text-slate-700"
                    >
                      {tag}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}

            {article.wechatFirst ? (
              <div className="mt-8 border-t border-slate-200/70 pt-5 text-sm text-slate-500 dark:border-slate-400/50 dark:text-slate-600">
                {article.wechatUrl ? (
                  <>
                    <span>首发于 libereal.cn，同步发布于微信服务号。</span>
                    <a
                      href={article.wechatUrl}
                      target="_blank"
                      rel="nofollow noreferrer"
                      className="ml-2 inline-flex items-center gap-1 font-medium text-brand-700 transition hover:text-brand-900"
                    >
                      查看微信原文
                      <ExternalLink size={13} />
                    </a>
                  </>
                ) : (
                  <span>首发于 libereal.cn。</span>
                )}
              </div>
            ) : null}
          </div>
        </article>

        {newerArticle || olderArticle ? (
          <nav aria-label="上下篇导航" className="mt-6 grid gap-3 sm:grid-cols-2">
            {olderArticle ? (
              <Link
                href={`/discoveries/${olderArticle.slug}`}
                className={`rounded-lg p-4 transition ${uiSurfaces.panel}`}
              >
                <span className="text-xs text-slate-500 dark:text-slate-600">上一篇</span>
                <span className="mt-1 block text-sm font-medium text-slate-900 dark:text-slate-800">
                  {olderArticle.title}
                </span>
              </Link>
            ) : (
              <span aria-hidden="true" className="hidden sm:block" />
            )}
            {newerArticle ? (
              <Link
                href={`/discoveries/${newerArticle.slug}`}
                className={`rounded-lg p-4 text-right transition ${uiSurfaces.panel}`}
              >
                <span className="text-xs text-slate-500 dark:text-slate-600">下一篇</span>
                <span className="mt-1 block text-sm font-medium text-slate-900 dark:text-slate-800">
                  {newerArticle.title}
                </span>
              </Link>
            ) : null}
          </nav>
        ) : null}

        {relatedArticles.length ? (
          <section aria-labelledby="related-heading" className="mt-8">
            <h2 id="related-heading" className="text-base font-semibold text-slate-900 dark:text-slate-800">
              相关文章
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-3">
              {relatedArticles.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/discoveries/${item.slug}`}
                    className={`block rounded-lg p-4 transition ${uiSurfaces.panel}`}
                  >
                    <span className="block text-sm font-medium text-slate-900 dark:text-slate-800">
                      {item.title}
                    </span>
                    <span className="mt-2 block text-xs text-slate-500 dark:text-slate-600">
                      {formatDate(item.publishedDate ?? item.date)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
      <SiteFooter />
      <MobileBottomNav />
      <JsonLd data={jsonLd} />
      <JsonLd
        data={buildBreadcrumbListJsonLd([
          { name: '首页', path: '/' },
          { name: '发现', path: '/discoveries' },
          { name: article.title, path: `/discoveries/${slug}` },
        ])}
      />
    </div>
  );
}
