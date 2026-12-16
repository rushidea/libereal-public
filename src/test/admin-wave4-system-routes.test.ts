import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const { requireAdmin, getAdminPermissions, getAdminMfaPolicy, getAdminMfaSettings } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  getAdminPermissions: vi.fn<() => Promise<AdminPermissionKey[]>>(async () => ['admin.access', 'tasks.read', 'roles.manage', 'audit.read']),
  getAdminMfaPolicy: vi.fn(async () => ({
    required: false,
    requirement: 'admin',
    hasTotp: false,
    hasPasskey: false,
    satisfied: true,
  })),
  getAdminMfaSettings: vi.fn(async () => ({
    enabled: false,
    available: true,
    scenariosEnforced: false,
    scenarios: {},
    groups: [],
    updatedAt: null,
    updatedByEmail: null,
    policySummary: {
      adminLogin: 'ok',
      userLogin: 'ok',
      sensitiveOperations: 'ok',
      ordinaryOperations: 'ok',
      adjustment: 'ok',
    },
  })),
}));

vi.mock('@/lib/session', () => ({ requireAdmin, getAdminPermissions }));
vi.mock('@/lib/security/admin-mfa-policy', () => ({ getAdminMfaPolicy }));
vi.mock('@/lib/admin-mfa-settings', () => ({
  getAdminMfaSettings,
  saveAdminMfaScenarioConfig: vi.fn(async () => ({})),
}));
vi.mock('@/lib/security/security-step-up', () => ({ consumeSecurityStepUpGrant: vi.fn(async () => false) }));

import { GET as tasksGet } from '@/app/api/admin/tasks/route';
import { GET as accessGet } from '@/app/api/admin/access/route';
import { analyticsSections, readSiteAnalytics } from '@/lib/site-analytics';
import { writeAuditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { enqueueBackgroundTask } from '@/lib/background-tasks';
import { SUPPLIER_MAIL_HEADER_TASK } from '@/lib/supplier-mail-headers';

describe('Wave 4 system, access, and analytics routes', () => {
  beforeAll(() => {
    const db = getTestDb();
    db.exec('CREATE TABLE IF NOT EXISTS UserCreatedRecipe (id TEXT PRIMARY KEY, status TEXT NOT NULL)');
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    requireAdmin.mockReset();
    requireAdmin.mockResolvedValue({ id: 'admin_test_id', email: 'admin@test.com', role: 'admin' });
    getAdminPermissions.mockReset();
    getAdminPermissions.mockResolvedValue(['admin.access', 'tasks.read', 'roles.manage', 'audit.read']);
  });

  it('tasks GET excludes aiops.* tasks and gates canRetry and mailReviewVersion on manage/inquiries permissions', async () => {
    const failed = await enqueueBackgroundTask('search.index_update', { scope: 'test' });
    await prisma.backgroundTask.update({ where: { id: failed.id }, data: { status: 'failed' } });
    await prisma.backgroundTask.create({ data: { type: 'aiops.run', payload: JSON.stringify({ action: 'reconcile' }) } });
    await prisma.backgroundTask.create({
      data: {
        type: SUPPLIER_MAIL_HEADER_TASK,
        status: 'awaiting_human',
        payload: JSON.stringify({ header: { emailId: 99, subject: 'Quote' } }),
      },
    });

    const readOnlyRes = await tasksGet(new NextRequest('http://localhost/api/admin/tasks'));
    expect(readOnlyRes.status).toBe(200);
    const readOnlyData = await readOnlyRes.json();
    expect(readOnlyData.total).toBe(2);
    expect(readOnlyData.types).not.toContain('aiops.run');
    expect(readOnlyData.tasks.find((t: { id: string }) => t.id === failed.id)?.canRetry).toBe(false);
    expect(readOnlyData.tasks.find((t: { type: string }) => t.type.includes('supplier_mail'))?.mailReviewVersion).toBeNull();

    getAdminPermissions.mockResolvedValue(['admin.access', 'tasks.read', 'tasks.manage', 'inquiries.write']);
    const managerRes = await tasksGet(new NextRequest('http://localhost/api/admin/tasks'));
    const managerData = await managerRes.json();
    expect(managerData.tasks.find((t: { id: string }) => t.id === failed.id)?.canRetry).toBe(true);
    expect(managerData.tasks.find((t: { type: string }) => t.type.includes('supplier_mail'))?.mailReviewVersion).toBeTruthy();
  });

  it('tasks GET separates inbox vs system views, filters category & safe q, and validates enums', async () => {
    const sysTask = await enqueueBackgroundTask('points.settle_pending_rebate', { secretPayloadOnly: 'hidden-rebate-secret' });
    await prisma.backgroundTask.update({ where: { id: sysTask.id }, data: { status: 'failed', lastError: 'rebate timeout' } });
    await enqueueBackgroundTask('order.reminder', { receivableId: 'private-rec-1' });
    await prisma.backgroundTask.create({
      data: {
        type: 'order.reminder',
        status: 'awaiting_human',
        payload: JSON.stringify({ receivableId: 'secret-receivable-xyz' }),
        lastError: 'secret-provider-error-xyz',
      },
    });
    await prisma.backgroundTask.create({
      data: {
        type: SUPPLIER_MAIL_HEADER_TASK,
        status: 'awaiting_human',
        payload: JSON.stringify({ header: { emailId: 88, sender: 'secret@supplier.test' } }),
      },
    });

    expect((await tasksGet(new NextRequest('http://localhost/api/admin/tasks?view=bogus'))).status).toBe(400);
    expect((await tasksGet(new NextRequest('http://localhost/api/admin/tasks?category=bogus'))).status).toBe(400);

    const inboxData = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?view=inbox'))).json();
    expect(inboxData.total).toBe(3);
    expect(inboxData.viewCounts).toEqual({ inbox: 3, system: 1, attention: 2, failed: 1 });
    expect(inboxData.categoryCounts).toMatchObject({ all: 3, delivery: 2, mail: 1 });

    const deliveryData = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?view=inbox&category=delivery'))).json();
    expect(deliveryData.total).toBe(2);
    expect(deliveryData.tasks.every((t: { category: string }) => t.category === 'delivery')).toBe(true);

    const mailData = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?view=inbox&category=mail'))).json();
    expect(mailData.total).toBe(1);
    expect(mailData.tasks[0].mailEmailId).toBe(88);

    const sysData = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?view=system&q=timeout'))).json();
    expect(sysData.total).toBe(1);
    expect(sysData.tasks[0]).toMatchObject({ id: sysTask.id, category: 'system' });

    // `q` must never probe redacted payload or redacted lastError fields.
    const secretPayloadSearch = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?q=secret-receivable-xyz'))).json();
    expect(secretPayloadSearch.total).toBe(0);
    const secretSupplierSearch = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?q=secret@supplier.test'))).json();
    expect(secretSupplierSearch.total).toBe(0);
    const secretErrorSearch = await (await tasksGet(new NextRequest('http://localhost/api/admin/tasks?q=secret-provider-error-xyz'))).json();
    expect(secretErrorSearch.total).toBe(0);
  });

  it('access GET validates unknown view=bogus, handles take=NaN safely, and paginates/searches audit logs', async () => {
    const badView = await accessGet(new NextRequest('http://localhost/api/admin/access?view=bogus'));
    expect(badView.status).toBe(400);

    await writeAuditLog({
      actorId: 'admin_test_id',
      actorEmail: 'admin@test.com',
      action: 'pricing.batch_adjust',
      resource: 'pricing',
      targetType: 'Product',
      targetId: 'sku_1',
      reason: 'synthetic price review',
    });
    await writeAuditLog({
      actorId: 'admin_test_id',
      actorEmail: 'admin@test.com',
      action: 'notification.delete',
      resource: 'content',
      targetType: 'Notification',
      targetId: 'notif_1',
      reason: 'cleanup',
    });

    const nanTakeRes = await accessGet(new NextRequest('http://localhost/api/admin/access?view=audit&take=NaN'));
    expect(nanTakeRes.status).toBe(200);
    const nanData = await nanTakeRes.json();
    expect(nanData.total).toBe(2);

    const searchedRes = await accessGet(new NextRequest('http://localhost/api/admin/access?view=audit&q=synthetic&page=1&pageSize=1'));
    expect(searchedRes.status).toBe(200);
    const searched = await searchedRes.json();
    expect(searched.total).toBe(1);
    expect(searched.pageCount).toBe(1);
    expect(searched.logs[0].action).toBe('pricing.batch_adjust');
  });

  it('site-analytics skips unpermitted queries and returns independent finance/inquiries insight slices', async () => {
    const orderGroupBy = vi.spyOn(prisma.order, 'groupBy');
    const emptyAnalytics = await readSiteAnalytics(analyticsSections(['admin.access']), new Date('2031-04-30T10:00:00Z'));
    expect(orderGroupBy).not.toHaveBeenCalled();
    expect(emptyAnalytics.insights).toEqual({});
    expect(emptyAnalytics.todo.orders).toBeUndefined();

    const financeAndInquiries = await readSiteAnalytics(
      analyticsSections(['finance.read', 'inquiries.read']),
      new Date('2031-04-30T10:00:00Z'),
    );
    expect(orderGroupBy).not.toHaveBeenCalled();
    expect(financeAndInquiries.insights.revenueWeek).toBeUndefined();
    expect(financeAndInquiries.insights.orderStatus).toBeUndefined();
    expect(Array.isArray(financeAndInquiries.insights.paymentMethod)).toBe(true);
    expect(Array.isArray(financeAndInquiries.insights.receivableAging)).toBe(true);
    expect(financeAndInquiries.insights.inquiryFunnel).toBeDefined();
  });
});
