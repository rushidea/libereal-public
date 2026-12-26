'use client';

import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';

type SceneFlowSpectrumViewerProps = {
  theme: SceneTheme;
};

export default function SceneFlowSpectrumViewer(_props: SceneFlowSpectrumViewerProps) {
  void _props;
  return (
    <section className="mb-8">
      <div className="mb-4">
        <div className="mb-2 inline-flex items-center rounded-full border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
          Panel 光谱检查
        </div>
        <h2
          className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
        >
          荧光光谱与仪器通道
        </h2>
        <p className={`mt-1 max-w-3xl text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
          选择常用流式染料，结合预设仪器或手动激光/滤光片配置，快速查看激发、发射光谱与通道兼容性。
        </p>
      </div>
      <SpectrumViewer />
    </section>
  );
}
