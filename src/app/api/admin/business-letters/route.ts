import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import { listLetterDrafts, prepareBusinessLetter, approveBusinessLetter, dispatchApprovedBusinessLetter } from '@/lib/business-letters';
import { LetterError, boundedText } from '@/lib/business-letter-render';

export async function GET() {
  const actor = await requireAdmin('inquiries.read');
  if (actor instanceof NextResponse) return actor;
  try { return NextResponse.json({ letters: await listLetterDrafts() }); }
  catch { return NextResponse.json({ error: '信函记录加载失败，请稍后重试' }, { status: 503 }); }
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
