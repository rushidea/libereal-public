import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminOrganizationsPage from '@/app/admin/organizations/page';
import { ADMIN_TODO_REFRESH_EVENT } from '@/lib/admin-inquiry-todo';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pendingOrgs = [
  {
    id: 'org-pending-1',
    name: '合成科研实验室',
    status: 'pending',
    createdAt: '2026-12-10T08:00:00.000Z',
    owner: { email: 'lead1@example.test', name: '张研究员' },
    memberCount: 3,
    pendingName: null,
  },
  {
    id: 'org-reapproval-2',
    name: '细胞平台中心',
    status: 'pending_reapproval',
    createdAt: '2026-12-11T09:30:00.000Z',
    owner: { email: 'lead2@example.test', name: '李教授' },
    memberCount: 5,
    pendingName: '细胞工程中心',
  },
];

const grants = [
  {
    userId: 'user-grant-1',
    email: 'grant@example.test',
    name: '授权用户',
    grantedAt: '2026-12-01T08:00:00.000Z',
    grantedBy: { id: 'admin-1', email: 'admin@example.test', name: '平台管理员' },
  },
];

describe('AdminOrganizationsPage', () => {
  it('filters by stat cards/search and enforces confirm dialog + todo refresh on review & revoke', async () => {
    const requests: Array<{ url: string; method: string; body?: unknown }> = [];
    let currentOrgs = [...pendingOrgs];
    let currentGrants = [...grants];

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ url, method, body });

      if (url === '/api/admin/organizations' && method === 'GET') {
        return Response.json({
          organizations: currentOrgs,
          organizationCreationGrants: currentGrants,
          organizationCreationCandidates: [],
          canManageOrganizationCreation: true,
        });
      }
      if (url === '/api/admin/organizations/org-reapproval-2' && method === 'PATCH') {
        currentOrgs = currentOrgs.filter((org) => org.id !== 'org-reapproval-2');
        return Response.json({ organization: { organizationId: 'org-reapproval-2', status: 'active' } });
      }
      if (url === '/api/admin/organizations' && method === 'PATCH') {
        if (body?.allowed === false) {
          currentGrants = currentGrants.filter((g) => g.userId !== body.userId);
        }
        return Response.json({ userId: body?.userId, allowed: body?.allowed });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    }));

    const refreshListener = vi.fn();
    window.addEventListener(ADMIN_TODO_REFRESH_EVENT, refreshListener);

    try {
      const { container } = render(<AdminOrganizationsPage />);
      expect((await screen.findAllByText('合成科研实验室')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('细胞平台中心').length).toBeGreaterThan(0);

      // Ensure no legacy hardcoded light utility classes leaked into DOM
      expect(container.innerHTML).not.toMatch(/\b(bg-white|bg-brand-100|bg-amber-100|bg-red-50|text-red-700|text-amber-800|bg-brand-600)\b/);

      // Filter via stat card
      const statsGroup = screen.getByRole('group', { name: '组织审核状态统计' });
      fireEvent.click(within(statsGroup).getByRole('button', { name: /资料待复核/ }));
      expect(screen.queryByText('合成科研实验室')).not.toBeInTheDocument();
      expect(screen.getAllByText('细胞平台中心').length).toBeGreaterThan(0);

      // Clear stat filter by clicking again, then search by pendingName
      fireEvent.click(within(statsGroup).getByRole('button', { name: /资料待复核/ }));
      expect(screen.getAllByText('合成科研实验室').length).toBeGreaterThan(0);

      fireEvent.change(screen.getByLabelText('搜索待审核组织'), { target: { value: '细胞工程中心' } });
      await waitFor(() => {
        expect(screen.queryByText('合成科研实验室')).not.toBeInTheDocument();
      });
      expect(screen.getAllByText('细胞平台中心').length).toBeGreaterThan(0);

      // Clicking reject must open confirm dialog before sending PATCH
      fireEvent.click(screen.getAllByRole('button', { name: '拒绝修改' })[0]);
      const rejectDialog = await screen.findByRole('dialog', { name: '确认拒绝组织名称变更' });
      expect(within(rejectDialog).getByText(/细胞平台中心/)).toBeInTheDocument();
      expect(requests.filter((entry) => entry.method === 'PATCH')).toHaveLength(0);

      fireEvent.click(within(rejectDialog).getByRole('button', { name: '取消' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      // Confirm reject -> dispatches PATCH + ADMIN_TODO_REFRESH_EVENT
      fireEvent.click(screen.getAllByRole('button', { name: '拒绝修改' })[0]);
      const confirmDialog = await screen.findByRole('dialog', { name: '确认拒绝组织名称变更' });
      await act(async () => {
        fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认拒绝修改' }));
      });

      await waitFor(() => expect(screen.queryByText('细胞平台中心')).not.toBeInTheDocument());
      expect(refreshListener).toHaveBeenCalledTimes(1);
      expect(requests.some((entry) => entry.url === '/api/admin/organizations/org-reapproval-2' && entry.method === 'PATCH')).toBe(true);

      // Switch to creation grants tab & revoke grant through AdminConfirmDialog
      fireEvent.click(screen.getByRole('tab', { name: /创建权限授权/ }));
      expect(await screen.findByText('授权用户 · grant@example.test')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '撤销授权' }));
      const revokeDialog = await screen.findByRole('dialog', { name: '确认撤销组织创建授权' });
      await act(async () => {
        fireEvent.click(within(revokeDialog).getByRole('button', { name: '确认撤销' }));
      });
      await waitFor(() => expect(screen.queryByText('授权用户 · grant@example.test')).not.toBeInTheDocument());
    } finally {
      window.removeEventListener(ADMIN_TODO_REFRESH_EVENT, refreshListener);
    }
  });

  it('hides write actions for read-only reviewers without organizations.write permission', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      organizations: [pendingOrgs[0]],
      organizationCreationGrants: [],
      organizationCreationCandidates: [],
      canManageOrganizationCreation: false,
    })));

    render(<AdminOrganizationsPage />);
    expect((await screen.findAllByText('合成科研实验室')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('仅查看权限').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '通过' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '拒绝' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('搜索组织创建授权账号')).not.toBeInTheDocument();
  });
});
