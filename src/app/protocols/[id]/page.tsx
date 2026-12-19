'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, Copy, Printer } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { ProtocolDetailHeroBackdrop } from '@/components/protocols/ProtocolCategoryArtwork';
import ProtocolNotesTabs from '@/components/protocols/ProtocolNotesTabs';
import ProtocolSchematicPanel from '@/components/protocols/ProtocolSchematicPanel';
import ProtocolWorkbenchSidebar from '@/components/protocols/ProtocolWorkbenchSidebar';
import ProtocolWorkflowStrip, {
  type WorkflowStageNode,
} from '@/components/protocols/ProtocolWorkflowStrip';
import { getSchematicForProtocol } from '@/components/protocols/schematics';
import {
  getRelatedBuffersForProtocol,
  getRelatedTrendsForProtocol,
} from '@/data/knowledge-cross-links';
import { getProtocolById, type Protocol } from '@/data/protocols-detail';
import { parseProtocolSteps } from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

const DIFFICULTY_DOT_CLASS: Record<Protocol['difficulty'], string> = {
  基础: 'bg-[var(--brand-color-success)]',
  中级: 'bg-[var(--brand-color-warning)]',
  高级: 'bg-[var(--brand-color-error)]',
};

export default function ProtocolDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;

  const protocol = getProtocolById(id);
  const backParams = searchParams.toString();
  const backHref = `/protocols${backParams ? `?${backParams}` : ''}`;

  const [checkedSteps, setCheckedSteps] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);
  const [activeStageId, setActiveStageId] = useState<string | undefined>(undefined);

  const parsed = useMemo(
    () => (protocol ? parseProtocolSteps(protocol.steps) : null),
    [protocol],
  );

  const relatedBuffers = useMemo(
    () => (protocol ? getRelatedBuffersForProtocol(protocol.id) : []),
    [protocol],
  );

  const relatedTrends = useMemo(
    () => (protocol ? getRelatedTrendsForProtocol(protocol.id) : []),
    [protocol],
  );

  const schematic = useMemo(
    () =>
      protocol
        ? getSchematicForProtocol(protocol.id, protocol.schematicId)
        : undefined,
    [protocol],
  );

  const workflowStages: WorkflowStageNode[] = useMemo(() => {
    if (!parsed) return [];
    return parsed.sections.map((section, idx) => {
      const completedSteps = section.items.filter((step) =>
        checkedSteps.includes(step.index),
      ).length;
      return {
        id: `protocol-stage-${idx}`,
        index: idx + 1,
        title: section.title ?? `阶段 ${idx + 1}`,
        completedSteps,
        totalSteps: section.items.length,
      };
    });
  }, [checkedSteps, parsed]);

  if (!protocol || !parsed) {
    return (
      <>
        <AdaptiveHeader showNav={true} />
        <div className={`flex min-h-[70vh] items-center justify-center px-4 ${uiSurfaces.servicePage}`}>
          <div className={`w-full max-w-md rounded-[var(--brand-border-radius-lg)] p-8 text-center ${uiSurfaces.panel}`}>
            <h1 className={`mb-2 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
              实验方案未找到
            </h1>
            <p className={`mb-5 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              请检查链接地址，或返回方案库重新查找。
            </p>
            <Link
              href="/protocols"
              className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
            >
              返回实验方案库
            </Link>
          </div>
        </div>
        <MobileBottomNav />
        <SiteFooter />
      </>
    );
  }

  const Icon = protocol.icon;
  const dotClass = DIFFICULTY_DOT_CLASS[protocol.difficulty];

  const toggleStep = (index: number) => {
    setCheckedSteps((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index],
    );
  };

  const handleCopySteps = async () => {
    const lines = [protocol.title, ''];
    for (const section of parsed.sections) {
      if (section.title) lines.push(`【${section.title}】`);
      for (const item of section.items) {
        lines.push(`${item.index}. ${item.text}`);
      }
      lines.push('');
    }
    try {
      await navigator.clipboard?.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className={`min-h-screen overflow-x-clip pb-20 lg:pb-10 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
          <Breadcrumb
            items={[
              { label: '首页', href: '/' },
              { label: '实验方案库', href: backHref },
              { label: protocol.title },
            ]}
          />

          <div className="mb-4">
            <Link
              href={backHref}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--brand-border-radius)] px-3.5 text-[length:var(--type-button)] font-medium sm:min-h-[38px] ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>返回方案库</span>
            </Link>
          </div>

          {/* 2-Column Workbench: 68% Main Flow on Left, 32% Sticky Companion Resources on Right */}
          <div className="space-y-5 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6 lg:space-y-0 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              {/* Overview Header Card */}
              <section className={`relative isolate overflow-hidden rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
                <ProtocolDetailHeroBackdrop category={protocol.category} />
                <div className="relative">
                  <div className="flex items-start gap-4 sm:max-w-[74%]">
                    <div className="libereal-icon-tile mt-0.5 h-11 w-11 shrink-0 sm:h-12 sm:w-12">
                      <Icon className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h1
                        className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
                      >
                        {protocol.title}
                      </h1>
                      <div
                        className={`mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}
                      >
                        <span className={`inline-flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                          <span>{protocol.difficulty}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <Link
                          href={`/protocols?category=${encodeURIComponent(protocol.category)}`}
                          className={`hover:underline hover:underline-offset-4 ${uiSurfaces.textInteractive}`}
                        >
                          {protocol.category}
                        </Link>
                        <span aria-hidden="true">·</span>
                        <span>预计耗时 {protocol.duration}</span>
                      </div>
                    </div>
                  </div>

                  <p
                    className={`mt-4 sm:max-w-[76%] text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}
                  >
                    {protocol.description}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--brand-color-hairline)] pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopySteps}
                        className={`${copied ? uiSurfaces.buttonSecondary : uiSurfaces.button} ${uiSurfaces.focusRing}`}
                      >
                        {copied ? (
                          <Check className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{copied ? '已复制完整步骤' : '复制步骤'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className={`${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                      >
                        <Printer className="h-4 w-4" aria-hidden="true" />
                        <span>打印方案</span>
                      </button>
                    </div>

                    <div
                      className={`flex items-center gap-3 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}
                    >
                      <span>
                        操作进度：{checkedSteps.length} / {parsed.totalSteps}
                      </span>
                      {checkedSteps.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setCheckedSteps([])}
                          className={`min-h-[44px] px-1 underline sm:min-h-[36px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                        >
                          清空勾选
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>

              {/* Scheme B Collapsible High-Precision Scientific Vector Schematic */}
              {schematic ? <ProtocolSchematicPanel schematic={schematic} /> : null}

              {/* Steps Section with Scheme A Embedded Interactive Workflow Strip */}
              <section
                aria-labelledby="protocol-steps-heading"
                className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}
              >
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--brand-color-hairline)] pb-3">
                  <h2
                    id="protocol-steps-heading"
                    className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
                  >
                    实验步骤
                  </h2>
                  <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                    点击序号可勾记当前操作进度
                  </span>
                </div>

                <div className="mb-5">
                  <ProtocolWorkflowStrip
                    stages={workflowStages}
                    activeStageId={activeStageId}
                    onSelectStage={setActiveStageId}
                  />
                </div>

                <div className="space-y-6">
                  {parsed.sections.map((section, sIdx) => {
                    const stageAnchorId = `protocol-stage-${sIdx}`;
                    return (
                      <div key={sIdx} id={stageAnchorId} className="scroll-mt-24">
                        {section.title ? (
                          <div className="mb-3 flex flex-wrap items-center gap-2.5">
                            <span className="rounded bg-[var(--brand-color-bg-active)] px-2 py-0.5 font-mono text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                              阶段 {sIdx + 1}
                            </span>
                            <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                              {section.title}
                            </h3>
                          </div>
                        ) : null}

                        <ol className="space-y-3">
                          {section.items.map((step) => {
                            const isDone = checkedSteps.includes(step.index);
                            return (
                              <li key={step.index} className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-x-2">
                                <button
                                  type="button"
                                  onClick={() => toggleStep(step.index)}
                                  aria-pressed={isDone}
                                  aria-label={`标记第 ${step.index} 步完成`}
                                  className={`-mt-1 inline-flex size-[44px] cursor-pointer items-center justify-center rounded-full transition-transform active:scale-95 ${uiSurfaces.focusRing}`}
                                >
                                  <span
                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-full border text-[length:var(--type-meta)] font-medium tabular-nums transition-colors ${
                                      isDone
                                        ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                                        : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-interactive)]'
                                    }`}
                                  >
                                    {isDone ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : step.index}
                                  </span>
                                </button>
                                <span
                                  className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${
                                    isDone ? `line-through ${uiSurfaces.textSecondary}` : uiSurfaces.text
                                  }`}
                                >
                                  {step.text}
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Merged Anti-Clutter Tabbed Notes Card (Pitfalls + Community Bench Tricks) */}
              <ProtocolNotesTabs
                tips={protocol.tips}
                communityTips={protocol.communityTips}
              />
            </div>

            {/* Right Sticky Workbench Sidebar (Companion Buffers, Research Trends, Catalog Reagents) */}
            <ProtocolWorkbenchSidebar
              relatedBuffers={relatedBuffers}
              relatedTrends={relatedTrends}
              relatedProducts={protocol.relatedProducts}
              category={protocol.category}
            />
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
