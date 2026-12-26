import Link from 'next/link';
import { ArrowUp, Cookie, FileText, ReceiptText, Scale, Shield } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type LegalDocKey = 'legal' | 'privacy' | 'terms' | 'sales-terms' | 'cookies';

const LEGAL_NAV_ITEMS: Array<{
  key: LegalDocKey;
  label: string;
  href: string;
  icon: typeof Scale;
}> = [
  { key: 'legal', label: '法律声明', href: '/legal', icon: Scale },
  { key: 'privacy', label: '隐私政策', href: '/privacy', icon: Shield },
  { key: 'terms', label: '服务条款', href: '/terms', icon: FileText },
  { key: 'sales-terms', label: '销售条款', href: '/legal/sales-terms', icon: ReceiptText },
  { key: 'cookies', label: 'Cookie 政策', href: '/cookies', icon: Cookie },
];

export default function LegalDocumentLayout({
  activeKey,
  title,
  updatedDate,
  breadcrumbs,
  children,
}: {
  activeKey: LegalDocKey;
  title: string;
  updatedDate: string;
  breadcrumbs: Array<{ label: string; href?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={breadcrumbs} />
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <aside aria-label="法务与政策文档目录" className="w-full shrink-0 lg:sticky lg:top-28 lg:w-56">
            <nav className={`grid grid-cols-2 gap-1.5 rounded-brand-lg p-2 sm:grid-cols-3 lg:block lg:space-y-1 ${uiSurfaces.panelStrong}`}>
              {LEGAL_NAV_ITEMS.map(({ key, label, href, icon: Icon }) => {
                const isActive = key === activeKey;
                return (
                  <Link
                    key={key}
                    href={href}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex min-h-[44px] w-full items-center gap-2 rounded-brand px-3 py-2.5 text-[length:var(--type-body)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                      isActive
                        ? `${uiSurfaces.toolbar} ${uiSurfaces.textInteractive} ring-1 ring-inset ring-[var(--brand-color-primary-border-hover)]`
                        : `${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)]`
                    }`}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>

          <div className="min-w-0 flex-1">
            <header className="mb-5 border-b border-[var(--brand-color-border)] pb-4 pt-1">
              <h1 className={`libereal-heading-balance text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] ${uiSurfaces.titleText}`}>
                {title}
              </h1>
              <p className={`mt-1.5 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                {updatedDate}
              </p>
            </header>

            <article className={`${uiSurfaces.panelStrong} space-y-8 rounded-brand-lg p-5 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>
              {children}
            </article>

            <div className="mt-5 flex justify-end">
              <a
                href="#page-top"
                className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-1.5 text-[length:var(--type-meta)]`}
              >
                <ArrowUp aria-hidden="true" className="h-4 w-4" />
                返回页首
              </a>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
