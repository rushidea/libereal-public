"use client";

import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import JsonLd from '@/components/JsonLd';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { helpFaqs } from '@/data/help-faqs';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { buildFaqPageJsonLd } from '@/lib/seo/json-ld';
import { uiSurfaces } from '@/lib/ui-surfaces';

const QUICK_LINKS = [
  ['/faq', '实验常见问题'],
  ['/promise', '产品承诺'],
  ['/privacy', '隐私政策'],
  ['/terms', '使用条款'],
  ['/about', '关于我们'],
] as const;

export default function HelpPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <JsonLd data={buildFaqPageJsonLd(helpFaqs)} />
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-4 sm:px-6 lg:pb-12">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '学术支持', href: '/academic-support' },
            { label: '帮助与支持' },
          ]}
        />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-4 pt-1">
          <h1 className="libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
            帮助与支持
          </h1>
          <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
            常见问题与解答，如仍有疑问欢迎联系我们
          </p>
        </header>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
          <section className={`${uiSurfaces.panel} divide-y divide-[var(--brand-color-border)] overflow-hidden rounded-brand-lg`}>
            <h2 className="px-5 py-4 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance sm:px-6">
              常见问题
            </h2>
            {helpFaqs.map(({ q, a }, i) => {
              const open = openIdx === i;
              return (
                <div key={q} className={open ? 'bg-[var(--surface-muted)]/40' : ''}>
                  <button
                    type="button"
                    aria-controls={`help-answer-${i}`}
                    aria-expanded={open}
                    onClick={() => setOpenIdx(open ? null : i)}
                    className={`${uiSurfaces.focusRing} flex min-h-[48px] w-full items-center justify-between gap-4 px-5 py-3.5 text-left ring-inset transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:px-6`}
                  >
                    <span className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">
                      {q}
                    </span>
                    {open ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[var(--brand-color-text-secondary)]" aria-hidden="true" />
                    )}
                  </button>
                  <div id={`help-answer-${i}`} className="px-5 pb-4 sm:px-6" hidden={!open}>
                    <p className="max-w-[68ch] text-[length:var(--type-card-body)] leading-[1.75] text-[var(--brand-color-text-secondary)]">
                      {a}
                    </p>
                  </div>
                </div>
              );
            })}
          </section>

          <aside className="space-y-4 lg:sticky lg:top-24">
            <section className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}>
              <div className="border-b border-[var(--brand-color-border)] px-5 py-3.5">
                <h2 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">直接联系</h2>
              </div>
              <div className="divide-y divide-[var(--brand-color-border)]">
                <div className="px-5 py-3.5">
                  <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>支持邮箱</p>
                  <a
                    href={`mailto:${SERVICE_EMAILS.support}`}
                    className={`inline-flex min-h-[44px] items-center break-all text-[length:var(--type-card-body)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    {SERVICE_EMAILS.support}
                  </a>
                </div>
                <div className="px-5 py-3.5">
                  <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>微信咨询</p>
                  <Link
                    href="/contact"
                    className={`inline-flex min-h-[44px] items-center text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    天放生物
                  </Link>
                </div>
              </div>
            </section>

            <section className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}>
              <div className="border-b border-[var(--brand-color-border)] px-5 py-3.5">
                <h2 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">快捷链接</h2>
              </div>
              <nav aria-label="帮助快捷链接" className="divide-y divide-[var(--brand-color-border)]">
                {QUICK_LINKS.map(([href, label]) => (
                  <Link
                    key={href}
                    href={href}
                    className={`flex min-h-[44px] items-center justify-between px-5 py-2.5 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                  >
                    <span>{label}</span>
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                ))}
              </nav>
            </section>
          </aside>
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
