import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { rateLimitAsyncWithWindow } from '@/lib/rateLimit';
import { getTrustedClientIp } from '@/lib/trusted-client-ip';
import { isPriceTraceEnabled } from '@/lib/price-trace/config';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isPriceTraceEnabled()) {
    return NextResponse.json({ recorded: false }, { status: 200 });
  }

  const session = await auth();
  const userId = session?.user?.id as string | undefined;
  if (!userId) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }

  const rate = await rateLimitAsyncWithWindow(`price-trace-tamper:${userId}`, 3, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ recorded: false, throttled: true }, { status: 200 });
  }

  let body: { routePath?: unknown; tamperReason?: unknown; masterCode?: unknown } = {};
  try {
    body = (await req.json()) as {
      routePath?: unknown;
      tamperReason?: unknown;
      masterCode?: unknown;
    };
  } catch {
    return NextResponse.json({ error: '无效请求体' }, { status: 400 });
  }

  const routePath =
    typeof body.routePath === 'string' ? body.routePath.trim().slice(0, 200) : 'unknown';
  const tamperReason =
    typeof body.tamperReason === 'string' ? body.tamperReason.trim().slice(0, 120) : 'dom_tampered';
  const masterCode =
    typeof body.masterCode === 'string' ? body.masterCode.trim().slice(0, 16) : '';

  const metadata: Record<string, string> = {
    routePath,
    tamperReason,
    ...(masterCode ? { masterCode } : {}),
  };

  await prisma.securityEvent.create({
    data: {
      userId,
      eventType: 'PRICE_WATERMARK_TAMPERED',
      ip: getTrustedClientIp(req),
      userAgent: req.headers.get('user-agent')?.trim().slice(0, 300) || null,
      metadata: JSON.stringify(metadata),
    },
  });

  return NextResponse.json({ recorded: true }, { status: 200 });
}
