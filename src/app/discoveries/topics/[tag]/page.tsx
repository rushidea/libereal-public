import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import JsonLd from '@/components/JsonLd';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getAllWechatArticleMetas } from '@/lib/wechat-articles';
import { buildBreadcrumbListJsonLd } from '@/lib/seo/json-ld';
import { SITE_DISPLAY_NAME } from '@/lib/seo/site-identity';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

type TopicPageProps = { params: Promise<{ tag: string }> };

/**
 * Minimum articles before a tag page is worth indexing. A page listing one or
 * two posts reads as thin/doorway content, which can hurt the whole site, so
 * those tags stay ungenerated rather than published half-empty.
 */
const MIN_ARTICLES_PER_TOPIC = 3;

function articlesForTag(tag: string) {
  return getAllWechatArticleMetas().filter((article) => article.tags?.includes(tag));
}

export function generateStaticParams() {
  const counts = new Map<string, number>();
  for (const article of getAllWechatArticleMetas()) {
    for (const tag of article.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= MIN_ARTICLES_PER_TOPIC)
    .map(([tag]) => ({ tag }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: TopicPageProps): Promise<Metadata> {
  const { tag } = await params;
  const decoded = decodeURIComponent(tag);
  const articles = articlesForTag(decoded);
  if (articles.length < MIN_ARTICLES_PER_TOPIC) return { title: '话题未找到' };

  const title = `${decoded} 相关文章`;
  const description = `LIBEREAL 服务号关于「${decoded}」的 ${articles.length} 篇文章，涵盖实验方法、选型要点与常见问题。`;
  const url = canonicalSiteUrl(`/discoveries/topics/${encodeURIComponent(decoded)}`);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      title,
      description,
      url,
      siteName: SITE_DISPLAY_NAME,
      locale: 'zh_CN',
    },
  };
}

export default async function DiscoveriesTopicPage({ params }: TopicPageProps) {
  const { tag } = await params;
  const decoded = decodeURIComponent(tag);
  const articles = articlesForTag(decoded);
  if (articles.length < MIN_ARTICLES_PER_TOPIC) notFound();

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
            {decoded}
          </span>
        </nav>

        <header className={`rounded-lg p-6 sm:p-8 ${uiSurfaces.panel}`}>
          <p className="text-sm font-medium text-brand-700 dark:text-brand-800">LIBEREAL 服务号</p>
          <h1 className="mt-2 text-2xl font-semibold leading-9 text-slate-950 dark:text-slate-900 sm:text-3xl">
            {decoded} 相关文章
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-700">
            共 {articles.length} 篇，按发表时间倒序。
          </p>
        </header>

        <ul className="mt-6 grid gap-3">
          {articles.map((article) => (
            <li key={article.slug}>
              <Link
                href={`/discoveries/${article.slug}`}
                className={`block rounded-lg p-5 transition ${uiSurfaces.panel}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-600">
                  {article.issue ? (
                    <span className="font-semibold text-brand-700 dark:text-brand-800">{article.issue}</span>
                  ) : null}
                  <time dateTime={article.publishedDate ?? article.date} className="font-mono tabular-nums">
                    {article.publishedDate ?? article.date}
                  </time>
                </div>
                <h2 className="mt-2 text-lg font-semibold text-slate-900 dark:text-slate-800">
                  {article.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-700">
                  {article.summary}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
      <MobileBottomNav />
      <JsonLd
        data={buildBreadcrumbListJsonLd([
          { name: '首页', path: '/' },
          { name: '发现', path: '/discoveries' },
          { name: decoded, path: `/discoveries/topics/${encodeURIComponent(decoded)}` },
        ])}
      />
    </div>
  );
}
