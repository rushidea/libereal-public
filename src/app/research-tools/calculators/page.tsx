import { Suspense } from 'react';
import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ResearchToolsNav from '@/components/research-tools/ResearchToolsNav';
import SiteFooter from '@/components/SiteFooter';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';
import ResearchToolsCalculatorsClient from './ResearchToolsCalculatorsClient';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '科研计算工具：稀释、缓冲液、分子量与 ELISA 拟合',
  description:
    '提供面向湿实验的免费科研计算工具，包括溶液稀释（C₁V₁=C₂V₂）、溶液配制、缓冲液配方、分子量计算、单位换算与 ELISA 四参数（4PL）曲线拟合。',
  path: '/research-tools/calculators',
});

export default function ResearchToolsCalculatorsPage() {
  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '研究工具', href: '/research-tools' },
            { label: '计算工具' },
          ]}
        />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-5">
          <h1
            className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
          >
            计算工具
          </h1>
          <p className={`mt-1.5 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
            溶液稀释、缓冲液配制、分子量与单位换算及 ELISA 四参数拟合。
          </p>
        </header>

        <ResearchToolsNav active="calculators" />

        <Suspense fallback={<div className={`min-h-[320px] rounded-brand-lg ${uiSurfaces.panel}`} />}>
          <ResearchToolsCalculatorsClient />
        </Suspense>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
