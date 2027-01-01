import { NextRequest, NextResponse } from 'next/server';
import { getLetterDeliveryReceipt, getLetterDraft } from '@/lib/business-letters';
import { LetterError, boundedText } from '@/lib/business-letter-render';
import { requireAdmin } from '@/lib/session';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const actor = await requireAdmin('inquiries.read');
  if (actor instanceof NextResponse) return actor;

  try {
    const rawId = (await context.params).id;
    const id = boundedText(rawId, '信函编号', 100);
    const letter = await getLetterDraft(id);
    const deliveryReceipt = await getLetterDeliveryReceipt(letter);
    return NextResponse.json({ letter, deliveryReceipt });
  } catch (error) {
    if (error instanceof LetterError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[admin/business-letters/[id] GET] error:', error);
    return NextResponse.json({ error: '信函详情加载失败，请稍后重试' }, { status: 503 });
  }
}
