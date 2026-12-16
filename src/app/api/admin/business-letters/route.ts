import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import {
  approveBusinessLetter,
  cancelBusinessLetterDraft,
  dispatchApprovedBusinessLetter,
  listLetterSummaries,
  prepareBusinessLetter,
  type LetterListRange,
  type LetterListView,
} from '@/lib/business-letters';
import { LetterError, boundedText } from '@/lib/business-letter-render';

const VALID_VIEWS = new Set<LetterListView>([
  'all',
  'needs_review',
  'worker_pending',
  'manual_pending',
  'accepted',
  'superseded',
  'cancelled',
]);

const VALID_STATUSES = new Set([
  'draft',
  'approved',
  'sending',
  'accepted',
  'rejected',
  'unknown',
  'cancelled',
]);

const VALID_ORIGINS = new Set(['all', 'worker', 'manual']);
const VALID_RANGES = new Set<LetterListRange>(['all', '7d', '30d', '90d']);

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

export async function GET(req: NextRequest) {
  const actor = await requireAdmin('inquiries.read');
  if (actor instanceof NextResponse) return actor;
  try {
    const sp = req.nextUrl.searchParams;
    const viewParam = sp.get('view')?.trim() || 'all';
    const statusParam = sp.get('status')?.trim() || '';
    const originParam = sp.get('origin')?.trim() || 'all';
    const rangeParam = sp.get('range')?.trim() || 'all';

    if (!VALID_VIEWS.has(viewParam as LetterListView)) {
      return NextResponse.json({ error: '无效的视图筛选条件' }, { status: 400 });
    }
    if (statusParam && !VALID_STATUSES.has(statusParam)) {
      return NextResponse.json({ error: '无效的信函状态筛选' }, { status: 400 });
    }
    if (!VALID_ORIGINS.has(originParam)) {
      return NextResponse.json({ error: '无效的信函来源筛选' }, { status: 400 });
    }
    if (!VALID_RANGES.has(rangeParam as LetterListRange)) {
      return NextResponse.json({ error: '无效的时间范围筛选' }, { status: 400 });
    }

    const result = await listLetterSummaries({
      view: viewParam as LetterListView,
      status: statusParam || undefined,
      origin: originParam as 'all' | 'worker' | 'manual',
      q: sp.get('q')?.trim().slice(0, 160) || '',
      inquiryId: sp.get('inquiryId')?.trim().slice(0, 160) || '',
      range: rangeParam as LetterListRange,
      includeSuperseded: sp.get('includeSuperseded') === '1',
      page: clampInt(sp.get('page'), 1, 1, 100_000),
      pageSize: clampInt(sp.get('pageSize'), 20, 1, 100),
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('[admin/business-letters GET] error:', error);
    return NextResponse.json({ error: '信函记录加载失败，请稍后重试' }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const actor = await requireAdmin('inquiries.write');
  if (actor instanceof NextResponse) return actor;
  let parsedAction: unknown = null;
  try {
    const raw = await req.text();
    if (raw.length > 40000) throw new LetterError('信函内容过长');
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new LetterError('请求内容格式不正确', 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new LetterError('请求格式不正确');
    const payload = body as Record<string, unknown>;
    parsedAction = payload.action;
    if (payload.action === 'preview') {
      const letter = await prepareBusinessLetter({
        templateId: typeof payload.templateId === 'string' ? payload.templateId : '',
        templateRevision: Number(payload.templateRevision),
        to: typeof payload.to === 'string' ? payload.to : '',
        fields: payload.fields as Record<string, string> | undefined,
        businessReference: typeof payload.businessReference === 'string' ? payload.businessReference : '',
        reviewId: typeof payload.reviewId === 'string' ? payload.reviewId : undefined,
        contactId: typeof payload.contactId === 'string' ? payload.contactId : undefined,
        contactRevision: payload.contactRevision !== undefined ? Number(payload.contactRevision) : undefined,
      }, actor);
      return NextResponse.json({ letter });
    }
    if (payload.action === 'send') {
      const id = boundedText(payload.id, '信函编号', 100);
      const hash = boundedText(payload.approvalHash, '预览确认', 64);
      if (!/^[a-f0-9]{64}$/.test(hash) || payload.confirm !== true) throw new LetterError('请先确认完整预览与收件人');
      await approveBusinessLetter(id, hash, actor);
      return NextResponse.json({ letter: await dispatchApprovedBusinessLetter(id) });
    }
    if (payload.action === 'cancel') {
      const id = boundedText(payload.id, '信函编号', 100);
      const reason = typeof payload.reason === 'string' ? payload.reason : undefined;
      return NextResponse.json({ letter: await cancelBusinessLetterDraft(id, actor, reason) });
    }
    throw new LetterError('不支持的信函操作');
  } catch (error) {
    if (error instanceof LetterError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[admin/business-letters POST] unexpected error:', error);
    return NextResponse.json(
      { error: '信函操作未完成，请刷新记录核对，勿重复发送' },
      { status: parsedAction === 'send' ? 409 : 500 },
    );
  }
}
