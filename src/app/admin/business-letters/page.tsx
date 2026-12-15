import BusinessLettersManager from '@/components/admin/BusinessLettersManager';
import { AdminPageHeader } from '@/components/admin/workbench';

export default async function BusinessLettersPage({ searchParams }: {
  searchParams: Promise<{ reviewId?: string | string[]; reference?: string | string[] }>;
}) {
  const params = await searchParams;
  const reviewId = typeof params.reviewId === 'string' ? params.reviewId : '';
  const reference = typeof params.reference === 'string' ? params.reference : '';
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="商务信函"
        description="维护常用信函模板与通讯录，填写业务内容，预览后确认发送。人工与自动流程使用同一套模板。"
      />
      <BusinessLettersManager key={`${reviewId}:${reference}`} initialReviewId={reviewId} initialReference={reference} />
    </div>
  );
}
