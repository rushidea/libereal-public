import AdminMailCenter from '@/components/admin/AdminMailCenter';

type PageParams = {
  section?: string | string[];
  reviewId?: string | string[];
  reference?: string | string[];
  tab?: string | string[];
  inquiryId?: string | string[];
  q?: string | string[];
  view?: string | string[];
  taskId?: string | string[];
  targetType?: string | string[];
  targetId?: string | string[];
};

const pick = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '');

export default async function BusinessLettersPage({ searchParams }: {
  searchParams: Promise<PageParams>;
}) {
  const params = await searchParams;
  const section = pick(params.section);
  const reviewId = pick(params.reviewId);
  const reference = pick(params.reference);
  const initialTab = pick(params.tab);
  const initialInquiryId = pick(params.inquiryId);
  const rawQuery = pick(params.q);
  const initialView = pick(params.view);
  const taskId = pick(params.taskId);
  const targetType = pick(params.targetType);
  const targetId = pick(params.targetId);

  const defaultSection = section === 'logs' || Boolean(taskId || targetId) ? 'logs' : 'letters';

  return (
    <AdminMailCenter
      key={`${defaultSection}:${reviewId}:${reference}:${initialTab}:${initialInquiryId}:${initialView}:${rawQuery}:${taskId}:${targetType}:${targetId}`}
      defaultSection={defaultSection}
      initialReviewId={reviewId}
      initialReference={reference}
      initialTab={initialTab}
      initialInquiryId={initialInquiryId}
      initialQuery={defaultSection === 'letters' ? rawQuery : ''}
      initialView={initialView}
      initialLogQuery={defaultSection === 'logs' ? rawQuery : ''}
      initialTaskId={taskId}
      initialTargetType={targetType}
      initialTargetId={targetId}
    />
  );
}
