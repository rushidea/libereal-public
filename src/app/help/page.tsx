"use client";

import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { ArrowLeft, ChevronDown, ChevronUp, Mail, MessageCircle } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import JsonLd from '@/components/JsonLd';
import { helpFaqs } from '@/data/help-faqs';
import { buildFaqPageJsonLd } from '@/lib/seo/json-ld';
import { useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function HelpPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <JsonLd data={buildFaqPageJsonLd(helpFaqs)} />
      <AdaptiveHeader />
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 py-10">
        <div className="flex items-center gap-4 mb-2">
          <Link href="/" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-2`}>
            <ArrowLeft className="w-4 h-4" /> 返回首页
          </Link>
        </div>
        <div className="text-center mb-10">
          <h1 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">帮助与支持</h1>
          <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-tertiary)]">常见问题与解答，如仍有疑问欢迎联系我们</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 max-w-xl mx-auto">
          <Link href="/contact" className={`${uiSurfaces.panel} ${uiSurfaces.focusRing} min-w-0 p-5 text-center transition-colors hover:bg-[var(--brand-color-bg-hover)]`}>
            <div className={`${uiSurfaces.iconTile} mx-auto mb-3`}>
              <Mail aria-hidden="true" className="size-5" />
            </div>
            <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">电子邮件</p>
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-1">support@libereal.cn</p>
          </Link>
          <Link href="/contact" className={`${uiSurfaces.panel} ${uiSurfaces.focusRing} min-w-0 p-5 text-center transition-colors hover:bg-[var(--brand-color-bg-hover)]`}>
            <div className={`${uiSurfaces.iconTile} mx-auto mb-3`}>
              <MessageCircle aria-hidden="true" className="size-5" />
            </div>
            <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">微信咨询</p>
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-1">天放生物</p>
          </Link>
        </div>

        <div className={`${uiSurfaces.panel} mb-8 p-4 sm:p-6`}>
          <h2 className="text-[var(--brand-color-text)] mb-4 text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">快捷链接</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ['/faq', '常见问题'],
              ['/promise', '产品承诺'],
              ['/privacy', '隐私政策'],
              ['/terms', '使用条款'],
              ['/about', '关于我们'],
            ].map(([href, label]) => (
              <Link key={href} href={href} className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} flex min-h-[44px] items-center justify-center`}>
                {label} →
              </Link>
            ))}
          </div>
        </div>

        <div className={`${uiSurfaces.panel} divide-y divide-[var(--brand-color-border)]`}>
          <h2 className="text-[var(--brand-color-text)] px-6 py-4 text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">常见问题</h2>
          {helpFaqs.map(({ q, a }, i) => {
            const open = openIdx === i;
            return (
            <div key={q}>
              <button
                type="button"
                aria-controls={`help-answer-${i}`}
                aria-expanded={open}
                onClick={() => setOpenIdx(open ? null : i)}
                className={`${uiSurfaces.focusRing} flex min-h-[44px] w-full items-center justify-between px-4 py-3 text-left ring-inset transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:px-6`}
              >
                <span className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] pr-4">{q}</span>
                {open
                  ? <ChevronUp className="w-4 h-4 text-[var(--brand-color-text-secondary)] flex-shrink-0" />
                  : <ChevronDown className="w-4 h-4 text-[var(--brand-color-text-secondary)] flex-shrink-0" />
                }
              </button>
              <div id={`help-answer-${i}`} className="px-4 pb-4 sm:px-6" hidden={!open}>
                <p className="text-[length:var(--type-body)] max-w-[68ch] text-[var(--brand-color-text-secondary)] leading-[1.75]">{a}</p>
              </div>
            </div>
            );
          })}
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
