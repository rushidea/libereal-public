'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, Copy, Printer } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import {
  ProtocolDetailHeroBackdrop,
  ProtocolDetailMobileBanner,
} from '@/components/protocols/ProtocolCategoryArtwork';
import ProtocolNotesTabs from '@/components/protocols/ProtocolNotesTabs';
import ProtocolSchematicPanel from '@/components/protocols/ProtocolSchematicPanel';
import ProtocolWorkbenchSidebar from '@/components/protocols/ProtocolWorkbenchSidebar';
import ProtocolWorkflowStrip, {
  type WorkflowStageNode,
} from '@/components/protocols/ProtocolWorkflowStrip';
import { getSchematicForProtocol } from '@/components/protocols/schematics';
import {
  getRelatedBuffersForProtocol,
  getRelatedScenesForProtocol,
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

  const relatedScenes = useMemo(
    () => (protocol ? getRelatedScenesForProtocol(protocol.id) : []),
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
              返回标准实验方法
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

      <div
        data-print-page="true"
        className={`min-h-screen overflow-x-clip pb-20 lg:pb-10 ${uiSurfaces.servicePage}`}
      >
        <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8 print:max-w-none print:px-0 print:py-0">
          <div data-print-hide="true" className="print:hidden">
            <Breadcrumb
              items={[
                { label: '首页', href: '/' },
                { label: '资源中心', href: '/resources' },
                { label: '标准实验方法', href: backHref },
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
          </div>

          {/* 2-Column Workbench on screen; pure 1-column article body when printed */}
          <div
            data-print-workbench="true"
            className="space-y-5 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6 lg:space-y-0 xl:grid-cols-[minmax(0,1fr)_340px]"
          >
            <article data-print-article="true" className="min-w-0 space-y-5 print:space-y-4">
              {/* Overview Header Card */}
              <section
                className={`relative isolate overflow-hidden rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 print:min-h-[136px] print:pb-5 ${uiSurfaces.panelStrong}`}
              >
                {/* Mobile Portrait (<640px) top illustration strip; Desktop (>=640px) & Print right illustration */}
                <ProtocolDetailMobileBanner category={protocol.category} />
                <ProtocolDetailHeroBackdrop category={protocol.category} />

                <div className="relative">
                  <div className="flex items-start gap-4 sm:max-w-[60%] print:max-w-[60%]">
                    <div
                      data-print-hide="true"
                      className="libereal-icon-tile mt-0.5 h-11 w-11 shrink-0 sm:h-12 sm:w-12 print:hidden"
                    >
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
                          <span
                            data-print-hide="true"
                            className={`h-1.5 w-1.5 rounded-full print:hidden ${dotClass}`}
                            aria-hidden="true"
                          />
                          <span>难度：{protocol.difficulty}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{protocol.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>预计耗时 {protocol.duration}</span>
                      </div>
                    </div>
                  </div>

                  <p
                    className={`mt-4 sm:max-w-[60%] print:max-w-[60%] text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}
                  >
                    {protocol.description}
                  </p>

                  {relatedBuffers.length > 0 ? (
                    <p className="mt-2.5 hidden text-[12px] leading-[1.55] text-[#374151] print:block print:max-w-[60%]">
                      配套缓冲液：{relatedBuffers.map((b) => b.name).join('；')}
                    </p>
                  ) : null}

                  {/* Action Toolbar (hidden when printing) */}
                  <div
                    data-print-hide="true"
                    className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--brand-color-hairline)] pt-4 print:hidden"
                  >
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

              {/* Steps Section */}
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
                  <span
                    data-print-hide="true"
                    className={`text-[length:var(--type-meta)] print:hidden ${uiSurfaces.textSecondary}`}
                  >
                    点击序号可勾记当前操作进度
                  </span>
                </div>

                <div data-print-hide="true" className="mb-5 print:hidden">
                  <ProtocolWorkflowStrip
                    stages={workflowStages}
                    activeStageId={activeStageId}
                    onSelectStage={setActiveStageId}
                  />
                </div>

                <div className="space-y-6 print:space-y-4">
                  {parsed.sections.map((section, sIdx) => {
                    const stageAnchorId = `protocol-stage-${sIdx}`;
                    return (
                      <div key={sIdx} id={stageAnchorId} className="scroll-mt-24 break-inside-avoid-page">
                        {section.title ? (
                          <div className="mb-3 flex flex-wrap items-center gap-2.5 print:mb-2">
                            <span className="rounded bg-[var(--brand-color-bg-active)] px-2 py-0.5 font-mono text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)] print:border print:border-[#d1d5db] print:bg-transparent print:text-[#111827]">
                              阶段 {sIdx + 1}
                            </span>
                            <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                              {section.title}
                            </h3>
                          </div>
                        ) : null}

                        <ol className="space-y-3 print:space-y-2">
                          {section.items.map((step) => {
                            const isDone = checkedSteps.includes(step.index);
                            return (
                              <li
                                key={step.index}
                                className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-x-2 print:grid-cols-[26px_minmax(0,1fr)] print:gap-x-1.5"
                              >
                                <button
                                  type="button"
                                  data-print-hide="true"
                                  onClick={() => toggleStep(step.index)}
                                  aria-pressed={isDone}
                                  aria-label={`标记第 ${step.index} 步完成`}
                                  className={`-mt-1 inline-flex size-[44px] cursor-pointer items-center justify-center rounded-full transition-transform active:scale-95 print:hidden ${uiSurfaces.focusRing}`}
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
                                  aria-hidden="true"
                                  className="hidden pt-0.5 font-mono text-[13px] font-medium tabular-nums text-[#111827] print:inline-block"
                                >
                                  {step.index}.
                                </span>
                                <span
                                  className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] print:no-underline! print:text-[#111827]! ${
                                    isDone ? `line-through print:no-underline ${uiSurfaces.textSecondary}` : uiSurfaces.text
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

              {/* Merged Anti-Clutter Tabbed Notes Card (prints both sections cleanly without tab controls) */}
              <ProtocolNotesTabs
                tips={protocol.tips}
                communityTips={protocol.communityTips}
              />
            </article>

            {/* Right Sticky Workbench Sidebar (screen navigation only — excluded from print output) */}
            <div data-print-hide="true" className="print:hidden">
              <ProtocolWorkbenchSidebar
                relatedBuffers={relatedBuffers}
                relatedTrends={relatedTrends}
                relatedProducts={protocol.relatedProducts}
                relatedScenes={relatedScenes}
                category={protocol.category}
              />
            </div>
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
