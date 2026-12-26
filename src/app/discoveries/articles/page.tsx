import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import WechatArticleList from '@/components/discoveries/WechatArticleList';
import { getAllWechatArticleMetas } from '@/lib/wechat-articles';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '实验室科普与实验实践全部文章',
  description:
    '按发布时间浏览 LIBEREAL 全部实验室科普与科研实践文章，涵盖抗体选型保存、细胞污染鉴定、qPCR 引物设计、试剂库存管理与日常实验排查清单。',
  path: '/discoveries/articles',
});

export default function WechatArticlesArchivePage() {
  const articles = getAllWechatArticleMetas();

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-14 pt-6 sm:px-6">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '学术支持', href: '/academic-support' }, { label: '发现', href: '/discoveries' }, { label: '全部文章' }]} />
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--brand-color-border)] pb-5">
          <div>
            <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>实验室科普专栏</p>
            <h1 className={`mt-1 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>全部文章</h1>
          </div>
          <Link
            href="/discoveries"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand px-3 text-[length:var(--type-button)] font-medium ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            返回发现
          </Link>
        </header>
        <WechatArticleList articles={articles} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
