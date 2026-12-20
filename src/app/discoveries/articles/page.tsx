import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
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
      <main className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
        <Link
          href="/discoveries"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-color-text-secondary)] transition hover:text-[var(--brand-color-text)]"
        >
          <ArrowLeft size={16} />
          返回发现
        </Link>
        <h1 className="mb-6 text-2xl font-semibold text-[var(--brand-color-text)] sm:text-3xl">全部文章</h1>
        <WechatArticleList articles={articles} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
