'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, FlaskConical, Zap, Droplets, Activity, Microscope, Layers, type LucideIcon } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { ExperimentFaqCategory } from '@/data/experiment-faqs';

const categoryIcons: Record<string, LucideIcon> = {
  'cell-culture': FlaskConical,
  'western-blot': Zap,
  elisa: Droplets,
  'flow-cytometry': Activity,
  ihc: Microscope,
  ip: Layers,
};

export default function FaqClient({ categories }: { categories: ExperimentFaqCategory[] }) {
  const [openIdx, setOpenIdx] = useState<Record<number, number | null>>({});

  const toggle = (catIdx: number, faqIdx: number) => {
    setOpenIdx((prev) => ({
      ...prev,
      [catIdx]: prev[catIdx] === faqIdx ? null : faqIdx,
    }));
  };

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className="min-h-screen libereal-service-page pb-16 lg:pb-0">
        <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
          <div className="text-center mb-10">
            <h1 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">常见实验问题与解决方案</h1>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-tertiary)] mt-0.5">覆盖细胞培养、Western Blot、ELISA、流式、IHC、免疫沉淀等常用实验场景</p>
          </div>

          <div className="space-y-4">
            {categories.map(({ id, name, faqs }, catIdx) => {
              const Icon = categoryIcons[id] ?? FlaskConical;
              return (
                <section key={id} aria-labelledby={`faq-${id}`} className={`${uiSurfaces.panel} overflow-hidden`}>
                  <div className={`flex items-center gap-3 border-b p-4 ${uiSurfaces.border} sm:p-5`}>
                    <div className={uiSurfaces.iconTile}>
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <h2 id={`faq-${id}`} className="min-w-0 flex-1 text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{name}</h2>
                  </div>

                  <div>
                    {faqs.map(({ q, a }, faqIdx) => {
                      const open = openIdx[catIdx] === faqIdx;
                      const answerId = `faq-${id}-answer-${faqIdx}`;
                      return (
                        <div key={q} className={`border-b last:border-b-0 ${uiSurfaces.border}`}>
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={answerId}
                            onClick={() => toggle(catIdx, faqIdx)}
                            className={`${uiSurfaces.focusRing} flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-3 text-left ring-inset transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:px-5`}
                          >
                            <span className={`min-w-0 break-words text-[length:var(--type-body)] font-medium ${uiSurfaces.text}`}>{q}</span>
                            {open
                              ? <ChevronUp aria-hidden="true" className="size-4 shrink-0" />
                              : <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                            }
                          </button>
                          <div id={answerId} className="px-4 pb-4 sm:px-5 sm:pb-5" hidden={!open}>
                            <p className={`max-w-[68ch] text-[length:var(--type-body)] leading-[1.75] ${uiSurfaces.textSecondary}`}>{a}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          <div className={`mt-8 p-4 text-center ${uiSurfaces.panel} sm:p-6`}>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              以上内容为通用实验技巧，具体问题可联系我们的技术支持团队：<br />
              <a href="mailto:support@libereal.cn" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center`}>support@libereal.cn</a>
            </p>
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
