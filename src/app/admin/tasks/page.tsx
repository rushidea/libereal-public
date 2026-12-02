'use client';

import { useCallback, useEffect, useState } from 'react';
import { ListTodo, RefreshCw, RotateCcw } from 'lucide-react';
import AiOpsPanel from './AiOpsPanel';
import DeliveryReview, { DeliveryTargets, deliveryOutcomes } from './DeliveryReview';
import type { DeliveryScope } from '@/lib/task-delivery-review';
import type { BrainReviewTaskView } from '@/lib/harness-tools/brain-review';
import { getCloudMailUrl } from '@/lib/cloud-mail';

type Task = {
  id: string;
  type: string;
  status: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  runAt: string;
  completedAt?: string | null;
  createdAt: string;
  orderId?: string | null;
  canRetry?: boolean;
  deliveryVersion?: string | null;
  deliveryOutcome?: string | null;
  deliveryScope?: DeliveryScope | null;
  inquiryId?: string | null;
  mailEmailId?: number | null;
  mailConflict?: boolean;
  mailReviewVersion?: string | null;
  brainReview?: BrainReviewTaskView | null;
};

type TaskResponse = {
  tasks: Task[];
  total: number;
  page: number;
  pageCount: number;
  counts: Record<string, number>;
  types: string[];
};

const STATUS_LABELS: Record<string, string> = {
  pending: '待执行',
  awaiting_human: '等待人工处理',
  order_ready: '待接续采购准备',
  delivery_reviewed: '已登记投递核查',
  running: '执行中',
  succeeded: '成功',
  failed: '失败',
};

const STATUS_CLASSES: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700',
  awaiting_human: 'bg-amber-50 text-amber-800',
  order_ready: 'bg-amber-50 text-amber-700',
  delivery_reviewed: 'bg-blue-50 text-blue-700',
  running: 'bg-blue-50 text-blue-700',
  succeeded: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-700',
};
const TASK_LABELS: Record<string, string> = {
  'order.purchase_prepare': '订单采购准备',
  'inquiry.supplier_written_quote': '供应商书面询价',
  'inquiry.supplier_mail_headers': '邮件待核对',
  'harness.brain.review': '智能体人工复核',
};

export default function AdminTasksPage() {
  const [data, setData] = useState<TaskResponse>({ tasks: [], total: 0, page: 1, pageCount: 1, counts: {}, types: [] });
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retrying, setRetrying] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (status) params.set('status', status);
      if (type) params.set('type', type);
      const response = await fetch(`/api/admin/tasks?${params}`);
      if (!response.ok) throw new Error('任务读取失败');
      setData(await response.json());
    } catch {
      setError('普通任务读取失败，请刷新或重新登录。');
    } finally {
      setLoading(false);
    }
  }, [page, status, type]);

  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);

  const updateTask = async (id: string, action: 'retry' | 'acknowledge_supplier_mail', mailReviewVersion?: string) => {
    setRetrying(id);
    try {
      const response = await fetch('/api/admin/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, mailReviewVersion }),
      });
      if (!response.ok) {
        if (action === 'acknowledge_supplier_mail' && response.status === 409) {
          setError('收件待办已变化，请刷新后重新核对。');
          return;
        }
        throw new Error();
      }
      await load();
    } catch {
      setError(action === 'retry' ? '重新执行失败，请刷新核对任务状态。' : '收件核对未关闭，请刷新或检查操作权限。');
    } finally {
      setRetrying('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><ListTodo className="h-6 w-6 text-brand-600" />任务与通知</h1>
        <button type="button" onClick={() => void load()} disabled={loading} title="刷新任务" className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:border-brand-300 hover:text-brand-700 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <AiOpsPanel />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.keys(STATUS_LABELS).map((key) => <button key={key} type="button" onClick={() => { setStatus(status === key ? '' : key); setPage(1); }} className={`rounded-lg border px-4 py-3 text-left ${status === key ? 'border-brand-400 bg-brand-50' : 'border-gray-200 bg-white'}`}><span className="block text-xs text-gray-500">{STATUS_LABELS[key]}</span><span className="mt-1 block text-xl font-semibold text-gray-900">{data.counts[key] || 0}</span></button>)}
      </div>

      <div className="flex flex-wrap gap-3">
        <select value={type} onChange={(event) => { setType(event.target.value); setPage(1); }} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
          <option value="">全部任务类型</option>
          {data.types.map((item) => <option key={item} value={item}>{TASK_LABELS[item] || item}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="min-w-[900px] w-full text-left text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-3">状态</th><th className="px-4 py-3">任务类型</th><th className="px-4 py-3">执行时间</th><th className="px-4 py-3">尝试次数</th><th className="px-4 py-3">最近错误</th><th className="px-4 py-3 text-right">操作</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {!loading && data.tasks.length === 0 && <tr><td colSpan={6} className="px-4 py-12 text-center text-gray-500">暂无任务</td></tr>}
            {data.tasks.filter((task) => task.type !== 'aiops.run' && !task.type.startsWith('aiops.control.')).map((task) => <tr key={task.id} className="align-top">
              <td className="px-4 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLASSES[task.status] || 'bg-gray-100 text-gray-600'}`}>{task.type === 'inquiry.supplier_mail_headers' && task.status === 'succeeded' ? '收件待办已关闭' : STATUS_LABELS[task.status] || task.status}</span></td>
              <td className="px-4 py-3 font-medium text-gray-900">
                {task.brainReview?.headline || TASK_LABELS[task.type] || task.type}
                {task.brainReview && <>
                  <p className="mt-1 text-xs font-normal text-gray-700">{task.brainReview.reason}</p>
                  {(task.brainReview.facts.length > 0 || task.brainReview.references.length > 0) && <details className="mt-2 text-xs font-normal text-gray-700">
                    <summary className="cursor-pointer">查看本次核对范围</summary>
                    <ul className="mt-1 space-y-1">
                      {task.brainReview.facts.map(({ label, value }) => <li key={label}>{label} {typeof value === 'boolean' ? value ? '是' : '否' : value}</li>)}
                      {task.brainReview.references.map(({ label, id, quantity }, index) => <li key={index} className="break-all">{label} {id}{quantity ? `，数量 ${quantity}` : ''}</li>)}
                    </ul>
                  </details>}
                </>}
                <span className="mt-1 block break-all font-mono text-xs font-normal text-gray-500">{task.mailEmailId ? `邮件 #${task.mailEmailId}` : task.id}</span>
              </td>
              <td className="px-4 py-3 text-gray-600">{new Date(task.runAt).toLocaleString('zh-CN')}</td>
              <td className="px-4 py-3 text-gray-600">{task.attempts} / {task.maxAttempts}</td>
              <td className="max-w-md px-4 py-3 text-xs leading-5 text-red-600">{task.mailConflict ? '同一邮件编号的邮件头不同，须人工核对' : task.lastError || '—'}</td>
              <td className="space-x-3 px-4 py-3 text-right">
                {task.brainReview && <>
                  <p className="mb-1 text-xs text-gray-700">{task.brainReview.nextStep}</p>
                  <a href={task.brainReview.href} className="text-sm text-brand-700 underline">核对原单据</a>
                </>}
                {task.orderId && <a href={`/admin/purchases?orderId=${encodeURIComponent(task.orderId)}`} className="text-sm text-brand-700 underline">查看本单采购准备</a>}
                {task.deliveryOutcome && <p className="text-xs">{deliveryOutcomes[task.deliveryOutcome]}</p>}
                {task.deliveryVersion && task.deliveryScope && <DeliveryReview key={task.deliveryVersion} id={task.id}
                  version={task.deliveryVersion} scope={task.deliveryScope} reload={load}/>}
                {task.status==='delivery_reviewed'&&task.deliveryScope&&<DeliveryTargets scope={task.deliveryScope}/>}
                {task.inquiryId && <a href={`/admin/inquiries?inquiryId=${encodeURIComponent(task.inquiryId)}`} className="text-sm text-brand-700 underline">核对原询价</a>}
                {task.type === 'inquiry.supplier_mail_headers' && !task.inquiryId && <a href={getCloudMailUrl()} className="text-sm text-brand-700 underline">到邮箱人工核对</a>}
                {task.type === 'inquiry.supplier_mail_headers' && task.mailReviewVersion && <button type="button"
                  disabled={retrying === task.id} className="rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 disabled:opacity-50"
                  onClick={() => { if (confirm('确认已处理这条收件待办？此操作不会确认供应商回复或生成报价。')) void updateTask(task.id, 'acknowledge_supplier_mail', task.mailReviewVersion ?? undefined); }}>结束邮件核对</button>}
                {task.canRetry && <button type="button" onClick={() => void updateTask(task.id, 'retry')} disabled={retrying === task.id} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:border-brand-300 hover:text-brand-700 disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" />重新执行</button>}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>

      {data.pageCount > 1 && <div className="flex items-center justify-between text-sm text-gray-600"><span>共 {data.total} 条</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg border border-gray-200 px-3 py-2 disabled:opacity-40">上一页</button><span className="px-2 py-2">{page} / {data.pageCount}</span><button type="button" disabled={page >= data.pageCount} onClick={() => setPage((value) => value + 1)} className="rounded-lg border border-gray-200 px-3 py-2 disabled:opacity-40">下一页</button></div></div>}
    </div>
  );
}
