import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ResearchToolsNav from '@/components/research-tools/ResearchToolsNav';
import SiteFooter from '@/components/SiteFooter';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';
import ResearchToolsCdMarkersClient from './ResearchToolsCdMarkersClient';

export const metadata: Metadata = buildSeoPageMetadata({
  title: 'CD 分子标志物查询（HLDA）：细胞谱系与流式通道参考',
  description:
    '按 CD 编号、别名与免疫细胞谱系快速检索常用 CD 分子标志物，辅助流式细胞术 Panel 设计、免疫分型与抗体选型。',
  path: '/research-tools/cd-markers',
});

export default function ResearchToolsCdMarkersPage() {
  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Breadcrumb
          className="mb-2"
          items={[
            { label: '首页', href: '/' },
            { label: '研究工具', href: '/research-tools' },
            { label: 'CD 分子查询' },
          ]}
        />
        <h1 className="sr-only">CD 分子查询</h1>

        <ResearchToolsNav active="cd-markers" />

        <ResearchToolsCdMarkersClient />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
