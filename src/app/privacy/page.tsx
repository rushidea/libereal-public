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
  title: '隐私政策',
  description: 'LIBEREAL 隐私政策，说明我们如何收集、使用及保护您的个人信息。',
  alternates: {
    canonical: canonicalSiteUrl('/privacy'),
  },
};

export default function PrivacyPage() {
  const content = LEGAL_DOCUMENT_CONTENTS['site-privacy'];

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
