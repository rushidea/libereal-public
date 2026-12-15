'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Package,
  Printer,
  Sparkles,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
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

  const parsed = useMemo(
    () => (protocol ? parseProtocolSteps(protocol.steps) : null),
    [protocol],
  );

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
            <Link href="/protocols" className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>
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

      <div className={`min-h-screen overflow-x-clip pb-20 lg:pb-8 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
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
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--brand-border-radius)] px-3.5 text-[length:var(--type-button)] font-medium ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>返回方案库</span>
            </Link>
          </div>

          <section className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
            <div className="flex items-start gap-4">
              <div className="libereal-icon-tile mt-0.5 h-12 w-12 shrink-0">
                <Icon className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
                  {protocol.title}
                </h1>
                <div className={`mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                  <span className={`inline-flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                    <span>{protocol.difficulty}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{protocol.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>预计耗时 {protocol.duration}</span>
                  <span aria-hidden="true">·</span>
                  <span>共 {parsed.totalSteps} 个操作步骤</span>
                </div>
              </div>
            </div>

            <p className={`mt-4 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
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

              <div className={`flex items-center gap-3 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                <span>
                  实验台进度：{checkedSteps.length} / {parsed.totalSteps}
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
          </section>

          {/* Steps Section */}
          <section
            aria-labelledby="protocol-steps-heading"
            className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}
          >
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--brand-color-hairline)] pb-3">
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

            <div className="space-y-6">
              {parsed.sections.map((section, sIdx) => (
                <div key={sIdx}>
                  {section.title ? (
                    <div className="mb-3 flex flex-wrap items-center gap-2.5">
                      <span className="rounded bg-[var(--brand-color-primary-bg)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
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
                            className={`-mt-1 inline-flex size-[44px] items-center justify-center rounded-full transition-transform active:scale-95 ${uiSurfaces.focusRing}`}
                          >
                            <span
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-full border text-[length:var(--type-meta)] font-medium tabular-nums transition-colors ${
                                isDone
                                  ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                                  : 'border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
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
              ))}
            </div>
          </section>

          {/* Tips Section */}
          {protocol.tips && protocol.tips.length > 0 ? (
            <section
              aria-labelledby="protocol-tips-heading"
              className="mb-5 rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-warning-border)] border-l-[3px] border-l-[var(--brand-color-warning)] bg-[var(--brand-color-warning-bg)] p-5 sm:p-6"
            >
              <h2
                id="protocol-tips-heading"
                className={`mb-4 flex items-center gap-2 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
              >
                <AlertTriangle className="h-5 w-5 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
                <span>注意事项与关键质控</span>
              </h2>
              <ul className="space-y-2.5">
                {protocol.tips.map((tip, idx) => (
                  <li
                    key={idx}
                    className={`grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}
                  >
                    <CheckCircle2 className="mt-1 h-4 w-4 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Community Tips Section */}
          {protocol.communityTips && protocol.communityTips.length > 0 ? (
            <section
              aria-labelledby="protocol-community-tips-heading"
              className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}
            >
              <h2
                id="protocol-community-tips-heading"
                className={`mb-4 flex items-center gap-2 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
              >
                <Sparkles className="h-5 w-5 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                <span>社区实战小窍门</span>
              </h2>
              <ul className="space-y-2.5">
                {protocol.communityTips.map((tip, idx) => (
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

          {/* Related Products */}
          {protocol.relatedProducts && protocol.relatedProducts.length > 0 ? (
            <section className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
              <h2 className={`mb-4 text-[length:var(--type-section-mobile)] font-medium sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
                相关实验试剂与耗材
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {protocol.relatedProducts.map((product, idx) => (
                  <Link
                    key={idx}
                    href={`/products?search=${encodeURIComponent(product.code)}`}
                    className={`flex min-h-[44px] items-center gap-3 rounded-[var(--brand-border-radius)] p-3 transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
                  >
                    <div className="libereal-icon-tile h-10 w-10 shrink-0">
                      <Package className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                        {product.name}
                      </p>
                      <p className={`truncate text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                        {product.cat} · {product.code}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
