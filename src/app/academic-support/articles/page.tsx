import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import WechatArticleList from '@/components/discoveries/WechatArticleList';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getAllWechatArticleMetas } from '@/lib/wechat-articles';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '服务号科普文章：实验室选型与排查指南',
  description:
    '按发布时间浏览 LIBEREAL 服务号全部实验室科普与科研实践文章，涵盖抗体选型保存、细胞污染鉴定、qPCR 引物设计、试剂库存管理与日常实验排查清单。',
  path: '/academic-support/articles',
});

export default function AcademicArticlesPage() {
  const articles = getAllWechatArticleMetas();

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-14 pt-6 sm:px-6">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '学术支持', href: '/academic-support' },
            { label: '服务号文章' },
          ]}
        />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-5">
          <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
            学术支持
          </p>
          <h1
            className={`mt-1 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
          >
            服务号文章
          </h1>
          <p className={`mt-2 max-w-2xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
            汇总实验室选型经验、常见故障排查与日常科研实践专栏文章。
          </p>
        </header>

        <WechatArticleList articles={articles} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
