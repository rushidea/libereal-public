import BusinessLettersManager from '@/components/admin/BusinessLettersManager';
import { AdminPageHeader } from '@/components/admin/workbench';

type PageParams = {
  reviewId?: string | string[];
  reference?: string | string[];
  tab?: string | string[];
  inquiryId?: string | string[];
  q?: string | string[];
  view?: string | string[];
};

const pick = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '');

export default async function BusinessLettersPage({ searchParams }: {
  searchParams: Promise<PageParams>;
}) {
  const params = await searchParams;
  const reviewId = pick(params.reviewId);
  const reference = pick(params.reference);
  const initialTab = pick(params.tab);
  const initialInquiryId = pick(params.inquiryId);
  const initialQuery = pick(params.q);
  const initialView = pick(params.view);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="商务信函"
        description="集中管理 AI 专员与人工生成的全部商务邮件；支持状态分流、按需预览发送、草稿作废及通讯录/模板维护。"
      />
      <BusinessLettersManager
        key={`${reviewId}:${reference}:${initialTab}:${initialInquiryId}:${initialView}:${initialQuery}`}
        initialReviewId={reviewId}
        initialReference={reference}
        initialTab={initialTab}
        initialInquiryId={initialInquiryId}
        initialQuery={initialQuery}
        initialView={initialView}
      />
    </div>
  );
}
