import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import LegalContentRenderer from '@/components/legal/LegalContentRenderer';
import { LEGAL_DOCUMENT_CONTENTS } from '@/data/legal-content';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = {
  title: '网站使用条款',
  description: 'LIBEREAL 网站使用条款，规范用户访问与使用本平台的行为。',
  alternates: {
    canonical: canonicalSiteUrl('/terms'),
  },
};

export default function TermsPage() {
  const content = LEGAL_DOCUMENT_CONTENTS['site-terms'];

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 py-10">
        <div className="flex items-center gap-4 mb-2">
          <Link href="/" className={`text-sm flex items-center gap-1 ${uiSurfaces.mutedText} hover:underline`}>
            <ArrowLeft className="w-4 h-4" /> 返回首页
          </Link>
        </div>
        <h1 className={`text-2xl font-medium mb-2 ${uiSurfaces.titleText}`}>{content.title}</h1>
        <p className={`text-sm mb-8 ${uiSurfaces.mutedText}`}>{content.updatedDate}</p>

        <div className={`${uiSurfaces.panelStrong} rounded-[var(--brand-border-radius-lg)] p-6 sm:p-8`}>
          <LegalContentRenderer content={content} />
        </div>
      </main>

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
