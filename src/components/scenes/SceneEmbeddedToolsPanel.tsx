'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Calculator, Search, X } from 'lucide-react';
import type { SceneEmbeddedToolId } from '@/data/knowledge-cross-links';
import type { SceneUiCopy } from '@/lib/scene-ui-copy';
import { uiSurfaces } from '@/lib/ui-surfaces';

function ToolLoadingSkeleton() {
  return (
    <div
      className="space-y-3 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-4"
      aria-live="polite"
      aria-label="正在加载交互工具"
    >
      <div className={`h-5 w-40 rounded-brand-sm ${uiSurfaces.skeleton}`} />
      <div className={`h-24 w-full rounded-brand ${uiSurfaces.skeleton}`} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className={`h-11 rounded-brand ${uiSurfaces.skeleton}`} />
        <div className={`h-11 rounded-brand ${uiSurfaces.skeleton}`} />
      </div>
    </div>
  );
}

const ElisaCurveCalculator = dynamic(
  () => import('@/components/calculators/ElisaCurveCalculator'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const SpectrumViewer = dynamic(
  () => import('@/components/spectra/SpectrumViewer'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const CDMarkerTable = dynamic(
  () => import('@/components/support/CDMarkerTable'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const BufferCalculator = dynamic(
  () => import('@/components/calculators/BufferCalculator'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const DilutionCalculator = dynamic(
  () => import('@/components/calculators/DilutionCalculator'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const SolutionCalculator = dynamic(
  () => import('@/components/calculators/SolutionCalculator'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const MWCalculator = dynamic(
  () => import('@/components/calculators/MWCalculator'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const UnitConverter = dynamic(
  () => import('@/components/calculators/UnitConverter'),
  { ssr: false, loading: () => <ToolLoadingSkeleton /> },
);

const TOOL_LABELS: Record<SceneEmbeddedToolId, string> = {
  elisa: 'ELISA 曲线拟合',
  spectra: '荧光光谱查看',
  'cd-markers': 'CD 标志物查询',
  'buffer-calc': '缓冲液计算',
  'dilution-calc': '稀释计算',
  'solution-calc': '溶液配制',
  'mw-calc': '分子量计算',
  'unit-calc': '单位换算',
};

type SceneEmbeddedToolsPanelProps = {
  toolIds: readonly SceneEmbeddedToolId[];
  elisaGuide?: SceneUiCopy['calculatorGuide'];
};

function CDMarkerToolBody() {
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div className="space-y-4">
      <div className="relative w-full max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="搜索 CD 编号或别名..."
          aria-label="搜索 CD 标志物"
          className={`min-h-[44px] w-full rounded-brand border border-[var(--surface-border)] bg-[var(--surface-input)] py-2 pl-9 pr-11 text-[length:var(--type-card-body)] [&::-webkit-search-cancel-button]:appearance-none ${uiSurfaces.text} placeholder:text-[var(--brand-color-text-secondary)] ${uiSurfaces.focusRing}`}
        />
        {searchQuery ? (
          <button
            type="button"
            aria-label="清空 CD 标志物搜索"
            onClick={() => setSearchQuery('')}
            className={`absolute right-0.5 top-1/2 inline-flex h-[44px] w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-brand-sm text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <CDMarkerTable searchQuery={searchQuery} />
    </div>
  );
}

export default function SceneEmbeddedToolsPanel({
  toolIds,
  elisaGuide,
}: SceneEmbeddedToolsPanelProps) {
  const [selectedTool, setSelectedTool] = useState<SceneEmbeddedToolId>(
    () => toolIds[0] ?? 'dilution-calc',
  );

  if (toolIds.length === 0) return null;

  const activeTool = toolIds.includes(selectedTool) ? selectedTool : toolIds[0];

  const renderTool = (toolId: SceneEmbeddedToolId) => {
    switch (toolId) {
      case 'elisa':
        return (
          <ElisaCurveCalculator
            guideTitle={elisaGuide?.title}
            guideItems={elisaGuide?.items}
            toolTitle={elisaGuide?.toolTitle}
            toolSummary={elisaGuide?.toolSummary}
          />
        );
      case 'spectra':
        return (
          <div className="space-y-3">
            <div>
              <h3
                className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}
              >
                荧光光谱与仪器通道
              </h3>
              <p className={`mt-1 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                选择常用流式染料，结合预设仪器或手动激光/滤光片配置，快速查看激发、发射光谱与通道兼容性。
              </p>
            </div>
            <SpectrumViewer />
          </div>
        );
      case 'cd-markers':
        return <CDMarkerToolBody />;
      case 'buffer-calc':
        return <BufferCalculator />;
      case 'dilution-calc':
        return <DilutionCalculator />;
      case 'solution-calc':
        return <SolutionCalculator />;
      case 'mw-calc':
        return <MWCalculator />;
      case 'unit-calc':
        return <UnitConverter />;
    }
  };

  return (
    <div className={`rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calculator
            className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
            aria-hidden="true"
          />
          <h3
            className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            {toolIds.length === 1 ? TOOL_LABELS[activeTool] : '站内计算与查询工具'}
          </h3>
        </div>
      </div>

      {toolIds.length > 1 ? (
        <div
          role="tablist"
          aria-label="切换本场景交互工具"
          className="mb-4 flex min-w-0 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {toolIds.map((toolId) => {
            const active = toolId === activeTool;
            return (
              <button
                key={toolId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedTool(toolId)}
                className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  active
                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'border-[var(--surface-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                {TOOL_LABELS[toolId]}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="min-w-0 overflow-x-auto">{renderTool(activeTool)}</div>
    </div>
  );
}
