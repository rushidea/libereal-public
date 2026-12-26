import type { Metadata } from 'next';
import LegalContentRenderer from '@/components/legal/LegalContentRenderer';
import LegalDocumentLayout from '@/components/legal/LegalDocumentLayout';
import { LEGAL_DOCUMENT_CONTENTS } from '@/data/legal-content';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '产品销售条款与试剂售后说明',
  description:
    'LIBEREAL 产品销售条款与条件，明确订购、付款、协议价格保密、仅限科研用途及统一售后规则：外观/数量/错发/运输破损/冷链温控异常签收后 3 日内反馈，隐蔽性质量问题收货后 30 日内申诉。',
  path: '/legal/sales-terms',
});

export default function SalesTermsPage() {
  const content = LEGAL_DOCUMENT_CONTENTS['site-sales-terms'];

  return (
    <LegalDocumentLayout
      activeKey="sales-terms"
      title={content.title}
      updatedDate={content.updatedDate}
      breadcrumbs={[{ label: '首页', href: '/' }, { label: '法律声明', href: '/legal' }, { label: '销售条款' }]}
    >
      <section className="rounded-brand border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-4 sm:p-5">
        <h2 className="mb-2 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-[var(--brand-color-text)] libereal-heading-balance sm:text-[length:var(--type-section)]">重要提示</h2>
        <p className="text-[length:var(--type-body)] leading-relaxed text-[var(--brand-color-text)]">
          支付宝订单采用先付款后履行，付款期限为订单创建后 24 小时；对公转账、锐竞和喀斯玛订单采用授信额度内先交货后付款，默认账期自全部交货之日起 30 天。外观、数量、错发、运输破损及冷链温控异常请在签收后 3 日内提供证据反馈；隐蔽性质量问题请在收货后 30 日内（且在原厂有效期内）凭规范储存记录与实验数据申诉。本站所售产品默认仅限科研使用（RUO），协议价格与报价单须予以保密。
        </p>
      </section>

      <LegalContentRenderer content={content} />
    </LegalDocumentLayout>
  );
}
