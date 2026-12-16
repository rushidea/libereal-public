import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminDiscountsPage from '@/app/admin/discounts/page';

const mfa = vi.hoisted(() => ({
  begin: vi.fn<(action: (grantToken: string) => Promise<void>) => Promise<void>>(async () => {}),
}));
vi.mock('@/components/admin/AdminMfaStepUpDialog', () => ({
  isAdminMfaStepUpResponse: (status: number, error: unknown) => (
    status === 403 && (error === 'Admin MFA required' || error === 'Admin authenticator policy required')
  ),
  useAdminMfaStepUp: () => ({ begin: mfa.begin, dialog: null }),
}));

const sampleTemplates = [
  { id: 'tpl-1', name: 'VIP 实验室', discountRate: 0.85, brandDiscounts: '{"Abcam":0.7}', description: '核心客户模板' },
  { id: 'tpl-2', name: '常规客户', discountRate: 0.95, brandDiscounts: '', description: '默认 95 折' },
];

describe('AdminDiscountsPage workbench', () => {
  beforeEach(() => {
    mfa.begin.mockReset();
    mfa.begin.mockResolvedValue(undefined);
    vi.stubGlobal('confirm', vi.fn(() => {
      throw new Error('native confirm must not be called');
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders stat cards/filters, saves blank discountRate as null, and deletes via AdminConfirmDialog with MFA replay', async () => {
    let deleteAttempt = 0;
    const requests: Array<{ url: string; method: string; headers?: Record<string, string>; body?: string }> = [];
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
      if (url.endsWith('/api/admin/discount-templates/brands')) {
        return Response.json({ brands: ['Abcam', 'CST'] });
      }
      if (url.endsWith('/api/admin/discount-templates') && method === 'GET') {
        return Response.json(sampleTemplates);
      }
      if (url.endsWith('/api/admin/discount-templates/tpl-2') && method === 'PUT') {
        return Response.json({ success: true, unmappedBrands: [] });
      }
      if (url.endsWith('/api/admin/discount-templates/tpl-2') && method === 'DELETE') {
        deleteAttempt += 1;
        if (deleteAttempt === 1) {
          return Response.json({ error: 'Admin MFA required' }, { status: 403 });
        }
        return Response.json({ success: true });
      }
      return Response.json({});
    }));

    render(<AdminDiscountsPage />);
    expect(await screen.findByText('VIP 实验室')).toBeInTheDocument();
    expect(screen.getByText('常规客户')).toBeInTheDocument();

    // Stat card filtering
    fireEvent.click(screen.getByRole('button', { name: /含品牌覆盖/ }));
    expect(screen.getByText('VIP 实验室')).toBeInTheDocument();
    expect(screen.queryByText('常规客户')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /含品牌覆盖/ }));
    expect(screen.getByText('常规客户')).toBeInTheDocument();

    // Edit tpl-2 in AdminDrawer and clear unified discountRate
    fireEvent.click(screen.getByRole('button', { name: '编辑模板 常规客户' }));
    const rateInput = await screen.findByLabelText('统一折扣率');
    fireEvent.change(rateInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '保存模板' }));

    await waitFor(() => {
      const putCall = requests.find((r) => r.method === 'PUT');
      expect(putCall).toBeTruthy();
      expect(JSON.parse(putCall!.body!)).toMatchObject({ id: 'tpl-2', discountRate: null });
    });

    // Delete via AdminConfirmDialog + MFA replay
    fireEvent.click(screen.getByRole('button', { name: '删除模板 常规客户' }));
    await screen.findByText('确定删除折扣模板？');
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(mfa.begin).toHaveBeenCalledTimes(1));
    await act(async () => {
      await mfa.begin.mock.calls[0][0]('grant-del-1');
    });

    await waitFor(() => {
      const delCalls = requests.filter((r) => r.method === 'DELETE');
      expect(delCalls).toHaveLength(2);
      expect(delCalls[1].headers?.['X-Step-Up-Token']).toBe('grant-del-1');
    });
    await screen.findByText('已删除模板「常规客户」');
  });

  it('hides write actions in read-only mode (pricing.read without pricing.write)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read'] });
      if (url.endsWith('/brands')) return Response.json({ brands: [] });
      if (url.endsWith('/discount-templates')) return Response.json(sampleTemplates);
      return Response.json({});
    }));

    render(<AdminDiscountsPage />);
    expect(await screen.findByText('VIP 实验室')).toBeInTheDocument();
    expect(screen.getByText(/定价只读权限/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新建模板' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑模板 VIP 实验室' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除模板 VIP 实验室' })).not.toBeInTheDocument();
  });
});
