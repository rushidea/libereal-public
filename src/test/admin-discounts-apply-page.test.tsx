import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AdminDiscountsApplyPage from '@/app/admin/discounts/apply/page';

const mfa = vi.hoisted(() => ({
  begin: vi.fn<(action: (grantToken: string) => Promise<void>) => Promise<void>>(async () => {}),
}));
vi.mock('@/components/admin/AdminMfaStepUpDialog', () => ({
  isAdminMfaStepUpResponse: (status: number, error: unknown) => (
    status === 403 && (error === 'Admin MFA required' || error === 'Admin authenticator policy required')
  ),
  useAdminMfaStepUp: () => ({ begin: mfa.begin, dialog: null }),
}));

describe('AdminDiscountsApplyPage workbench', () => {
  beforeEach(() => {
    mfa.begin.mockReset();
    mfa.begin.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('preserves cross-page selection, detects existing conflicts, and replays MFA on apply', async () => {
    const requests: Array<{ url: string; method: string; headers?: Record<string, string>; body?: string }> = [];
    let applyCount = 0;

    const page1Users = [
      {
        id: 'u-1', name: '张老师', email: 'u1@tsinghua.edu.cn', role: 'customer',
        institution: '清华大学', department: '化学系', tier: 'tier-3', points: 500,
        discountRate: 0.9, brandDiscounts: '{"Abcam":0.85}', sourceTemplateId: 'tpl-old',
      },
    ];
    const page2Users = [
      {
        id: 'u-2', name: '李老师', email: 'u2@pku.edu.cn', role: 'customer',
        institution: '北京大学', department: '生命学院', tier: 'standard', points: 100,
        discountRate: null, brandDiscounts: null, sourceTemplateId: null,
      },
    ];

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({
        url,
        method,
        headers: init?.headers as Record<string, string> | undefined,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      if (url.includes('/api/admin/access')) {
        return Response.json({ permissions: ['pricing.read', 'pricing.write'] });
      }
      if (url.endsWith('/api/admin/discount-templates')) {
        return Response.json([
          { id: 'tpl-new', name: '新版 VIP 模板', discountRate: 0.8, brandDiscounts: '{"Abcam":0.75}', description: null },
          { id: 'tpl-old', name: '旧版实验模板', discountRate: 0.9, brandDiscounts: '', description: null },
        ]);
      }
      if (url.includes('/api/admin/users/filter')) {
        const sp = new URL(url, 'http://localhost').searchParams;
        expect(sp.get('customersOnly')).toBe('1');
        const offset = Number(sp.get('offset') ?? '0');
        return Response.json({
          total: 51,
          users: offset >= 50 ? page2Users : page1Users,
          facets: { institutions: ['清华大学', '北京大学'], departments: ['化学系'], tiers: ['standard', 'tier-3'] },
        });
      }
      if (url.endsWith('/api/admin/discount-templates/apply') && method === 'POST') {
        applyCount += 1;
        if (applyCount === 1) {
          return Response.json({ error: 'Admin MFA required' }, { status: 403 });
        }
        return Response.json({ success: true, appliedCount: 2 });
      }
      return Response.json({});
    }));

    render(<AdminDiscountsApplyPage />);
    expect(await screen.findByText('张老师')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '批量应用客户表格，可横向滚动' })).getByText('旧版实验模板')).toBeInTheDocument();
    expect(screen.getByText('9折')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'tier-3' })).toBeInTheDocument();

    // Select page 1 customer
    fireEvent.click(screen.getByLabelText('选择客户 张老师'));
    // Go to page 2 and select page 2 customer
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(await screen.findByText('李老师')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('选择客户 李老师'));

    // Apply button shows cross-page total = 2
    fireEvent.click(screen.getByRole('button', { name: '应用模板到 2 位客户' }));

    // Confirm dialog reflects conflict on u-1 across pages
    await screen.findByText('确认批量应用折扣模板');
    expect(screen.getByText(/品牌折扣数值冲突/)).toBeInTheDocument();
    expect(screen.getByText(/已设置个人统一折扣率/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认覆盖应用' }));
    await waitFor(() => expect(mfa.begin).toHaveBeenCalledTimes(1));
    await act(async () => {
      await mfa.begin.mock.calls[0][0]('grant-apply-1');
    });

    await waitFor(() => {
      const applyCalls = requests.filter((r) => r.url.endsWith('/apply'));
      expect(applyCalls).toHaveLength(2);
      expect(JSON.parse(applyCalls[1].body!)).toMatchObject({
        templateId: 'tpl-new',
        userIds: ['u-1', 'u-2'],
        stepUpToken: 'grant-apply-1',
      });
      expect(applyCalls[1].headers?.['X-Step-Up-Token']).toBe('grant-apply-1');
    });
    await screen.findByText('已为 2 位客户应用模板「新版 VIP 模板」');
  });

  it('disables batch apply when user only has pricing.read permission', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read'] });
      if (url.endsWith('/discount-templates')) return Response.json([{ id: 'tpl-1', name: 'VIP', discountRate: 0.8, brandDiscounts: '' }]);
      if (url.includes('/users/filter')) {
        return Response.json({
          total: 1,
          users: [{ id: 'u-1', name: '王同学', email: 'w@test.com', role: 'customer', tier: 'standard', points: 10, discountRate: null, brandDiscounts: null, sourceTemplateId: null }],
          facets: { institutions: [], departments: [], tiers: ['standard'] },
        });
      }
      return Response.json({});
    }));

    render(<AdminDiscountsApplyPage />);
    expect(await screen.findByText(/缺少定价写入权限/)).toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText('选择客户 王同学'));
    expect(screen.getByRole('button', { name: '应用模板到 1 位客户' })).toBeDisabled();
  });
});
