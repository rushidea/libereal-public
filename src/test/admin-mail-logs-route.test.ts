// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
}));
vi.mock('@/lib/session', () => ({ requireAdmin: mocks.requireAdmin }));

import { GET } from '@/app/api/admin/mail-logs/route';

describe('GET /api/admin/mail-logs', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    clearAllTables(getTestDb());
    mocks.requireAdmin.mockReset().mockResolvedValue({ id: 'admin-1', email: 'admin@test.com', role: 'admin' });
  });

  it('rejects admins without audit.read permission with 403', async () => {
    mocks.requireAdmin.mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));
    const res = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs'));
    expect(res.status).toBe(403);
    expect(mocks.requireAdmin).toHaveBeenCalledWith('audit.read');
  });

  it('filters by recipient, eventType, status, webhookStatus (including pending), taskId, targetId, and days', async () => {
    const oldDate = new Date(Date.now() - 45 * 86_400_000);
    await prisma.emailDeliveryLog.createMany({
      data: [
        {
          eventType: 'quote.published',
          provider: 'resend',
          status: 'accepted',
          recipients: JSON.stringify(['buyer@lab.cn']),
          recipientSearch: 'buyer@lab.cn',
          subject: '报价单 Q-100',
          targetType: 'Quote',
          targetId: 'Q-100',
          taskId: 'task-q1',
          providerMessageId: 're_pending_1',
          webhookStatus: null,
        },
        {
          eventType: 'admin.order_created',
          provider: 'resend',
          status: 'accepted',
          recipients: JSON.stringify(['ops@libereal.cn']),
          recipientSearch: 'ops@libereal.cn',
          subject: '新订单 ORD-200',
          targetType: 'Order',
          targetId: 'ORD-200',
          providerMessageId: 're_delivered_2',
          webhookStatus: 'delivered',
        },
        {
          eventType: 'admin.inquiry_created',
          provider: 'console',
          status: 'skipped',
          recipients: JSON.stringify([]),
          recipientSearch: '',
          subject: '新询价 INQ-300',
          errorMessage: 'ADMIN_EMAILS 未配置',
          createdAt: oldDate,
        },
      ],
    });

    // Default days=30 excludes 45-day-old record
    const defaultRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs'));
    expect(defaultRes.status).toBe(200);
    const defaultData = await defaultRes.json();
    expect(defaultData.total).toBe(2);
    expect(defaultData.counts).toMatchObject({ all: 2, accepted: 2, skipped: 0, failed: 0, unknown: 0 });

    // days=all includes skipped record
    const allRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs?days=all'));
    const allData = await allRes.json();
    expect(allData.total).toBe(3);
    expect(allData.counts).toMatchObject({ all: 3, accepted: 2, skipped: 1 });

    // webhookStatus=pending matches accepted resend row with null webhookStatus
    const pendingRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs?webhookStatus=pending'));
    const pendingData = await pendingRes.json();
    expect(pendingData.total).toBe(1);
    expect(pendingData.logs[0].providerMessageId).toBe('re_pending_1');

    // q matches case-insensitive recipient
    const qRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs?q=BUYER%40LAB.CN'));
    expect((await qRes.json()).total).toBe(1);

    // q matches providerMessageId
    const msgIdRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs?q=re_delivered_2'));
    expect((await msgIdRes.json()).logs[0].targetId).toBe('ORD-200');

    // taskId exact match
    const taskRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs?taskId=task-q1'));
    expect((await taskRes.json()).logs[0].targetId).toBe('Q-100');

    // targetType + targetId match
    const targetRes = await GET(new NextRequest('http://localhost:3000/api/admin/mail-logs?targetType=Order&targetId=ORD-200'));
    expect((await targetRes.json()).logs[0].eventType).toBe('admin.order_created');
  });
});
