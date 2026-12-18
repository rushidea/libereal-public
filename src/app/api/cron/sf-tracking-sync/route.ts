import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorizedResponse, isCronRequestAuthorized } from '@/lib/cron-auth';
import { syncDueSfTrackings } from '@/lib/sf-express/sync-service';

export const dynamic = 'force-dynamic';

// 定时任务入口：由系统 crontab 每 15 分钟调用一次。
// 鉴权与其它 /api/cron/* 一致：请求头 "x-cron-secret: <CRON_SECRET>"。
// */15 * * * * curl -fsS -H "x-cron-secret: $CRON_SECRET" http://127.0.0.1:3000/api/cron/sf-tracking-sync
async function handle(req: NextRequest) {
  if (!isCronRequestAuthorized(req)) return cronUnauthorizedResponse();

  try {
    const result = await syncDueSfTrackings(100);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[cron/sf-tracking-sync] error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
