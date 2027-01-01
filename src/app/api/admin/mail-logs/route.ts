import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { getMailEventLabel, MAIL_EVENT_LABELS, MAIL_EVENT_TYPES } from '@/lib/mail-log';
import { MAIL_WEBHOOK_STATUSES, parseResendWebhookSecrets } from '@/lib/resend-webhook';

export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set(['accepted', 'failed', 'skipped', 'unknown']);
const VALID_WEBHOOK_STATUSES = new Set<string>(['pending', ...MAIL_WEBHOOK_STATUSES]);
const VALID_PROVIDERS = new Set(['resend', 'http', 'console', 'disabled', 'smtp', 'directmail']);
const VALID_DAYS = new Set(['1', '7', '30', 'all']);

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin('audit.read');
  if (admin instanceof NextResponse) return admin;

  const sp = new URL(req.url).searchParams;
  const q = sp.get('q')?.trim().slice(0, 120) || '';
  const eventType = sp.get('eventType')?.trim() || '';
  const status = sp.get('status')?.trim() || '';
  const webhookStatus = sp.get('webhookStatus')?.trim() || '';
  const provider = sp.get('provider')?.trim().toLowerCase() || '';
  const targetType = sp.get('targetType')?.trim() || '';
  const targetId = sp.get('targetId')?.trim() || '';
  const taskId = sp.get('taskId')?.trim() || '';
  const daysRaw = sp.get('days')?.trim() || '30';
  const days = VALID_DAYS.has(daysRaw) ? daysRaw : '30';
  const page = clampInt(sp.get('page'), 1, 1, 10_000);
  const limit = clampInt(sp.get('limit'), 30, 10, 100);

  if (status && !VALID_STATUSES.has(status)) {
    return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
  }
  if (webhookStatus && !VALID_WEBHOOK_STATUSES.has(webhookStatus)) {
    return NextResponse.json({ error: 'Invalid webhookStatus' }, { status: 400 });
  }
  if (provider && !VALID_PROVIDERS.has(provider)) {
    return NextResponse.json({ error: 'Invalid provider' }, { status: 400 });
  }

  const baseFilters: Prisma.EmailDeliveryLogWhereInput[] = [];
  if (days !== 'all') {
    const numDays = Number.parseInt(days, 10);
    baseFilters.push({ createdAt: { gte: new Date(Date.now() - numDays * 86_400_000) } });
  }
  if (eventType) baseFilters.push({ eventType });
  if (provider) baseFilters.push({ provider });
  if (targetType) baseFilters.push({ targetType });
  if (targetId) baseFilters.push({ targetId });
  if (taskId) baseFilters.push({ taskId });
  if (q) {
    const lowerQ = q.toLowerCase();
    baseFilters.push({
      OR: [
        { recipientSearch: { contains: lowerQ } },
        { subject: { contains: q } },
        { targetId: { contains: q } },
        { taskId: { contains: q } },
        { providerMessageId: { contains: q } },
        { id: { contains: q } },
      ],
    });
  }

  const baseWhere: Prisma.EmailDeliveryLogWhereInput = baseFilters.length > 0 ? { AND: baseFilters } : {};

  const listFilters: Prisma.EmailDeliveryLogWhereInput[] = [...baseFilters];
  if (status) listFilters.push({ status });
  if (webhookStatus === 'pending') {
    listFilters.push({ provider: 'resend', status: 'accepted', webhookStatus: null });
  } else if (webhookStatus) {
    listFilters.push({ webhookStatus });
  }
  const listWhere: Prisma.EmailDeliveryLogWhereInput = listFilters.length > 0 ? { AND: listFilters } : {};

  const [rows, total, statusGroups, webhookGroups] = await Promise.all([
    prisma.emailDeliveryLog.findMany({
      where: listWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.emailDeliveryLog.count({ where: listWhere }),
    prisma.emailDeliveryLog.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { _all: true },
    }),
    prisma.emailDeliveryLog.groupBy({
      by: ['webhookStatus'],
      where: baseWhere,
      _count: { _all: true },
    }),
  ]);

  const counts: Record<string, number> = {
    all: 0,
    accepted: 0,
    failed: 0,
    skipped: 0,
    unknown: 0,
  };
  for (const row of statusGroups) {
    counts[row.status] = row._count._all;
    counts.all += row._count._all;
  }

  const webhookCounts: Record<string, number> = {};
  for (const row of webhookGroups) {
    const key = row.webhookStatus ?? 'none';
    webhookCounts[key] = row._count._all;
  }

  return NextResponse.json({
    logs: rows.map((row) => ({
      id: row.id,
      eventType: row.eventType,
      eventLabel: getMailEventLabel(row.eventType),
      channel: row.channel,
      triggerMode: row.triggerMode,
      provider: row.provider,
      status: row.status,
      deliveryState: row.deliveryState,
      fromAddress: row.fromAddress,
      recipients: parseJsonArray(row.recipients),
      replyTo: row.replyTo,
      subject: row.subject,
      bodyPreview: row.bodyPreview,
      isSensitive: row.isSensitive,
      targetType: row.targetType,
      targetId: row.targetId,
      taskId: row.taskId,
      actorId: row.actorId,
      actorEmail: row.actorEmail,
      idempotencyKey: row.idempotencyKey,
      providerMessageId: row.providerMessageId,
      httpStatus: row.httpStatus,
      latencyMs: row.latencyMs,
      errorMessage: row.errorMessage,
      metadata: parseJsonObject(row.metadata),
      webhookStatus: row.webhookStatus,
      webhookUpdatedAt: row.webhookUpdatedAt,
      webhookEventId: row.webhookEventId,
      webhookDetail: row.webhookDetail,
      createdAt: row.createdAt,
    })),
    total,
    page,
    limit,
    pageCount: Math.max(1, Math.ceil(total / limit)),
    counts,
    webhookCounts,
    webhookConfigured: parseResendWebhookSecrets(process.env.RESEND_WEBHOOK_SECRET).length > 0,
    eventTypes: MAIL_EVENT_TYPES.map((value) => ({ value, label: MAIL_EVENT_LABELS[value] })),
  });
}
