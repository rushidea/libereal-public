import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ResearchToolsNav from '@/components/research-tools/ResearchToolsNav';
import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import SiteFooter from '@/components/SiteFooter';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '荧光光谱查看器：染料激发发射光谱与通道搭配',
  description:
    '在线查看并比对常见荧光染料的激发与发射光谱曲线，结合常用激光波长与滤光片配置，辅助流式细胞术与多色免疫荧光实验的通道搭配与溢漏评估。',
  path: '/research-tools/spectra',
});

export default function ResearchToolsSpectraPage() {
  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Breadcrumb
          className="mb-2"
          items={[
            { label: '首页', href: '/' },
            { label: '研究工具', href: '/research-tools' },
            { label: '荧光光谱' },
          ]}
        />
        <h1 className="sr-only">荧光光谱查看器</h1>

        <ResearchToolsNav active="spectra" />

        <SpectrumViewer />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
