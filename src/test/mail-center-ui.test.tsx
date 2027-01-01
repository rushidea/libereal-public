import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import AdminMailCenter from '@/components/admin/AdminMailCenter';

let mockPermissions: string[] = [];

vi.mock('@/components/admin/workbench/AdminAccessContext', async () => {
  const actual = await vi.importActual<typeof import('@/components/admin/workbench/AdminAccessContext')>(
    '@/components/admin/workbench/AdminAccessContext',
  );
  return {
    ...actual,
    useAdminAccess: () => ({
      permissions: new Set(mockPermissions),
      permissionList: mockPermissions,
      roles: [],
      mfaPolicy: null,
      mfaRequired: false,
      isSuperAdmin: mockPermissions.includes('audit.read') && mockPermissions.includes('inquiries.read'),
      loading: false,
      loaded: true,
      ok: true,
      error: '',
      can: (permission: string) => mockPermissions.includes(permission),
      canAny: (list: ReadonlyArray<string>) => list.some((p) => mockPermissions.includes(p)),
      reload: vi.fn(async () => {}),
    }),
  };
});

afterEach(() => {
  cleanup();
  mockPermissions = [];
  vi.unstubAllGlobals();
});

function createFetchMock() {
  const letterSummary = {
    id: 'ltr-mc-1',
    templateId: 'tpl-1',
    templateRevision: 1,
    businessReference: 'INQ-MC-1',
    status: 'accepted',
    origin: 'worker',
    createdBy: 'admin_1',
    approvedBy: 'admin_1',
    approvedAt: '2031-04-30T10:00:00.000Z',
    createdAt: '2031-04-30T10:00:00.000Z',
    updatedAt: '2031-04-30T10:02:00.000Z',
    recipientEmail: 'vendor@example.test',
    contactCompany: 'Vendor One',
    contactName: 'Wang',
    subject: '询价函：INQ-MC-1',
    linkedInquiryId: 'INQ-MC-1',
    linkedReviewId: 'rev-1',
    linkedBrand: 'SynthBrand',
    linkedCatalogNumber: 'SB-1',
    providerMessageId: 're_mc_123',
    resultError: null,
    webhookStatus: 'delivered',
    webhookUpdatedAt: '2031-04-30T10:03:00.000Z',
    webhookDetail: 'Delivered to vendor MX',
    isSuperseded: false,
  };

  const fullLetter = {
    id: 'ltr-mc-1',
    templateId: 'tpl-1',
    templateRevision: 1,
    businessReference: 'INQ-MC-1',
    snapshot: JSON.stringify({
      source: null,
      message: {
        from: 'order@example.test',
        replyTo: 'order@example.test',
        to: ['vendor@example.test'],
        subject: '询价函：INQ-MC-1',
        html: '<p>Letter Body</p>',
        text: 'Letter Body',
      },
    }),
    approvalHash: 'a'.repeat(64),
    deliveryKey: 'b'.repeat(64),
    status: 'accepted',
    origin: 'worker',
    createdBy: 'admin_1',
    approvedBy: 'admin_1',
    approvedAt: '2031-04-30T10:00:00.000Z',
    result: JSON.stringify({ ok: true, providerMessageId: 're_mc_123', deliveryState: 'accepted' }),
    createdAt: '2031-04-30T10:00:00.000Z',
    updatedAt: '2031-04-30T10:02:00.000Z',
  };

  const deliveryReceipt = {
    providerMessageId: 're_mc_123',
    status: 'accepted',
    webhookStatus: 'delivered',
    webhookUpdatedAt: '2031-04-30T10:03:00.000Z',
    webhookDetail: 'Delivered to vendor MX',
  };

  return vi.fn(async (url: string) => {
    if (url.includes('/api/admin/business-letter-templates')) {
      return Response.json({ templates: [], canManage: true, canSend: true, canReadLetters: true });
    }
    if (url.includes('/api/admin/business-letters/ltr-mc-1')) {
      return Response.json({ letter: fullLetter, deliveryReceipt });
    }
    if (url.includes('/api/admin/business-letters')) {
      return Response.json({
        letters: [letterSummary],
        total: 1,
        page: 1,
        pageSize: 20,
        pageCount: 1,
        counts: { all: 1, needsReview: 0, workerPending: 0, manualPending: 0, accepted: 1, superseded: 0, cancelled: 0 },
      });
    }
    if (url.includes('/api/admin/mail-logs')) {
      return Response.json({
        logs: [
          {
            id: 'log-mc-1',
            eventType: 'business_letter.dispatched',
            eventLabel: '商务信函外发',
            channel: 'business_letter',
            triggerMode: 'sync',
            provider: 'resend',
            status: 'accepted',
            deliveryState: 'accepted',
            fromAddress: 'order@example.test',
            recipients: ['vendor@example.test'],
            replyTo: 'order@example.test',
            subject: '询价函：INQ-MC-1',
            bodyPreview: 'Letter Body',
            isSensitive: false,
            targetType: 'BusinessLetterDraft',
            targetId: 'ltr-mc-1',
            taskId: null,
            actorId: 'admin_1',
            actorEmail: 'admin@example.test',
            idempotencyKey: 'business-letter-key',
            providerMessageId: 're_mc_123',
            httpStatus: 200,
            latencyMs: 120,
            errorMessage: null,
            metadata: null,
            webhookStatus: 'delivered',
            webhookUpdatedAt: '2031-04-30T10:03:00.000Z',
            webhookEventId: 'svix-1',
            webhookDetail: 'Delivered to vendor MX',
            createdAt: '2031-04-30T10:00:00.000Z',
          },
        ],
        total: 1,
        page: 1,
        limit: 30,
        pageCount: 1,
        counts: { all: 1, accepted: 1, failed: 0, skipped: 0, unknown: 0 },
        webhookCounts: { delivered: 1 },
        webhookConfigured: true,
        eventTypes: [{ value: 'business_letter.dispatched', label: '商务信函外发' }],
      });
    }
    return Response.json({});
  });
}

describe('AdminMailCenter', () => {
  it('shows dual mode switcher for super_admin, renders delivery receipt, and jumps cleanly to filtered mail trace logs', async () => {
    mockPermissions = ['admin.access', 'inquiries.read', 'content.read', 'audit.read'];
    const fetchMock = createFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminMailCenter defaultSection="letters" />);

    expect(screen.getByRole('navigation', { name: '邮件中心模块切换' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '商务信函' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: '全站发信追溯' })).toBeInTheDocument();

    expect(await screen.findByText('送达：已送达')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看详情' }));
    expect(await screen.findByText(/Delivered to vendor MX/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看全站发信轨迹' }));

    const logsTable = await screen.findByRole('region', { name: '系统邮件发送记录列表' });
    expect(await within(logsTable).findByText('商务信函外发')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '全站发信追溯' })).toHaveAttribute('aria-current', 'page');
    expect(fetchMock.mock.calls.some(([url]) => (
      String(url).includes('/api/admin/mail-logs')
      && String(url).includes('targetType=BusinessLetterDraft')
      && String(url).includes('targetId=ltr-mc-1')
    ))).toBe(true);
  });

  it('restricts order_admin to business letters without rendering trace switcher or calling mail-logs', async () => {
    mockPermissions = ['admin.access', 'inquiries.read'];
    const fetchMock = createFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminMailCenter defaultSection="letters" />);

    expect(screen.queryByRole('navigation', { name: '邮件中心模块切换' })).not.toBeInTheDocument();
    expect(await screen.findByText('送达：已送达')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看详情' }));
    expect(await screen.findByText(/Delivered to vendor MX/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看全站发信轨迹' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/admin/mail-logs'))).toBe(false);
  });

  it('restricts finance_staff to mail logs even when defaultSection is letters and never calls business-letters APIs', async () => {
    mockPermissions = ['admin.access', 'audit.read'];
    const fetchMock = createFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminMailCenter defaultSection="letters" />);

    expect(screen.queryByRole('navigation', { name: '邮件中心模块切换' })).not.toBeInTheDocument();
    const logsTable = await screen.findByRole('region', { name: '系统邮件发送记录列表' });
    expect(await within(logsTable).findByText('商务信函外发')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/admin/business-letters'))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/admin/business-letter-templates'))).toBe(false);
  });
});
