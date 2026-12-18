import { NextRequest, NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import {
  getPriceTraceAnchorMode,
  getPriceTraceBlueDeltaB,
  isPriceTraceEnabled,
  loadPriceTraceKeyRing,
} from '@/lib/price-trace/config';
import {
  batchLookupPriceTrace,
  lookupPriceTrace,
  sealDailyPriceTraceAnchor,
  verifyLedgerIntegrity,
} from '@/lib/price-trace/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const admin = await requireAdmin('audit.read');
  if (admin instanceof NextResponse) return admin;

  const { searchParams } = new URL(req.url);
  const view = searchParams.get('view') || 'overview';

  if (view === 'lookup') {
    const q = searchParams.get('q') ?? '';
    const result = await lookupPriceTrace(q);
    return NextResponse.json(result);
  }

  if (view === 'verify-chain') {
    const integrity = await verifyLedgerIntegrity();
    return NextResponse.json(integrity);
  }

  if (view === 'anchors') {
    const [anchors, unanchoredCount] = await Promise.all([
      prisma.priceTraceAnchor.findMany({
        orderBy: { toSeq: 'desc' },
        take: 90,
      }),
      prisma.priceTraceEntry.count({ where: { anchorId: null } }),
    ]);
    return NextResponse.json({
      anchors: anchors.map((anchor) => ({
        ...anchor,
        createdAt: anchor.createdAt.toISOString(),
      })),
      unanchoredCount,
    });
  }

  if (view === 'tamper-events') {
    const events = await prisma.securityEvent.findMany({
      where: { eventType: 'PRICE_WATERMARK_TAMPERED' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    });
    return NextResponse.json({
      events: events.map((event) => ({
        id: event.id,
        userId: event.userId,
        user: event.user,
        ip: event.ip,
        userAgent: event.userAgent,
        metadata: event.metadata,
        createdAt: event.createdAt.toISOString(),
      })),
    });
  }

  const [integrity, anchors, tamperEvents] = await Promise.all([
    verifyLedgerIntegrity(),
    prisma.priceTraceAnchor.findMany({
      orderBy: { toSeq: 'desc' },
      take: 30,
    }),
    prisma.securityEvent.findMany({
      where: { eventType: 'PRICE_WATERMARK_TAMPERED' },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    }),
  ]);

  return NextResponse.json({
    enabled: isPriceTraceEnabled(),
    keyRingConfigured: Boolean(loadPriceTraceKeyRing()),
    blueDeltaB: getPriceTraceBlueDeltaB(),
    anchorMode: getPriceTraceAnchorMode(),
    integrity,
    anchors: anchors.map((anchor) => ({
      ...anchor,
      createdAt: anchor.createdAt.toISOString(),
    })),
    tamperEvents: tamperEvents.map((event) => ({
      id: event.id,
      userId: event.userId,
      user: event.user,
      ip: event.ip,
      userAgent: event.userAgent,
      metadata: event.metadata,
      createdAt: event.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin('audit.read');
  if (admin instanceof NextResponse) return admin;

  let body: { action?: unknown; anchorDate?: unknown; codes?: unknown } = {};
  try {
    body = (await req.json()) as { action?: unknown; anchorDate?: unknown; codes?: unknown };
  } catch {
    return NextResponse.json({ error: '无效请求体' }, { status: 400 });
  }

  if (body.action === 'batch-lookup') {
    if (!Array.isArray(body.codes)) {
      return NextResponse.json({ error: '请提供待查追踪码列表' }, { status: 400 });
    }
    const codes = body.codes.filter((item): item is string => typeof item === 'string');
    const result = await batchLookupPriceTrace(codes);
    return NextResponse.json(result);
  }

  if (body.action !== 'seal-now') {
    return NextResponse.json({ error: '不支持的操作' }, { status: 400 });
  }

  const anchorDate =
    typeof body.anchorDate === 'string' && body.anchorDate.trim()
      ? body.anchorDate.trim()
      : undefined;

  try {
    const result = await sealDailyPriceTraceAnchor(anchorDate);
    if (result.sealed && result.anchor) {
      await writeAuditLog({
        actorId: admin.id,
        actorEmail: admin.email,
        action: 'price_trace.anchor_sealed',
        resource: 'audit',
        targetType: 'PriceTraceAnchor',
        targetId: result.anchor.id,
        after: {
          anchorDate: result.anchor.anchorDate,
          fromSeq: result.anchor.fromSeq,
          toSeq: result.anchor.toSeq,
          entryCount: result.anchor.entryCount,
          merkleRoot: result.anchor.merkleRoot,
        },
        reason: '管理员手动封存价格追踪区块',
      });
    }

    return NextResponse.json({
      sealed: result.sealed,
      reason: result.reason ?? null,
      anchor: result.anchor
        ? { ...result.anchor, createdAt: result.anchor.createdAt.toISOString() }
        : null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : '封存失败' },
      { status: 400 },
    );
  }
}
