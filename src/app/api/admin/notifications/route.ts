import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { writeAuditLog } from '@/lib/audit';
import {
  BROADCAST_EMAIL,
  NOTIFICATION_SCOPE_BROADCAST,
} from '@/lib/notification-ack';
import { ensurePendingOrganizationApprovalNotifications } from '@/lib/organization-service';
import type { Prisma } from '@prisma/client';

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

function isValidNotificationLinkUrl(value: string): boolean {
  if (value.length > 500) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin('content.read');
  if (admin instanceof NextResponse) return admin;

  try {
    await ensurePendingOrganizationApprovalNotifications();
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope');
    const includeDeleted = searchParams.get('includeDeleted') === '1';
    const query = searchParams.get('q')?.trim().slice(0, 100) || '';
    const take = clampInt(searchParams.get('take'), 50, 1, 100);
    const skip = clampInt(searchParams.get('skip'), 0, 0, 100_000);

    const where: Prisma.NotificationWhereInput = {};
    if (scope === 'personal' || scope === 'broadcast') {
      where.scope = scope;
    }
    if (!includeDeleted) {
      where.deletedAt = null;
    }
    if (query) {
      where.OR = [
        { title: { contains: query } },
        { content: { contains: query } },
        { email: { contains: query } },
        { type: { contains: query } },
      ];
    }

    const [total, rows] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
    ]);

    return NextResponse.json({ notifications: rows, total, take, skip });
  } catch (err) {
    console.error('[admin notifications GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin('content.write');
  if (admin instanceof NextResponse) return admin;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式不正确' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: '请求体必须为 JSON 对象' }, { status: 400 });
  }

  try {
    const body = rawBody as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const linkUrl =
      typeof body.linkUrl === 'string' && body.linkUrl.trim()
        ? body.linkUrl.trim()
        : null;
    const requiresAck = Boolean(body.requiresAck);

    if (!title || !content) {
      return NextResponse.json({ error: 'title 与 content 必填' }, { status: 400 });
    }
    if (title.length > 200) {
      return NextResponse.json({ error: '标题过长' }, { status: 400 });
    }
    if (content.length > 5000) {
      return NextResponse.json({ error: '正文过长' }, { status: 400 });
    }
    if (linkUrl && !isValidNotificationLinkUrl(linkUrl)) {
      return NextResponse.json({ error: '链接仅支持站内路径（以 / 开头）或 http(s) 地址，且不超过 500 字符' }, { status: 400 });
    }

    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.notification.create({
        data: {
          email: BROADCAST_EMAIL,
          role: 'customer',
          type: 'public_announcement',
          title,
          content,
          linkUrl,
          scope: NOTIFICATION_SCOPE_BROADCAST,
          requiresAck,
          createdByUserId: admin.id,
          isRead: false,
        },
      });
      await writeAuditLog(
        {
          actorId: admin.id,
          actorEmail: admin.email,
          action: 'notification.broadcast_create',
          resource: 'content',
          targetType: 'Notification',
          targetId: created.id,
          after: { title, scope: NOTIFICATION_SCOPE_BROADCAST, requiresAck, linkUrl },
          reason: title,
        },
        tx,
      );
      return created;
    });

    return NextResponse.json({ notification: row }, { status: 201 });
  } catch (err) {
    console.error('[admin notifications POST] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
