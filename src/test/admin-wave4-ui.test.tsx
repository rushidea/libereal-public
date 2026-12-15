import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AdminAccessProvider } from '@/components/admin/workbench';

const { pathnameMock } = vi.hoisted(() => ({
  pathnameMock: vi.fn(() => '/admin/orders/ord-1'),
}));

vi.mock('next/navigation', () => ({
  usePathname: pathnameMock,
}));

vi.mock('@/app/admin/tasks/AiOpsPanel', () => ({
  default: () => <div data-testid="ai-ops-panel-stub" />,
}));

import AdminSidebar from '@/components/admin/AdminSidebar';
import AdminTasksPage from '@/app/admin/tasks/page';
import AdminNotificationsManager from '@/components/admin/AdminNotificationsManager';
import AdminCommunityPage from '@/app/admin/community/page';
import AdminPage from '@/app/admin/page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Wave 4 Admin UI foundation and pages', () => {
  it('AdminSidebar preserves after-sales alternativePermissions and avoids double-highlighting /admin/orders on /admin/orders/new', async () => {
    pathnameMock.mockReturnValue('/admin/orders/new');
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/api/admin/access')) {
        return Response.json({
          permissions: ['admin.access', 'orders.read', 'orders.write', 'finance.read'],
          roles: [],
          mfaPolicy: { required: false, satisfied: true },
        });
      }
      if (url.includes('/api/admin/analytics')) {
        return Response.json({ todo: {} });
      }
      return Response.json({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AdminAccessProvider>
        <AdminSidebar />
      </AdminAccessProvider>,
    );

    expect(await screen.findByRole('link', { name: '订单售后' })).toBeInTheDocument();
    const newOrderLinks = screen.getAllByRole('link', { name: '代客下单' });
    expect(newOrderLinks[0].className).toContain('bg-[var(--surface-active)]!');
    expect(newOrderLinks[0].className).not.toContain('bg-brand-50');
    const ordersLinks = screen.getAllByRole('link', { name: '活跃订单' });
    expect(ordersLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of ordersLinks) {
      expect(link.className).not.toContain('bg-[var(--surface-active)]!');
    }
  });

  it('AdminTasksPage gates write buttons and opens AdminConfirmDialog without window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/admin/access')) {
          return Response.json({
            permissions: ['admin.access', 'tasks.read', 'tasks.manage', 'inquiries.write'],
            roles: [],
            mfaPolicy: { required: false, satisfied: true },
          });
        }
        return Response.json({
          tasks: [
            {
              id: 'task-mail-1',
              type: 'inquiry.supplier_mail_headers',
              status: 'awaiting_human',
              priority: 0,
              attempts: 1,
              maxAttempts: 3,
              runAt: '2031-04-30T10:00:00.000Z',
              createdAt: '2031-04-30T10:00:00.000Z',
              mailReviewVersion: 'v1',
              canRetry: true,
            },
          ],
          total: 1,
          page: 1,
          pageCount: 1,
          counts: { awaiting_human: 1 },
          types: ['inquiry.supplier_mail_headers'],
        });
      }),
    );

    render(
      <AdminAccessProvider>
        <AdminTasksPage />
      </AdminAccessProvider>,
    );

    expect(screen.getByTestId('ai-ops-panel-stub')).toBeInTheDocument();
    const ackBtn = await screen.findByRole('button', { name: '结束邮件核对' });
    fireEvent.click(ackBtn);
    expect(await screen.findByRole('dialog')).toHaveTextContent('确认结束邮件核对？');
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('Notifications shows read-only notice when missing content.write and Community opens confirm dialog on action', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/admin/access')) {
          return Response.json({
            permissions: ['admin.access', 'content.read'],
            roles: [],
            mfaPolicy: null,
          });
        }
        return Response.json({
          notifications: [
            {
              id: 'n1',
              email: '__broadcast__@example.invalid',
              role: 'customer',
              type: 'public_announcement',
              title: '维护公告',
              content: '通知正文',
              scope: 'broadcast',
              requiresAck: false,
              createdByUserId: 'admin_test_id',
              deletedAt: null,
              createdAt: '2031-04-30T10:00:00.000Z',
              isRead: false,
            },
          ],
          total: 1,
        });
      }),
    );

    render(
      <AdminAccessProvider>
        <AdminNotificationsManager />
      </AdminAccessProvider>,
    );
    expect(await screen.findByText(/当前账号仅有内容只读权限/)).toBeInTheDocument();
    cleanup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/admin/access')) {
          return Response.json({
            permissions: ['admin.access', 'content.read', 'content.write'],
            roles: [],
            mfaPolicy: null,
          });
        }
        return Response.json({
          recipes: [
            {
              id: 'r1',
              userId: 'u1',
              type: 'protocol',
              name: 'Demo Protocol',
              description: 'Demo',
              content: { steps: ['Step 1'], tips: [] },
              status: 'pending',
              createdAt: '2031-04-30T10:00:00.000Z',
              updatedAt: '2031-04-30T10:00:00.000Z',
              userEmail: 'author@example.test',
            },
          ],
          total: 1,
        });
      }),
    );

    render(
      <AdminAccessProvider>
        <AdminCommunityPage />
      </AdminAccessProvider>,
    );
    const approveBtn = await screen.findByRole('button', { name: '批准' });
    fireEvent.click(approveBtn);
    expect(await screen.findByRole('dialog')).toHaveTextContent('确认批准');
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('Overview renders finance and inquiry insight charts even without orders.read permission', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/admin/access')) {
          return Response.json({
            permissions: ['admin.access', 'finance.read', 'inquiries.read'],
            roles: [],
            mfaPolicy: null,
          });
        }
        return Response.json({
          todo: { inquiries: 2 },
          kpi: { pendingInquiries: 2 },
          insights: {
            paymentMethod: [{ method: 'alipay', label: '支付宝', amount: 1200, count: 1 }],
            inquiryFunnel: {
              inquiries: 5,
              quoted: 4,
              ordered: 2,
              completed: 1,
              quotedRate: 80,
              orderedRate: 50,
              completedRate: 50,
            },
            receivableAging: [{ key: 'current', label: '账期内', amount: 500, count: 1 }],
            receivableAgingTotal: 500,
          },
          generatedAt: '2031-04-30T10:00:00.000Z',
        });
      }),
    );

    render(
      <AdminAccessProvider>
        <AdminPage />
      </AdminAccessProvider>,
    );

    expect(await screen.findByText('数据洞察')).toBeInTheDocument();
    expect(screen.getByText('支付方式分布（近 90 天）')).toBeInTheDocument();
    expect(screen.getByText('询价转化漏斗（近 30 天）')).toBeInTheDocument();
    expect(screen.getByText('待收款账期分布')).toBeInTheDocument();
    expect(screen.queryByText('近 30 天营业额 / 订单数')).not.toBeInTheDocument();
  });
});
