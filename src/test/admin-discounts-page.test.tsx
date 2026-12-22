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

  it('shows 成本折扣 column, separates sub-brands, checks unified rate only on uncovered brands, and requires hold-to-confirm when below cost', async () => {
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      if (url.includes('/api/admin/access')) {
        return Response.json({ permissions: ['pricing.read', 'pricing.write'] });
      }
      if (url.endsWith('/api/admin/discount-templates/brands')) {
        return Response.json({
          brands: ['Abcam', 'Thermo Fisher', 'Thermo Fisher > Fisher BioReagents', 'Thermo Fisher > Invitrogen'],
          brandCostDiscounts: {
            Abcam: {
              regularCostRate: 0.52,
              minCostRate: 0.52,
              maxCostRate: 0.68,
              aboveRegularCount: 2,
              pricedSkuCount: 5,
              basis: 'originalPrice',
              source: 'catalog_regular',
            },
            'Thermo Fisher > Fisher BioReagents': {
              regularCostRate: 0.55,
              minCostRate: 0.55,
              maxCostRate: 0.55,
              aboveRegularCount: 0,
              pricedSkuCount: 2,
              basis: 'originalPrice',
              source: 'agreement',
              supplierName: '示例优供',
            },
          },
        });
      }
      if (url.endsWith('/api/admin/discount-templates') && method === 'GET') {
        return Response.json([
          { id: 'tpl-1', name: 'VIP 实验室', discountRate: 0.85, brandDiscounts: '{}', description: '核心客户模板' },
        ]);
      }
      if (url.endsWith('/api/admin/discount-templates/tpl-1') && method === 'PUT') {
        return Response.json({ success: true, unmappedBrands: [] });
      }
      return Response.json({});
    }));

    render(<AdminDiscountsPage />);
    expect(await screen.findByText('VIP 实验室')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '编辑模板 VIP 实验室' }));

    // Column header and regular cost discount values + outlier hint
    expect(await screen.findByRole('columnheader', { name: '成本折扣' })).toBeInTheDocument();
    expect(screen.getByText('0.52（5.2折）')).toBeInTheDocument();
    expect(screen.getByText('另有 2 款偏高（最高 0.68）')).toBeInTheDocument();
    expect(screen.getByText('0.55（5.5折）')).toBeInTheDocument();
    expect(screen.getByText('协议')).toBeInTheDocument();

    // Parent brand with sub-brands must be disabled
    expect(screen.getByLabelText('Thermo Fisher 折扣率（请按子品牌设置）')).toBeDisabled();

    // Enter below-cost rate for Abcam -> switches save button to HoldToConfirm
    const abcamInput = screen.getByLabelText('Abcam 折扣率');
    fireEvent.change(abcamInput, { target: { value: '0.5' } });
    expect(abcamInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('低于成本 0.52')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存模板' })).not.toBeInTheDocument();

    const holdBtn = screen.getByRole('button', { name: /长按保存（低于成本）/ });
    // Plain click does not submit
    fireEvent.click(holdBtn);
    expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(0);

    // Fix Abcam back to safe rate (above regular 0.52 even if below outlier 0.68) -> normal save button returns
    fireEvent.change(abcamInput, { target: { value: '0.6' } });
    expect(screen.getByRole('button', { name: '保存模板' })).toBeInTheDocument();

    // Lower unified rate to 0.50: Abcam is already covered (0.6), only Fisher BioReagents (0.55) is uncovered
    const unifiedInput = screen.getByLabelText('统一折扣率');
    fireEvent.change(unifiedInput, { target: { value: '0.5' } });
    expect(screen.getByText(/统一折扣率低于 1 个未单独配置品牌\/子品牌的成本折扣/)).toBeInTheDocument();
    expect(screen.getByText(/Thermo Fisher > Fisher BioReagents（成本 0.55）/)).toBeInTheDocument();

    // Explicitly cover Fisher BioReagents with safe rate -> risk clears and normal save returns
    const fisherInput = screen.getByLabelText('Thermo Fisher > Fisher BioReagents 折扣率');
    fireEvent.change(fisherInput, { target: { value: '0.6' } });
    expect(screen.getByRole('button', { name: '保存模板' })).toBeInTheDocument();
  });
});
