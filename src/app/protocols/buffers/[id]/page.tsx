'use client';

import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Printer,
  Sparkles,
  Thermometer,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { BufferApplicableProtocolsSection } from '@/components/protocols/CrossModuleLinks';
import { getBufferById } from '@/data/buffers-detail';
import { getApplicableProtocolsForBuffer } from '@/data/knowledge-cross-links';
import { scaleBufferAmount } from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function BufferDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;

  const buffer = getBufferById(id);
  const applicableProtocols = buffer ? getApplicableProtocolsForBuffer(buffer.id) : [];
  const backParams = searchParams.toString();
  const backHref = backParams ? `/protocols?${backParams}` : '/protocols?tab=buffers';

  const [multiplier, setMultiplier] = useState(1);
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

  const handleCopyRecipe = async () => {
    const lines = [
      `${buffer.name} (${activeMult}×)`,
      '',
      '【配方成分】',
      ...buffer.components.map((c) => `- ${c.name}: ${scaleBufferAmount(c.amount, activeMult)}`),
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
                当前配制浓度：{activeMult}×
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
                {activeMult !== 1 ? (
                  <p className="mt-1 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-interactive)]">
                    已按 {activeMult}× 浓度自动换算成分用量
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

            <div role="region" aria-label="配方成分表" tabIndex={0} className={`max-w-full overflow-x-auto rounded-sm ring-inset ${uiSurfaces.focusRing}`}>
              <table className="w-full table-fixed border-collapse [overflow-wrap:anywhere]">
                <thead>
                  <tr className="border-b border-[var(--brand-color-hairline)]">
                    <th scope="col" className={`py-2.5 pr-3 text-left text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                      成分名称
                    </th>
                    <th scope="col" className={`py-2.5 text-right text-[length:var(--type-meta)] font-medium tabular-nums ${uiSurfaces.textSecondary}`}>
                      参考用量（{activeMult}×）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {buffer.components.map((comp, idx) => (
                    <tr key={idx} className="border-b border-[var(--brand-color-hairline)] last:border-b-0">
                      <td className={`py-3 pr-3 text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                        {comp.name}
                      </td>
                      <td
                        className={`py-3 text-right font-mono text-[length:var(--type-body)] font-medium tabular-nums ${
                          activeMult !== 1 ? uiSurfaces.textInteractive : uiSurfaces.textSecondary
                        }`}
                      >
                        {scaleBufferAmount(comp.amount, activeMult)}
                      </td>
                    </tr>
                  ))}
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

            <div data-print-hide="true" className="print:hidden">
              <BufferApplicableProtocolsSection protocols={applicableProtocols} />
            </div>
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
