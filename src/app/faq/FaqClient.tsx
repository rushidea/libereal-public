'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Droplets,
  FlaskConical,
  Layers,
  Mail,
  Microscope,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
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
  const [openIdx, setOpenIdx] = useState<Record<number, number | null>>({ 0: 0 });
  const [activeCategoryId, setActiveCategoryId] = useState<string>(categories[0]?.id ?? '');

  const toggle = (catIdx: number, faqIdx: number) => {
    setOpenIdx((prev) => ({
      ...prev,
      [catIdx]: prev[catIdx] === faqIdx ? null : faqIdx,
    }));
  };

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-6xl px-4 pb-12 pt-4 sm:px-6">
          <Breadcrumb
            items={[
              { label: '首页', href: '/' },
              { label: '学术支持', href: '/academic-support' },
              { label: '实验常见问题' },
            ]}
          />

          <header className="mb-6 border-b border-[var(--brand-color-border)] pb-4 pt-1">
            <h1 className="libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
              常见实验问题与解决方案
            </h1>
            <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
              覆盖细胞培养、Western Blot、ELISA、流式、IHC、免疫沉淀等常用实验场景
            </p>
          </header>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
            <nav
              aria-label="实验问题分类"
              className={`${uiSurfaces.panel} rounded-brand-lg p-2 lg:sticky lg:top-24`}
            >
              <ul className="flex flex-wrap gap-1 lg:flex-col">
                {categories.map(({ id, name }) => {
                  const Icon = categoryIcons[id] ?? FlaskConical;
                  const active = activeCategoryId === id;
                  return (
                    <li key={id}>
                      <a
                        href={`#faq-${id}`}
                        onClick={() => setActiveCategoryId(id)}
                        className={`flex min-h-[44px] items-center gap-2.5 rounded-brand px-3 text-[length:var(--type-card-body)] transition-colors ${
                          active
                            ? 'bg-[var(--brand-color-primary-light)] font-medium text-[var(--brand-color-text-interactive)]'
                            : 'text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)]'
                        } ${uiSurfaces.focusRing}`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{name}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <div className="min-w-0 space-y-4">
              {categories.map(({ id, name, faqs }, catIdx) => {
                const isActive = activeCategoryId === id;
                return (
                  <section
                    key={id}
                    id={`faq-${id}`}
                    aria-labelledby={`faq-heading-${id}`}
                    className={`${uiSurfaces.panel} scroll-mt-24 overflow-hidden rounded-brand-lg`}
                  >
                    <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4 ${uiSurfaces.border}`}>
                      <div className="flex items-center gap-2.5">
                        {isActive && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />}
                        <h2
                          id={`faq-heading-${id}`}
                          className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance"
                        >
                          {name}
                        </h2>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--brand-color-border)]">
                      {faqs.map(({ q, a }, faqIdx) => {
                        const open = openIdx[catIdx] === faqIdx;
                        const answerId = `faq-${id}-answer-${faqIdx}`;
                        return (
                          <div key={q} className={open ? 'bg-[var(--surface-muted)]/40' : ''}>
                            <button
                              type="button"
                              aria-expanded={open}
                              aria-controls={answerId}
                              onClick={() => {
                                setActiveCategoryId(id);
                                toggle(catIdx, faqIdx);
                              }}
                              className={`${uiSurfaces.focusRing} flex min-h-[48px] w-full items-center justify-between gap-3 px-5 py-3.5 text-left ring-inset transition-colors hover:bg-[var(--brand-color-bg-hover)]`}
                            >
                              <span className={`min-w-0 break-words text-[length:var(--type-body)] font-medium ${uiSurfaces.text}`}>
                                {q}
                              </span>
                              {open ? (
                                <ChevronUp aria-hidden="true" className="size-4 shrink-0 text-[var(--brand-color-text-interactive)]" />
                              ) : (
                                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-[var(--brand-color-text-secondary)]" />
                              )}
                            </button>
                            <div id={answerId} className="px-5 pb-4" hidden={!open}>
                              <p className={`max-w-[68ch] text-[length:var(--type-card-body)] leading-[1.75] ${uiSurfaces.textSecondary}`}>
                                {a}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              <section className={`${uiSurfaces.panel} mt-6 flex flex-col gap-3 rounded-brand-lg px-5 py-4 sm:flex-row sm:items-center sm:justify-between`}>
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>技术支持邮箱</p>
                    <a
                      href={`mailto:${SERVICE_EMAILS.support}`}
                      className={`inline-flex min-h-[44px] items-center text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      {SERVICE_EMAILS.support}
                    </a>
                  </div>
                </div>
                <Link
                  href="/support"
                  className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-brand px-4 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  前往实验与支持
                </Link>
              </section>
            </div>
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
