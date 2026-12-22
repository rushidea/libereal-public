import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import LegalContentRenderer from '@/components/legal/LegalContentRenderer';
import { LEGAL_DOCUMENT_CONTENTS } from '@/data/legal-content';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '产品销售条款与试剂售后说明',
  description:
    'LIBEREAL 产品销售条款与条件，明确订购、付款、协议价格保密、仅限科研用途及统一售后规则：外观/数量/错发/运输破损/冷链温控异常签收后 3 日内反馈，隐蔽性质量问题收货后 30 日内申诉。',
  path: '/legal/sales-terms',
});

export default function SalesTermsPage() {
  const content = LEGAL_DOCUMENT_CONTENTS['site-sales-terms'];

  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-[736px] flex-1 px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
        <div className="mb-4">
          <Link href="/" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-2`}>
            <ArrowLeft aria-hidden="true" className="size-4" /> 返回首页
          </Link>
        </div>
        <h1 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">{content.title}</h1>
        <p className="mb-8 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">{content.updatedDate}</p>

        <article className={`${uiSurfaces.panel} space-y-8 p-4 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>
          <section className="border-l-4 border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3">
            <h2 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">重要提示</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text)] leading-relaxed">
              支付宝订单采用先付款后履行，付款期限为订单创建后 24 小时；对公转账、锐竞和喀斯玛订单采用授信额度内先交货后付款，默认账期自全部交货之日起 30 天。外观、数量、错发、运输破损及冷链温控异常请在签收后 3 日内提供证据反馈；隐蔽性质量问题请在收货后 30 日内（且在原厂有效期内）凭规范储存记录与实验数据申诉。本站所售产品默认仅限科研使用（RUO），协议价格与报价单须予以保密。
            </p>
          </section>

          <LegalContentRenderer content={content} />
        </article>
        <a href="#page-top" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} mt-6 inline-flex min-h-[44px] items-center`}>
          返回页首
        </a>
      </main>

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
