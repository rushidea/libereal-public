import type { Metadata } from 'next';
import LegalContentRenderer from '@/components/legal/LegalContentRenderer';
import LegalDocumentLayout from '@/components/legal/LegalDocumentLayout';
import { LEGAL_DOCUMENT_CONTENTS } from '@/data/legal-content';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: 'LIBEREAL 网站使用条款与用户规范',
  description:
    'LIBEREAL 网站使用条款，明确用户访问科研资料、使用免费计算工具、提交产品询价及管理账号时的权利义务、数据合规要求与平台服务规范。',
  path: '/terms',
});

export default function TermsPage() {
  const content = LEGAL_DOCUMENT_CONTENTS['site-terms'];

  return (
    <LegalDocumentLayout
      activeKey="terms"
      title={content.title}
      updatedDate={content.updatedDate}
      breadcrumbs={[{ label: '首页', href: '/' }, { label: '服务条款' }]}
    >
      <LegalContentRenderer content={content} />
    </LegalDocumentLayout>
  );
}
