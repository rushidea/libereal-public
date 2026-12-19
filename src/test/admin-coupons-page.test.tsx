import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminCouponsPage from '@/app/admin/coupons/page';

const mfa = vi.hoisted(() => ({
  begin: vi.fn<(action: (grantToken: string) => Promise<void>) => Promise<void>>(async () => {}),
}));
vi.mock('@/components/admin/AdminMfaStepUpDialog', () => ({
  isAdminMfaStepUpResponse: (status: number, error: unknown) => (
    status === 403 && (error === 'Admin MFA required' || error === 'Admin authenticator policy required')
  ),
  useAdminMfaStepUp: () => ({ begin: mfa.begin, dialog: null }),
}));

const sampleCoupons = [
  {
    id: 'cp-pending', name: '立减 50 无门槛', type: 'unrestricted', threshold: 0, discount: 50,
    approvalStatus: 'pending', description: '待审批无门槛券', maxUses: 10,
    scopeType: 'all', scopeTargets: '[]', _count: { instances: 0 },
  },
  {
    id: 'cp-active', name: '满 200 减 20', type: 'threshold', threshold: 200, discount: 20,
    approvalStatus: 'auto', description: '全站满减', maxUses: 100,
    scopeType: 'all', scopeTargets: '[]', _count: { instances: 3 },
  },
];

describe('AdminCouponsPage workbench', () => {
  beforeEach(() => {
    mfa.begin.mockReset();
    mfa.begin.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('supports Chinese status badges, approval confirmation, coupon issuance drawer, and MFA replay', async () => {
    const requests: Array<{ url: string; method: string; body?: string; headers?: Record<string, string> }> = [];
    let issueCalls = 0;
    let deleteCalls = 0;
    let currentCoupons = [...sampleCoupons];

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
        headers: init?.headers as Record<string, string> | undefined,
      });
      if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read', 'pricing.write'] });
      if (url.endsWith('/discount-templates/brands')) return Response.json({ brands: ['Abcam'] });
      if (url.endsWith('/api/admin/coupons') && method === 'GET') return Response.json(currentCoupons);
      if (url.endsWith('/api/admin/coupons/cp-pending') && method === 'PATCH') {
        return Response.json({ success: true, message: '券模板已授权' });
      }
      if (url.endsWith('/api/admin/coupons/cp-pending') && method === 'DELETE') {
        deleteCalls += 1;
        if (deleteCalls === 1) return Response.json({ error: 'Admin MFA required' }, { status: 403 });
        currentCoupons = currentCoupons.filter((c) => c.id !== 'cp-pending');
        return Response.json({ success: true, id: 'cp-pending', message: '券模板已删除' });
      }
      if (url.endsWith('/api/admin/coupons') && method === 'POST') {
        issueCalls += 1;
        if (issueCalls === 1) return Response.json({ error: 'Admin MFA required' }, { status: 403 });
        return Response.json({ success: true, issued: 2, codes: ['CODE1111AAAA', 'CODE2222BBBB'], message: '已发放 2 张券' });
      }
      return Response.json({});
    }));

    render(<AdminCouponsPage />);
    expect((await screen.findAllByText('立减 50 无门槛')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('待二次授权').length).toBeGreaterThan(0);
    expect(screen.getAllByText('自动生效').length).toBeGreaterThan(0);

    // Approve unrestricted coupon via AdminConfirmDialog
    fireEvent.click(screen.getAllByRole('button', { name: '授权通过' })[0]);
    await screen.findByText('确认授权启用无门槛券？');
    fireEvent.click(screen.getByRole('button', { name: '确认授权' }));

    await waitFor(() => {
      const patchCall = requests.find((r) => r.url.endsWith('/cp-pending'));
      expect(patchCall).toBeTruthy();
      expect(JSON.parse(patchCall!.body!)).toMatchObject({ action: 'approve' });
    });

    // Issue coupon from active coupon row via AdminDrawer + MFA replay
    fireEvent.click(screen.getAllByRole('button', { name: '发券' })[0]);
    await screen.findByText(/发放优惠券 · 满 200 减 20/);
    fireEvent.change(screen.getByLabelText('发放张数（1 ~ 100）'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '确认发放' }));

    await waitFor(() => expect(mfa.begin).toHaveBeenCalledTimes(1));
    await act(async () => {
      await mfa.begin.mock.calls[0][0]('grant-issue-1');
    });

    await screen.findByText('CODE1111AAAA');
    expect(screen.getByText('CODE2222BBBB')).toBeInTheDocument();
    const postCalls = requests.filter((r) => r.url.endsWith('/api/admin/coupons') && r.method === 'POST');
    expect(postCalls).toHaveLength(2);
    expect(postCalls[1].headers?.['X-Step-Up-Token']).toBe('grant-issue-1');

    // Delete unredeemed coupon template via confirmation dialog + MFA replay
    fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]);
    await screen.findByText('确认删除券模板？');
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => expect(mfa.begin).toHaveBeenCalledTimes(2));
    await act(async () => {
      await mfa.begin.mock.calls[1][0]('grant-delete-1');
    });

    await screen.findByText('券模板已删除');
    await waitFor(() => expect(screen.queryByText('立减 50 无门槛')).not.toBeInTheDocument());
    const delCalls = requests.filter((r) => r.url.endsWith('/api/admin/coupons/cp-pending') && r.method === 'DELETE');
    expect(delCalls).toHaveLength(2);
    expect(delCalls[1].headers?.['X-Step-Up-Token']).toBe('grant-delete-1');
  });

  it('hides write form actions and row buttons when read-only (pricing.read only)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read'] });
      if (url.endsWith('/brands')) return Response.json({ brands: [] });
      if (url.endsWith('/api/admin/coupons')) return Response.json(sampleCoupons);
      return Response.json({});
    }));

    render(<AdminCouponsPage />);
    expect((await screen.findAllByText('立减 50 无门槛')).length).toBeGreaterThan(0);
    expect(screen.getByText(/定价只读权限/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '创建券模板' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ 新建券模板' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '授权通过' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '发券' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除' })).not.toBeInTheDocument();
  });
});
