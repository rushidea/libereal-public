import type { Metadata } from 'next';
import LegalContentRenderer from '@/components/legal/LegalContentRenderer';
import LegalDocumentLayout from '@/components/legal/LegalDocumentLayout';
import { LEGAL_DOCUMENT_CONTENTS } from '@/data/legal-content';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '隐私政策与个人信息保护说明',
  description:
    'LIBEREAL 隐私政策，详细说明我们在账号注册、采购询价、订单履约与客服支持过程中如何收集、使用、存储和保护您的个人信息与机构联系资料。',
  path: '/privacy',
});

export default function PrivacyPage() {
  const content = LEGAL_DOCUMENT_CONTENTS['site-privacy'];

  return (
    <LegalDocumentLayout
      activeKey="privacy"
      title={content.title}
      updatedDate={content.updatedDate}
      breadcrumbs={[{ label: '首页', href: '/' }, { label: '隐私政策' }]}
    >
      <LegalContentRenderer content={content} />
    </LegalDocumentLayout>
  );
}
