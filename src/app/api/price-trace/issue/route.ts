import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { rateLimitAsyncWithWindow } from '@/lib/rateLimit';
import { getTrustedClientIp } from '@/lib/trusted-client-ip';
import { isPriceTraceEnabled } from '@/lib/price-trace/config';
import { issuePriceTrace } from '@/lib/price-trace/service';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, private, max-age=0',
};

export async function POST(req: NextRequest) {
  if (!isPriceTraceEnabled()) {
    return NextResponse.json({ enabled: false }, { status: 200, headers: NO_STORE_HEADERS });
  }

  const session = await auth();
  const userId = session?.user?.id as string | undefined;
  if (!userId) {
    return NextResponse.json({ enabled: false }, { status: 200, headers: NO_STORE_HEADERS });
  }

  const rate = await rateLimitAsyncWithWindow(`price-trace-issue:${userId}`, 120, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '请求过于频繁', retryAfterMs: rate.resetIn },
      { status: 429, headers: NO_STORE_HEADERS },
    );
  }

  let body: { pathname?: unknown; priceSummary?: unknown } = {};
  try {
    body = (await req.json()) as { pathname?: unknown; priceSummary?: unknown };
  } catch {
    return NextResponse.json({ error: '无效请求体' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const pathname = typeof body.pathname === 'string' ? body.pathname.trim() : '';
  if (!pathname || !pathname.startsWith('/')) {
    return NextResponse.json({ enabled: false }, { status: 200, headers: NO_STORE_HEADERS });
  }

  const sessionUser = session?.user as {
    id?: string;
    email?: string | null;
    name?: string | null;
    sessionId?: string | null;
  };

  try {
    const result = await issuePriceTrace({
      pathname,
      user: {
        id: userId,
        email: sessionUser.email ?? null,
        name: sessionUser.name ?? null,
        sessionId: sessionUser.sessionId ?? null,
      },
      ip: getTrustedClientIp(req),
      userAgent: req.headers.get('user-agent'),
      priceSummary: body.priceSummary,
    });

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error(
      '[price-trace.issue] failed:',
      error instanceof Error ? error.message : 'unknown',
    );
    return NextResponse.json(
      { enabled: false },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
}
