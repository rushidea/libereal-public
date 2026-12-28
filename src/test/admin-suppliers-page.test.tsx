import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminSuppliersPage from '@/app/admin/suppliers/page';

const nav = vi.hoisted(() => ({
  search: '',
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const mfa = vi.hoisted(() => ({
  begin: vi.fn<(action: (grantToken: string) => Promise<void>) => Promise<void>>(async () => {}),
}));
vi.mock('@/components/admin/AdminMfaStepUpDialog', () => ({
  isAdminMfaStepUpResponse: (status: number, error: unknown) => (
    status === 403 && (error === 'Admin MFA required' || error === 'Admin authenticator policy required')
  ),
  useAdminMfaStepUp: () => ({ begin: mfa.begin, dialog: null }),
}));

const baseSuppliers = [
  {
    id: 'sup-a',
    name: '优供A生物',
    code: 'SA-01',
    supplierType: 'authorized_agent',
    status: 'active',
    region: '上海',
    websiteUrl: 'https://sup-a.example.test',
    paymentTerms: '月结30天',
    notes: null,
    brandAgreements: [
      {
        id: 'ag-1',
        supplierId: 'sup-a',
        brandKey: 'Thermo Fisher > Fisher BioReagents',
        isPrimary: true,
        priorityOrder: 1,
        status: 'active',
        supplyScope: 'full',
        scopeNote: null,
        regularCostDiscountRate: 0.52,
        costTaxBasis: 'included',
        costVatRate: null,
        catalogVersion: '2026年度协议',
        catalogUrl: null,
        validFrom: null,
        validUntil: null,
        leadTimeNote: '现货1-2天',
        paymentTerms: null,
        notes: null,
      },
    ],
    contacts: [
      {
        id: 'ct-1',
        supplierId: 'sup-a',
        companyName: '优供A生物',
        contactName: '张经理',
        salutation: '',
        email: 'a@example.test',
        phone: '13800138000',
        qq: '',
        brandIds: ['brand-tf'],
        notes: '',
        sourceReference: '供应链维护',
        enabled: true,
        revision: 1,
      },
    ],
  },
];

const unlinkedContact = {
  id: 'ct-unlinked',
  supplierId: null,
  companyName: '待归档公司',
  contactName: '王专员',
  salutation: '',
  email: 'w@example.test',
  phone: '',
  qq: '',
  brandIds: [],
  notes: '',
  sourceReference: '自动寻源',
  enabled: false,
  revision: 1,
};

describe('AdminSuppliersPage workbench', () => {
  beforeEach(() => {
    nav.search = '';
    mfa.begin.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows guided empty state for ?brand=Abcam, preselects Abcam in drawer, and claims unlinked contacts', async () => {
    nav.search = 'brand=Abcam';
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url === '/api/admin/suppliers' && method === 'GET') {
        return Response.json({
          suppliers: baseSuppliers,
          unlinkedContacts: [unlinkedContact],
          availableBrands: ['Abcam', 'CST', 'Thermo Fisher > Fisher BioReagents'],
          parentBrands: ['Thermo Fisher'],
          stats: {
            totalSuppliers: 1,
            activeSuppliers: 1,
            coveredBrandCount: 1,
            primaryBrandCount: 1,
            unlinkedContactCount: 1,
          },
          permissions: { canReadCost: true, canWrite: true, canWriteCost: true },
        });
      }
      if (url.endsWith('/api/admin/suppliers/sup-a/contacts') && method === 'POST') {
        return Response.json({ success: true, contact: { ...unlinkedContact, supplierId: 'sup-a' } });
      }
      return Response.json({});
    }));

    render(<AdminSuppliersPage />);

    // Guided empty state for unconfigured brand from ?brand=Abcam
    expect(await screen.findByText(/暂未配置供应商协议/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新增供应商并绑定' })).toBeInTheDocument();

    // Claim unlinked contact
    fireEvent.click(screen.getByRole('button', { name: '一键归档' }));
    await waitFor(() => {
      const claimReq = requests.find((r) => r.method === 'POST' && r.url.endsWith('/sup-a/contacts'));
      expect(claimReq).toBeTruthy();
      expect(JSON.parse(claimReq!.body!)).toMatchObject({ action: 'claim', contactId: 'ct-unlinked' });
    });

    // Click "去供应商列表绑定" -> switches to supplier view and preserves Abcam preselection
    fireEvent.click(screen.getByRole('button', { name: '去供应商列表绑定' }));
    const manageButton = await screen.findByRole('button', { name: '管理' });
    fireEvent.click(manageButton);
    const abcamCheckbox = await screen.findByRole('checkbox', { name: 'Abcam' }) as HTMLInputElement;
    expect(abcamCheckbox.checked).toBe(true);
  });

  it('supports multi-select brand group selection and batch agreement POST', async () => {
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url === '/api/admin/suppliers' && method === 'GET') {
        return Response.json({
          suppliers: baseSuppliers,
          unlinkedContacts: [],
          availableBrands: [
            'Abcam',
            'CST',
            'Thermo Fisher > Fisher BioReagents',
            'Thermo Fisher > Gibco',
            'Thermo Fisher > Invitrogen',
          ],
          parentBrands: ['Thermo Fisher'],
          stats: {
            totalSuppliers: 1,
            activeSuppliers: 1,
            coveredBrandCount: 1,
            primaryBrandCount: 1,
            unlinkedContactCount: 0,
          },
          permissions: { canReadCost: true, canWrite: true, canWriteCost: true },
        });
      }
      if (url.endsWith('/api/admin/suppliers/sup-a/agreements') && method === 'POST') {
        return Response.json({
          success: true,
          agreements: [],
          createdCount: 2,
          skippedBrandKeys: [],
        });
      }
      return Response.json({});
    }));

    render(<AdminSuppliersPage />);
    const manageButton = await screen.findByRole('button', { name: '管理' });
    fireEvent.click(manageButton);

    // Already bound sub-brand is disabled
    const boundCheckbox = await screen.findByRole('checkbox', { name: 'Thermo Fisher > Fisher BioReagents' }) as HTMLInputElement;
    expect(boundCheckbox.disabled).toBe(true);

    // One-click select all unbound sub-brands under Thermo Fisher
    fireEvent.click(screen.getByRole('button', { name: '全选 Thermo Fisher' }));
    expect((screen.getByRole('checkbox', { name: 'Thermo Fisher > Gibco' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Thermo Fisher > Invitrogen' }) as HTMLInputElement).checked).toBe(true);
    expect(boundCheckbox.checked).toBe(false);

    // Submit batch POST
    fireEvent.click(screen.getByRole('button', { name: '批量添加 2 个品牌协议' }));
    await waitFor(() => {
      const batchReq = requests.find((r) => r.method === 'POST' && r.url.endsWith('/sup-a/agreements'));
      expect(batchReq).toBeTruthy();
      expect(JSON.parse(batchReq!.body!)).toMatchObject({
        brandKeys: ['Thermo Fisher > Gibco', 'Thermo Fisher > Invitrogen'],
        isPrimary: true,
        supplyScope: 'full',
      });
    });
  });

  it('toggles supplier/brand views and respects cost read permission redaction', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      suppliers: [
        {
          ...baseSuppliers[0],
          brandAgreements: [
            {
              ...baseSuppliers[0].brandAgreements[0],
              regularCostDiscountRate: undefined,
            },
          ],
        },
      ],
      unlinkedContacts: [],
      availableBrands: ['Abcam', 'Thermo Fisher > Fisher BioReagents'],
      parentBrands: ['Thermo Fisher'],
      stats: {
        totalSuppliers: 1,
        activeSuppliers: 1,
        coveredBrandCount: 1,
        primaryBrandCount: 1,
        unlinkedContactCount: 0,
      },
      permissions: { canReadCost: false, canWrite: false, canWriteCost: false },
    })));

    render(<AdminSuppliersPage />);
    expect(await screen.findByText('优供A生物')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '切换按品牌查看' }));
    expect(await screen.findByText('Thermo Fisher > Fisher BioReagents')).toBeInTheDocument();
    expect(screen.queryByText(/日常成本/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新增供应商' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '切换按供应商查看' }));
    expect(await screen.findByText('供应商档案库')).toBeInTheDocument();
  });

  it('renders portal_self_service procurementMode badge, mall link, and sends fields when creating agreement', async () => {
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url === '/api/admin/suppliers' && method === 'GET') {
        return Response.json({
          suppliers: [
            {
              ...baseSuppliers[0],
              brandAgreements: [
                {
                  ...baseSuppliers[0].brandAgreements[0],
                  procurementMode: 'portal_self_service',
                  portalOrderUrl: 'https://mall.labgic-ljk.com',
                },
              ],
            },
          ],
          unlinkedContacts: [],
          availableBrands: ['Biosharp', 'Thermo Fisher > Fisher BioReagents'],
          parentBrands: ['Thermo Fisher'],
          stats: {
            totalSuppliers: 1,
            activeSuppliers: 1,
            coveredBrandCount: 1,
            primaryBrandCount: 1,
            unlinkedContactCount: 0,
          },
          permissions: { canReadCost: true, canWrite: true, canWriteCost: true },
        });
      }
      if (url.endsWith('/api/admin/suppliers/sup-a/agreements') && method === 'POST') {
        return Response.json({ success: true, agreements: [], createdCount: 1, skippedBrandKeys: [] });
      }
      return Response.json({});
    }));

    render(<AdminSuppliersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '管理' }));
    expect(await screen.findByText('官网直采')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /直采商城/ })).toHaveAttribute('href', 'https://mall.labgic-ljk.com/');

    fireEvent.change(screen.getByLabelText('采购方式'), { target: { value: 'portal_self_service' } });
    fireEvent.change(screen.getByLabelText('直采商城网址（HTTPS）'), { target: { value: 'https://mall.labgic-ljk.com' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Biosharp' }));
    fireEvent.click(screen.getByRole('button', { name: '添加品牌协议' }));

    await waitFor(() => {
      const req = requests.find((r) => r.method === 'POST' && r.url.endsWith('/sup-a/agreements'));
      expect(req).toBeTruthy();
      expect(JSON.parse(req!.body!)).toMatchObject({
        brandKeys: ['Biosharp'],
        procurementMode: 'portal_self_service',
        portalOrderUrl: 'https://mall.labgic-ljk.com',
      });
    });
  });
});
