import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import JsonLd from '@/components/JsonLd';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getAllWechatArticleSlugs, getWechatArticleBySlug } from '@/lib/wechat-articles';
import { buildBreadcrumbListJsonLd } from '@/lib/seo/json-ld';
import { enrichSeoDescription } from '@/lib/seo/page-metadata';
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
  const description = enrichSeoDescription(
    article.summary,
    'LIBEREAL 实验室科普与生物科研实践指南，分享一线实验技巧、试剂管理与排查经验。',
  );
  return {
    title: article.title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      locale: 'zh_CN',
      title: article.title,
      description,
      url,
      publishedTime: article.publishedDate ?? article.date,
      modifiedTime: article.dateModified ?? article.publishedDate ?? article.date,
      images: cover ? [{ url: cover }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: article.title,
      description,
      images: cover ? [cover] : undefined,
    },
  };
}

function formatDate(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return `${parsed.getFullYear()} 年 ${parsed.getMonth() + 1} 月 ${parsed.getDate()} 日`;
}

export default async function WechatArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = getWechatArticleBySlug(slug);
  if (!article) notFound();

  const url = canonicalSiteUrl(`/discoveries/${slug}`);
  const displayDate = article.publishedDate ?? article.date;
  const modifiedDate = article.dateModified ?? displayDate;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.summary,
    image: article.cover ? toAbsoluteCanonicalUrl(article.cover) : undefined,
    datePublished: displayDate,
    dateModified: modifiedDate,
    mainEntityOfPage: url,
    author: { '@type': 'Organization', name: PUBLISHER },
    publisher: { '@type': 'Organization', name: PUBLISHER },
  };

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-3xl px-4 pb-14 pt-6 sm:px-6">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '学术支持', href: '/academic-support' }, { label: '发现', href: '/discoveries' }, { label: article.title }]} />

        <Link
          href="/discoveries"
          className={`mb-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-brand text-[length:var(--type-button)] font-medium ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          返回发现
        </Link>

        <article className={`overflow-hidden rounded-brand-lg ${uiSurfaces.panelStrong}`}>
          <div className="relative aspect-[16/9] w-full border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)]">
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
            <div className={`flex flex-wrap items-center gap-2 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
              {article.issue ? (
                <span className={`font-medium ${uiSurfaces.textInteractive}`}>{article.issue}</span>
              ) : null}
              <time dateTime={displayDate} className="font-mono tabular-nums">{formatDate(displayDate)}</time>
            </div>

            <h1 className={`mt-3 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
              {article.title}
            </h1>

            <div
              className="prose prose-slate dark:prose-invert mt-6 max-w-none prose-a:text-brand-700 dark:prose-a:text-brand-400 prose-img:rounded-brand"
              dangerouslySetInnerHTML={{ __html: article.contentHtml }}
            />

            {article.wechatFirst ? (
              <div className={`mt-8 border-t border-[var(--brand-color-border)] pt-5 text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>
                {article.wechatUrl ? (
                  <a
                    href={article.wechatUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex min-h-[44px] items-center gap-1.5 font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    本文首发于微信服务号
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <span>本文首发于微信服务号。</span>
                )}
              </div>
            ) : null}
          </div>
        </article>

        <nav aria-label="文章导航" className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/discoveries"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand px-4 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            返回发现
          </Link>
          <Link
            href="/discoveries/articles"
            className={`inline-flex min-h-[44px] items-center rounded-brand px-4 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            查看全部文章 →
          </Link>
        </nav>
      </main>
      <SiteFooter />
      <MobileBottomNav />
      <JsonLd data={jsonLd} />
      <JsonLd
        data={buildBreadcrumbListJsonLd([
          { name: '首页', path: '/' },
          { name: '学术支持', path: '/academic-support' },
          { name: '发现', path: '/discoveries' },
          { name: article.title },
        ])}
      />
    </div>
  );
}
