import { Suspense } from 'react';
import type { Metadata } from 'next';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import PublicToolsDirectory from '@/components/scenes/PublicToolsDirectory';
import ResearchToolsNav from '@/components/research-tools/ResearchToolsNav';
import SiteFooter from '@/components/SiteFooter';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '公共工具与分析软件：生物信息与科研分析导航',
  description:
    '按研究方向浏览常用免费与开源科研分析工具，覆盖抗体验证、分子克隆、生信数据库、实验图像量化、流式分析与文献管理，助力日常实验设计与数据处理。',
  path: '/public-tools',
});

export default function PublicToolsPage() {
  return (
    <div className={`min-h-screen ${uiSurfaces.servicePage}`}>
      <AdaptiveHeaderWithProductSearch showNav />
      <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-12">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '研究工具', href: '/research-tools' },
            { label: '公共工具与分析软件' },
          ]}
        />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-5">
          <h1
            className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
          >
            公共工具与分析软件
          </h1>
        </header>

        <ResearchToolsNav active="public-tools" />

        <section
          id="public-tools"
          className={`rounded-brand-lg p-4 sm:p-6 ${uiSurfaces.panelStrong}`}
        >
          <Suspense fallback={<div className="min-h-[240px]" />}>
            <PublicToolsDirectory />
          </Suspense>
        </section>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
