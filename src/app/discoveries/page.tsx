import type { Metadata } from 'next';
import Image from 'next/image';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import DiscoveriesClient from '@/components/discoveries/DiscoveriesClient';
import DiscoveriesTabs, { type DiscoveriesTab } from '@/components/discoveries/DiscoveriesTabs';
import WechatArticleList from '@/components/discoveries/WechatArticleList';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getAllWechatArticleMetas } from '@/lib/wechat-articles';
import { WECHAT_ARTICLE_PREVIEW_COUNT } from '@/data/wechat-articles';
import { DISCOVERY_JOURNALS, type DiscoveryJournalId } from '@/data/discoveries';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '科研发现：实验室科普与期刊论文速递',
  description:
    '汇集 LIBEREAL 实验室科普专栏与生物医药权威期刊近期论文动态，覆盖抗体保存、细胞培养、Western Blot、IHC 与分子实验常见排查经验。',
  path: '/discoveries',
});

function isDiscoveryJournalId(value: string | undefined): value is DiscoveryJournalId {
  return DISCOVERY_JOURNALS.some((journal) => journal.id === value);
}

export default async function DiscoveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; journal?: string }>;
}) {
  const { tab, journal } = await searchParams;
  const activeTab: DiscoveriesTab = tab === 'journals' ? 'journals' : 'articles';
  const initialJournal = isDiscoveryJournalId(journal) ? journal : undefined;
  const articles = activeTab === 'articles' ? getAllWechatArticleMetas() : [];

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-14 pt-6 sm:px-6">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '学术支持', href: '/academic-support' }, { label: '发现' }]} />

        <header className={`mb-8 grid gap-6 overflow-hidden rounded-brand-lg p-6 sm:p-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center ${uiSurfaces.panelStrong}`}>
          <div>
            <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>LIBEREAL 发现</p>
            <h1 className={`mt-2 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>发现</h1>
            <p className={`mt-3 max-w-xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
              汇集实验室科普实践文章与生物医药期刊近期论文动态，覆盖抗体保存、细胞培养、Western Blot 与常见排查经验。
            </p>
          </div>
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)]">
            <Image
              src="/images/home/resource-methods.webp"
              alt="查阅科研资料"
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 460px"
              className={`object-cover object-center ${uiSurfaces.lightMediaHero}`}
            />
          </div>
        </header>

        <DiscoveriesTabs active={activeTab} />

        {activeTab === 'articles' ? (
          <WechatArticleList
            articles={articles.slice(0, WECHAT_ARTICLE_PREVIEW_COUNT)}
            showAllHref={articles.length > WECHAT_ARTICLE_PREVIEW_COUNT ? '/discoveries/articles' : undefined}
          />
        ) : (
          <DiscoveriesClient key={initialJournal ?? 'all'} initialJournal={initialJournal} />
        )}
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
