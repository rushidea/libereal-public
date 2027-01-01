import AdminMailCenter from '@/components/admin/AdminMailCenter';

type PageParams = {
  q?: string | string[];
  taskId?: string | string[];
  targetType?: string | string[];
  targetId?: string | string[];
};

const pick = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '');

export default async function AdminMailLogsPage({ searchParams }: {
  searchParams: Promise<PageParams>;
}) {
  const params = await searchParams;
  const q = pick(params.q);
  const taskId = pick(params.taskId);
  const targetType = pick(params.targetType);
  const targetId = pick(params.targetId);

  return (
    <AdminMailCenter
      key={`logs:${q}:${taskId}:${targetType}:${targetId}`}
      defaultSection="logs"
      initialLogQuery={q}
      initialTaskId={taskId}
      initialTargetType={targetType}
      initialTargetId={targetId}
    />
  );
}
