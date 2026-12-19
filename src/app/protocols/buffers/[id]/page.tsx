'use client';

import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Printer,
  Search,
  Sparkles,
  Thermometer,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { BufferApplicableProtocolsSection } from '@/components/protocols/CrossModuleLinks';
import { getBufferById } from '@/data/buffers-detail';
import {
  getApplicableProtocolsForBuffer,
  getRelatedScenesForBuffer,
} from '@/data/knowledge-cross-links';
import {
  detectBufferBaseVolumeMl,
  scaleBufferAmountForVolume,
} from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

const VOLUME_PRESETS_ML = [
  { value: 100, label: '100 mL' },
  { value: 250, label: '250 mL' },
  { value: 500, label: '500 mL' },
  { value: 1000, label: '1 L' },
] as const;

const NON_REAGENT_ROW_RE =
  /^(?:去离子水|超纯水|蒸馏水|双蒸水|灭菌水|无核酸酶水|ddH[₂2]O|H[₂2]O|水|盐酸|氢氧化钠|pH|调节|微调|浓盐酸|冰醋酸调)/i;

function extractReagentSearchTerm(name: string, amount: string): string | null {
  const trimmedName = name.trim();
  const trimmedAmount = amount.trim();
  if (
    !trimmedName ||
    NON_REAGENT_ROW_RE.test(trimmedName) ||
    /(?:调|调节|微调)\s*pH/i.test(trimmedAmount) ||
    /^(?:定容至|补足至)/.test(trimmedAmount)
  ) {
    return null;
  }

  const withoutParens = trimmedName
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/[/／].*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutParens || NON_REAGENT_ROW_RE.test(withoutParens)) {
    return null;
  }

  // Prefer concise chemical name before comma or descriptive clause
  const core = withoutParens.split(/[，,；;]/)[0]?.trim() ?? withoutParens;
  return core.length >= 2 ? core : null;
}

function formatVolumeBadge(ml: number): string {
  const rounded = Math.round(ml * 100) / 100;
  if (rounded >= 1000 && rounded % 1000 === 0) {
    return `${rounded / 1000} L`;
  }
  return `${rounded} mL`;
}

export default function BufferDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;

  const buffer = getBufferById(id);
  const applicableProtocols = buffer ? getApplicableProtocolsForBuffer(buffer.id) : [];
  const relatedScenes = buffer ? getRelatedScenesForBuffer(buffer.id) : [];
  const baseVolumeMl = buffer
    ? detectBufferBaseVolumeMl(buffer.components, buffer.preparation)
    : null;
  const backParams = searchParams.toString();
  const backHref = backParams ? `/protocols?${backParams}` : '/protocols?tab=buffers';

  const [multiplier, setMultiplier] = useState(1);
  const [customVolumeInput, setCustomVolumeInput] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!buffer) {
    return (
      <>
        <AdaptiveHeader showNav={true} />
        <div className={`flex min-h-[70vh] items-center justify-center px-4 ${uiSurfaces.servicePage}`}>
          <div className={`w-full max-w-md rounded-[var(--brand-border-radius-lg)] p-8 text-center ${uiSurfaces.panel}`}>
            <h1 className={`mb-2 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
              缓冲液配方未找到
            </h1>
            <p className={`mb-5 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              请检查链接地址，或返回缓冲液列表重新查找。
            </p>
            <Link href="/protocols?tab=buffers" className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>
              返回缓冲液列表
            </Link>
          </div>
        </div>
        <MobileBottomNav />
        <SiteFooter />
      </>
    );
  }

  const Icon = buffer.icon;
  const multipliers =
    buffer.concentrationMultipliers && buffer.concentrationMultipliers.length > 0
      ? buffer.concentrationMultipliers
      : null;
  const activeMult = multipliers && multipliers.includes(multiplier) ? multiplier : 1;
  const parsedCustomVolume =
    customVolumeInput !== null && customVolumeInput.trim() !== ''
      ? Number(customVolumeInput)
      : null;
  const effectiveVolumeMl =
    baseVolumeMl !== null
      ? parsedCustomVolume !== null && Number.isFinite(parsedCustomVolume) && parsedCustomVolume > 0
        ? Math.min(parsedCustomVolume, 100000)
        : baseVolumeMl
      : null;
  const isVolumeScaled =
    baseVolumeMl !== null &&
    effectiveVolumeMl !== null &&
    Math.abs(effectiveVolumeMl - baseVolumeMl) > 1e-6;
  const isAnyScaled = activeMult !== 1 || isVolumeScaled;

  const formatScaledAmount = (amount: string) =>
    scaleBufferAmountForVolume(
      amount,
      activeMult,
      effectiveVolumeMl ?? baseVolumeMl ?? 1,
      baseVolumeMl,
    );

  const displayedVolumeInput =
    customVolumeInput !== null
      ? customVolumeInput
      : baseVolumeMl !== null
        ? String(baseVolumeMl)
        : '';

  const handleCopyRecipe = async () => {
    const headerSuffix =
      baseVolumeMl !== null && effectiveVolumeMl !== null
        ? `${activeMult}× · ${formatVolumeBadge(effectiveVolumeMl)}`
        : `${activeMult}×`;
    const lines = [
      `${buffer.name} (${headerSuffix})`,
      '',
      '【配方成分】',
      ...buffer.components.map((c) => `- ${c.name}: ${formatScaledAmount(c.amount)}`),
      '',
      '【配制步骤】',
      ...buffer.preparation.map((s, idx) => `${idx + 1}. ${s}`),
    ];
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
        className={`min-h-screen overflow-x-clip pb-20 lg:pb-8 ${uiSurfaces.servicePage}`}
      >
        <main
          data-print-article="true"
          className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:px-0 print:py-0"
        >
          <div data-print-hide="true" className="print:hidden">
            <Breadcrumb
              items={[
                { label: '首页', href: '/' },
                { label: '实验方案库', href: '/protocols' },
                { label: '缓冲液配制', href: backHref },
                { label: buffer.name },
              ]}
            />

            <div className="mb-4">
              <Link
                href={backHref}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--brand-border-radius)] px-3.5 text-[length:var(--type-button)] font-medium ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>返回缓冲液列表</span>
              </Link>
            </div>
          </div>

          <section className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
            <div className="flex items-start gap-4">
              <div
                data-print-hide="true"
                className="libereal-icon-tile mt-0.5 h-12 w-12 shrink-0 print:hidden"
              >
                <Icon className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
                  {buffer.name}
                </h1>
                <div className={`mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                  <span className={`inline-flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
                    <span>{buffer.category}</span>
                  </span>
                  {multipliers ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>支持 {multipliers.map((m) => `${m}×`).join(' / ')} 浓度换算</span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <p className={`mt-4 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
              {buffer.description}
            </p>

            <div
              data-print-hide="true"
              className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--brand-color-hairline)] pt-4 print:hidden"
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyRecipe}
                  className={`${copied ? uiSurfaces.buttonSecondary : uiSurfaces.button} ${uiSurfaces.focusRing}`}
                >
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{copied ? '已复制当前配方' : '复制配方'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className={`${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  <span>打印配方</span>
                </button>
              </div>

              <span className={`text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                当前配制规格：{activeMult}×
                {effectiveVolumeMl !== null ? ` · ${formatVolumeBadge(effectiveVolumeMl)}` : ''}
              </span>
            </div>
          </section>

          {/* Components Table + Multiplier Segmented Control */}
          <section
            aria-labelledby="buffer-components-heading"
            className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--brand-color-hairline)] pb-3">
              <div>
                <h2
                  id="buffer-components-heading"
                  className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
                >
                  配方成分
                </h2>
                {isAnyScaled ? (
                  <p className="mt-1 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-interactive)]">
                    已按 {activeMult}×
                    {effectiveVolumeMl !== null ? ` · ${formatVolumeBadge(effectiveVolumeMl)}` : ''}
                    {' '}自动换算成分用量
                  </p>
                ) : null}
              </div>

              {multipliers ? (
                <div data-print-hide="true" className="print:hidden">
                  <SegmentedControl
                    label="浓度档位"
                    options={multipliers.map((value) => ({ value: String(value), label: `${value}×` }))}
                    value={String(activeMult)}
                    onChange={(value) => setMultiplier(Number(value))}
                    className="tabular-nums"
                  />
                </div>
              ) : null}
            </div>

            {baseVolumeMl !== null && effectiveVolumeMl !== null ? (
              <div
                data-print-hide="true"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] p-3 print:hidden"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                    目标体积
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="快捷目标体积">
                    {VOLUME_PRESETS_ML.map((preset) => {
                      const active = Math.abs(effectiveVolumeMl - preset.value) < 1e-6;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCustomVolumeInput(String(preset.value))}
                          className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[var(--brand-border-radius)] border px-3 text-[length:var(--type-card-button)] font-medium tabular-nums transition-colors sm:min-h-[38px] ${
                            active
                              ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                              : 'border-[var(--brand-color-border)] bg-[var(--surface-panel)] text-[var(--brand-color-text)] hover:border-[var(--brand-color-border-strong)] hover:text-[var(--brand-color-text-interactive)]'
                          } ${uiSurfaces.focusRing}`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center gap-2">
                  <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                    自定义
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    step="any"
                    inputMode="decimal"
                    value={displayedVolumeInput}
                    onChange={(event) => setCustomVolumeInput(event.target.value)}
                    aria-label="目标配制体积（mL）"
                    className={`min-h-[44px] w-28 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--surface-panel)] px-3 text-right font-mono text-[length:var(--type-body)] tabular-nums sm:min-h-[38px] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                  />
                  <span className={`text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                    mL
                  </span>
                </label>
              </div>
            ) : null}

            <div role="region" aria-label="配方成分表" tabIndex={0} className={`max-w-full overflow-x-auto rounded-sm ring-inset ${uiSurfaces.focusRing}`}>
              <table className="w-full table-fixed border-collapse [overflow-wrap:anywhere]">
                <thead>
                  <tr className="border-b border-[var(--brand-color-hairline)]">
                    <th scope="col" className={`py-2.5 pr-3 text-left text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                      成分名称
                    </th>
                    <th scope="col" className={`w-[38%] py-2.5 text-right text-[length:var(--type-meta)] font-medium tabular-nums sm:w-[34%] ${uiSurfaces.textSecondary}`}>
                      参考用量（{activeMult}×
                      {effectiveVolumeMl !== null ? ` · ${formatVolumeBadge(effectiveVolumeMl)}` : ''}）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {buffer.components.map((comp, idx) => {
                    const searchTerm = extractReagentSearchTerm(comp.name, comp.amount);
                    return (
                      <tr key={idx} className="border-b border-[var(--brand-color-hairline)] last:border-b-0">
                        <td className={`py-3 pr-3 text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span>{comp.name}</span>
                            {searchTerm ? (
                              <Link
                                data-print-hide="true"
                                href={`/products/catalog?q=${encodeURIComponent(searchTerm)}`}
                                className={`inline-flex min-h-[44px] items-center gap-1 rounded-[var(--brand-border-radius)] px-1.5 text-[length:var(--type-card-meta)] font-medium transition-colors hover:underline hover:underline-offset-4 sm:min-h-[28px] print:hidden ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                                aria-label={`在产品中心查找${searchTerm}`}
                              >
                                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>查试剂</span>
                              </Link>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className={`py-3 text-right font-mono text-[length:var(--type-body)] font-medium tabular-nums ${
                            isAnyScaled ? uiSurfaces.textInteractive : uiSurfaces.textSecondary
                          }`}
                        >
                          {formatScaledAmount(comp.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Preparation Steps */}
          <section
            aria-labelledby="buffer-prep-heading"
            className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}
          >
            <h2
              id="buffer-prep-heading"
              className={`mb-4 border-b border-[var(--brand-color-hairline)] pb-3 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
            >
              配制步骤
            </h2>
            <ol className="space-y-3">
              {buffer.preparation.map((step, idx) => (
                <li key={idx} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-3">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                    {idx + 1}
                  </span>
                  <span className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.text}`}>
                    {step}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {/* Storage, Notes, Community Tips */}
          <div className="space-y-5">
            {buffer.storage ? (
              <section className={`rounded-[var(--brand-border-radius-lg)] bg-[var(--brand-color-bg-subtle)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
                <h2 className={`mb-2 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  <Thermometer className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                  <span>保存条件</span>
                </h2>
                <p className={`text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                  {buffer.storage}
                </p>
              </section>
            ) : null}

            {buffer.notes && buffer.notes.length > 0 ? (
              <section className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-warning-border)] border-l-[3px] border-l-[var(--brand-color-warning)] bg-[var(--brand-color-warning-bg)] p-5 sm:p-6">
                <h2 className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  <AlertTriangle className="h-4 w-4 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
                  <span>注意事项</span>
                </h2>
                <ul className="space-y-2">
                  {buffer.notes.map((note, idx) => (
                    <li
                      key={idx}
                      className={`grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}
                    >
                      <CheckCircle2 className="mt-1 h-4 w-4 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {buffer.communityTips && buffer.communityTips.length > 0 ? (
              <section className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
                <h2 className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  <Sparkles className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                  <span>社区配制小窍门</span>
                </h2>
                <ul className="space-y-2.5">
                  {buffer.communityTips.map((tip, idx) => (
                    <li
                      key={idx}
                      className={`grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}
                    >
                      <span className="mt-2.5 h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <div data-print-hide="true" className="space-y-5 print:hidden">
              <BufferApplicableProtocolsSection protocols={applicableProtocols} />
              {relatedScenes.length > 0 ? (
                <section className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
                  <h2 className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}>
                    <Compass className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                    <span>所属实验场景工作台</span>
                  </h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {relatedScenes.map((scene) => (
                      <Link
                        key={scene.slug}
                        href={`/scenes/${scene.slug}`}
                        className={`group flex min-h-[44px] items-center justify-between gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-3 transition-colors hover:border-[var(--brand-color-border-strong)] ${uiSurfaces.focusRing}`}
                      >
                        <span className="min-w-0">
                          <span className={`block truncate text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}>
                            {scene.title}
                          </span>
                          <span className={`mt-0.5 block truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                            {scene.eyebrow}
                          </span>
                        </span>
                        <ArrowRight
                          className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                          aria-hidden="true"
                        />
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
