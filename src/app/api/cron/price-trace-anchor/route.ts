import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorizedResponse, isCronRequestAuthorized } from '@/lib/cron-auth';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { formatUtc8Date, sealDailyPriceTraceAnchor } from '@/lib/price-trace/service';

export const dynamic = 'force-dynamic';

async function handle(req: NextRequest) {
  if (!isCronRequestAuthorized(req)) return cronUnauthorizedResponse();

  const store = getEphemeralStore();
  const lockKey = 'task-lock:price-trace-anchor';
  const lockToken = await store.acquireLock(lockKey, 10 * 60 * 1000);
  if (!lockToken) {
    return NextResponse.json({ error: 'Task already running' }, { status: 409 });
  }

  try {
    const requestedDate = new URL(req.url).searchParams.get('date')?.trim();
    const targetDate =
      requestedDate || formatUtc8Date(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const result = await sealDailyPriceTraceAnchor(targetDate);

    return NextResponse.json({
      ok: true,
      targetDate,
      sealed: result.sealed,
      reason: result.reason ?? null,
      anchor: result.anchor
        ? {
            id: result.anchor.id,
            anchorDate: result.anchor.anchorDate,
            fromSeq: result.anchor.fromSeq,
            toSeq: result.anchor.toSeq,
            entryCount: result.anchor.entryCount,
            merkleRoot: result.anchor.merkleRoot,
          }
        : null,
    });
  } finally {
    await store.releaseLock(lockKey, lockToken);
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
