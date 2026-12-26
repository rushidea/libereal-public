import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Compass, Library } from 'lucide-react';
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
            { label: '公共分析工具' },
          ]}
        />

        <header className="mb-6 flex flex-col gap-5 border-b border-[var(--brand-color-border)] pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
              研究工具导航
            </p>
            <h1
              className={`mt-1.5 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
            >
              公共工具与分析软件
            </h1>
            <p className={`mt-2.5 max-w-2xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
              覆盖抗体验证、分子与序列分析、生信数据库、实验图像量化与文献管理等常用免费或开源工具。
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/scenes"
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-brand px-4 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              实验场景
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/protocols"
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-brand px-4 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
            >
              <Library className="h-4 w-4" aria-hidden="true" />
              标准实验方法
            </Link>
          </div>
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
