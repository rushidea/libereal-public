import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addDaysToShanghaiDate,
  formatCreditDateForInput,
  formatQuoteConfirmError,
  previewEffectiveCreditLimit,
  validateCreditDraftInput,
  type CustomerCreditSummary,
} from '@/lib/credit-summary';
import { adminPermissionErrorMessage } from '@/data/admin-permission-message';
import type { MerchantOrderApprovalPreview } from '@/lib/order-approval';
import CustomerCreditEditor from '@/components/admin/CustomerCreditEditor';
import { UserDetailDrawer } from '@/components/admin/users/UserDetailDrawer';
import type { UserDetail, UserListRow, UsersMeta } from '@/components/admin/users/types';
import AdminUsersPage from '@/app/admin/users/page';
import AdminOrdersPage from '@/app/admin/orders/page';
import AccountOrdersPage from '@/app/account/orders/page';

const navigationState = vi.hoisted(() => ({ search: '' }));
const stableAdminSession = vi.hoisted(() => ({
  data: { user: { role: 'admin', id: 'admin_1', email: 'admin@test.com' } },
  status: 'authenticated' as const,
}));

vi.mock('next-auth/react', () => ({
  useSession: () => stableAdminSession,
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(navigationState.search),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/AccountSidebar', () => ({ default: () => null }));
vi.mock('@/context/CustomerNotificationsContext', () => ({
  useMarkNotificationModuleRead: () => {},
}));

const baseSummary: CustomerCreditSummary = {
  tierDefaultLimit: 5000,
  baseLimit: 5000,
  overrideLimit: null,
  permanentLimit: 5000,
  temporaryLimit: 0,
  temporaryUntil: null,
  activeTemporaryLimit: 0,
  bluePointsTemporaryLimit: 0,
  bluePointsCreditSource: 'none',
  effectiveLimit: 5000,
  usedAmount: 0,
  availableAmount: 5000,
  status: 'active',
  paymentTermDays: 30,
  hasAccount: false,
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('credit summary helpers and admin credit UI', () => {
  afterEach(() => {
    cleanup();
    navigationState.search = '';
    window.history.replaceState({}, '', '/');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('formats quote confirm errors, Shanghai expiry dates, and draft validation cleanly', () => {
    expect(
      formatQuoteConfirmError(
        {
          code: 'CREDIT_ACCOUNT_SUSPENDED',
          error: '您的授信账户当前已暂停或处于逾期限制状态，暂不可使用账期确认订单。',
        },
        403,
      ),
    ).toBe('您的授信账户当前已暂停或处于逾期限制状态，暂不可使用账期确认订单。');

    expect(
      formatQuoteConfirmError(
        {
          code: 'CREDIT_LIMIT_EXCEEDED',
          error: '当前可用授信额度不足',
        },
        409,
      ),
    ).toBe('当前可用授信额度不足');

    expect(
      formatQuoteConfirmError(
        {
          code: 'CREDIT_VERSION',
          error: '报价已变化',
        },
        409,
      ),
    ).toBe('报价已变化');

    expect(
      formatQuoteConfirmError(
        {
          code: 'QUOTE_VERSION_CONFLICT',
          error: '报价版本已变化，请刷新后重新核对。',
        },
        409,
      ),
    ).toBe('报价版本已变化，请刷新后重新核对。');

    expect(
      formatQuoteConfirmError(
        {
          code: 'QUOTE_STALE',
          error: '报价已过期',
        },
        409,
      ),
    ).toBe('报价已过期 请刷新后重新核对。');

    // Timezone edge cases in Asia/Shanghai (+08:00)
    expect(formatCreditDateForInput('2026-11-30T23:59:59.999+08:00')).toBe('2026-11-30');
    expect(formatCreditDateForInput('2026-11-30T15:59:59.999Z')).toBe('2026-11-30');
    expect(formatCreditDateForInput('2026-11-30T16:00:00.000Z')).toBe('2026-12-01');
    expect(addDaysToShanghaiDate(7, new Date('2026-11-25T16:30:00.000Z'))).toBe('2026-12-03');

    expect(
      validateCreditDraftInput({
        creditOverride: '',
        temporaryLimit: '9000',
        temporaryUntil: '',
        paymentTermDays: '30',
        creditStatus: 'active',
      }),
    ).toEqual({
      ok: false,
      error: '填写临时额度后，必须选择到期日（到期日当天 23:59 前有效）。',
    });

    expect(
      validateCreditDraftInput({
        creditOverride: '15000',
        temporaryLimit: '0',
        temporaryUntil: '2026-12-30',
        paymentTermDays: '45',
        creditStatus: 'active',
      }),
    ).toEqual({
      ok: true,
      payload: {
        overrideLimit: 15000,
        temporaryLimit: 0,
        temporaryUntil: null,
        status: 'active',
        paymentTermDays: 45,
      },
    });

    // Expired temporary dates must not inflate previewEffectiveCreditLimit
    expect(
      previewEffectiveCreditLimit(
        5000,
        {
          creditOverride: '',
          temporaryLimit: '8000',
          temporaryUntil: '2026-11-30',
          creditStatus: 'active',
        },
        new Date('2026-11-30T15:59:00.000Z'),
      ),
    ).toBe(13000);
    expect(
      previewEffectiveCreditLimit(
        5000,
        {
          creditOverride: '',
          temporaryLimit: '8000',
          temporaryUntil: '2026-11-30',
          creditStatus: 'active',
        },
        new Date('2026-11-30T16:00:00.000Z'),
      ),
    ).toBe(5000);

    expect(adminPermissionErrorMessage('Admin MFA required')).toContain('身份确认');
  });

  it('validates temp-limit expiry and retries save after MFA step-up dialog in CustomerCreditEditor', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/admin/users/usr_1/credit' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body || '{}')) as { stepUpToken?: string; overrideLimit?: number };
        if (!body.stepUpToken) {
          return makeJsonResponse({ error: 'Admin MFA required', code: 'ADMIN_MFA_STEP_UP_REQUIRED' }, 403);
        }
        return makeJsonResponse({ ok: true, summary: { ...baseSummary, overrideLimit: body.overrideLimit ?? 15000 } }, 200);
      }
      if (url.startsWith('/api/auth/security/step-up')) {
        if (!init?.method) {
          return makeJsonResponse({ methods: ['email'], preferredMethod: 'email' });
        }
        const body = JSON.parse(String(init.body || '{}')) as { challengeId?: string };
        if (!body.challengeId) {
          return makeJsonResponse({ challengeId: 'email-ch-1' });
        }
        return makeJsonResponse({ grantToken: 'stepup_grant_123' });
      }
      return makeJsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSaved = vi.fn(async () => {});
    render(
      <CustomerCreditEditor
        userId="usr_1"
        userName="测试客户"
        tier="璞玉"
        summary={baseSummary}
        canWriteCredit
        suggestedMinTotal={13230}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByText(/当前客户等级：璞玉（等级默认 ¥5,000）/)).toBeInTheDocument();

    // Filling temporary limit without expiry must be blocked client-side before fetch
    fireEvent.change(screen.getByLabelText('临时额度（叠加生效）'), { target: { value: '9000' } });
    fireEvent.click(screen.getByRole('button', { name: '保存授信' }));
    expect(screen.getByRole('status')).toHaveTextContent('必须选择到期日');
    expect(fetchMock).not.toHaveBeenCalled();

    // Quick-fill temporary limit populates shortfall (+¥8,230) and +30 days expiry
    fireEvent.click(screen.getByRole('button', { name: /填入本单所需临时额度/ }));
    expect((screen.getByLabelText('临时额度（叠加生效）') as HTMLInputElement).value).toBe('8230');
    expect((screen.getByLabelText('临时额度到期日') as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Clear temp limit, set permanent override and trigger MFA step-up
    fireEvent.change(screen.getByLabelText('临时额度（叠加生效）'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('永久额度（覆盖等级默认）'), { target: { value: '15000' } });
    fireEvent.click(screen.getByRole('button', { name: '保存授信' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: '发送邮箱验证码' }));
    const stepUpInput = await within(dialog).findByLabelText('邮箱验证码');
    fireEvent.change(stepUpInput, { target: { value: '825174' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '验证并继续' }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole('status')).toHaveTextContent('授信额度已保存');

    const creditPatches = fetchMock.mock.calls.filter(
      ([u, opts]) => String(u) === '/api/admin/users/usr_1/credit' && opts?.method === 'PATCH',
    );
    expect(creditPatches).toHaveLength(2);
    const secondPayload = JSON.parse(String(creditPatches[1]?.[1]?.body || '{}')) as {
      stepUpToken?: string;
      overrideLimit?: number | null;
      temporaryUntil?: string | null;
    };
    expect(secondPayload.stepUpToken).toBe('stepup_grant_123');
    expect(secondPayload.overrideLimit).toBe(15000);
    expect(secondPayload.temporaryUntil).toBeNull();
  });

  it('renders UserDetailDrawer credit tab from real tier default credit and syncs updated limits', async () => {
    const baseUserRow: UserListRow = {
      id: 'usr_row_1',
      name: '张工',
      email: 'credit-customer@example.invalid',
      role: 'customer',
      phone: '13800138000',
      identity: null,
      institution: '光谷科研',
      department: null,
      institutionType: null,
      institutionName: '光谷科研',
      institutionUnit: null,
      institutionFacility: null,
      school: null,
      college: null,
      major: null,
      building: null,
      piLab: null,
      affiliatedLab: null,
      approvalStatus: 'approved',
      isNewUser: false,
      isFrozen: false,
      isBlacklisted: false,
      deactivatedAt: null,
      deactivatedReason: null,
      tier: '璞玉',
      tierBelowSince: null,
      tierEvaluatedAt: null,
      points: 0,
      sourceTemplateId: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      deactivated: false,
      pointsBalance: 0, rebatePoints: 50, pendingRebatePoints: 10, cashWalletCents: 111,
      spend24m: 0,
      retentionMonthsElapsed: 0,
      retentionMonthsRemaining: 0,
      sourceTemplateName: null,
      organization: { id: 'org-1', name: '光谷实验室', status: 'active' },
      isOrganizationLeader: false,
      group: null,
      lastLoginAt: '2026-12-10T10:30:00.000Z',
      overdueBalance: 0,
      bluePointsCredit: { limit: 0, source: 'none' },
      creditAccount: {
        id: 'credit_row_1',
        baseLimit: 5000,
        overrideLimit: null,
        temporaryLimit: 0,
        temporaryUntil: null,
        usedAmount: 0,
        status: 'active',
        statusSource: 'system',
        paymentTermDays: 30,
        manuallyUnlockedAt: null,
        limit: 5000,
        effectiveLimit: 5000,
        used: 0,
        availableAmount: 5000,
        overdueBalance: 0,
        bluePointsTemporaryLimit: 0,
        bluePointsCreditSource: 'none',
      },
    };
    const initialDetail: UserDetail = {
      ...baseUserRow,
      organizations: [],
      tierHistory: [],
      receivables: [],
      auditLogs: [],
    };
    let currentDetail: UserDetail = initialDetail;
    const meta: UsersMeta = {
      tiers: [{ level: 1, name: '璞玉', min: 0, discountRate: 1, creditLimit: 5000 }],
      templates: [],
      organizations: [],
      groups: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith('/api/admin/access')) return makeJsonResponse({ permissions: ['points.write'] });
      if (String(input) === '/api/admin/points/adjust') return makeJsonResponse({ newPoints: 120 });
      if (String(input).startsWith('/api/admin/users/usr_row_1')) {
        return makeJsonResponse({ user: currentDetail });
      }
      return makeJsonResponse({});
    }));

    const { rerender } = render(
      <UserDetailDrawer
        userId="usr_row_1"
        initialTab="credit"
        meta={meta}
        permissions={['customers.write', 'pricing.write', 'finance.read', 'finance.write']}
        actorId="admin_1"
        revision={0}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );

    const creditPanel = await screen.findByTestId('user-detail-credit-tab');
    expect(within(creditPanel).getAllByText('¥5,000.00').length).toBeGreaterThan(0);
    expect(within(creditPanel).getByRole('button', { name: '保存授信调整' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '资料与审批' }));
    expect(screen.getByRole('button', { name: '保存基本资料' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '等级与积分' }));
    expect(screen.getByRole('link', { name: '蓝色积分注入' })).toHaveAttribute('href', '/admin/points/inject');
    fireEvent.change(await screen.findByLabelText('绿色积分目标余额'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: '设置绿色积分' }));
    expect(await screen.findByText('已更新为 120 绿分')).toBeVisible();
    const adjustment = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/admin/points/adjust');
    expect(JSON.parse(String(adjustment?.[1]?.body))).toEqual({
      walletType: 'rebate_points', userId: 'usr_row_1', setTo: 120, reason: '管理员设置绿色积分余额',
    });

    fireEvent.click(screen.getByRole('tab', { name: '账期与授信' }));
    currentDetail = {
      ...initialDetail,
      creditAccount: {
        ...initialDetail.creditAccount!,
        overrideLimit: 18000,
        temporaryLimit: 2000,
        temporaryUntil: '2026-12-30T15:59:59.999Z',
        limit: 20000,
        effectiveLimit: 20000,
        availableAmount: 20000,
      },
    };

    rerender(
      <UserDetailDrawer
        userId="usr_row_1"
        initialTab="credit"
        meta={meta}
        permissions={['customers.write', 'pricing.write', 'finance.read', 'finance.write']}
        actorId="admin_1"
        revision={1}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect((screen.getByLabelText('永久覆盖额度（留空清除）') as HTMLInputElement).value).toBe('18000');
    });
    expect(screen.getAllByText('¥20,000.00').length).toBeGreaterThan(0);
  });

  it('uses Wave 1 users workbench table and auto-opens credit tab from query params', async () => {
    window.history.replaceState({}, '', '/admin/users?q=credit-customer@example.invalid&creditUserId=usr_target');

    const targetRow: UserListRow = {
      id: 'usr_target',
      name: '靶向客户',
      email: 'credit-customer@example.invalid',
      role: 'customer',
      phone: null,
      identity: null,
      institution: '测试单位',
      department: null,
      institutionType: null,
      institutionName: '测试单位',
      institutionUnit: null,
      institutionFacility: null,
      school: null,
      college: null,
      major: null,
      building: null,
      piLab: null,
      affiliatedLab: null,
      approvalStatus: 'approved',
      isNewUser: false,
      isFrozen: false,
      isBlacklisted: false,
      deactivatedAt: null,
      deactivatedReason: null,
      tier: '璞玉',
      tierBelowSince: null,
      tierEvaluatedAt: null,
      points: 0,
      sourceTemplateId: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      deactivated: false,
      pointsBalance: 0, rebatePoints: 50, pendingRebatePoints: 10, cashWalletCents: 111,
      spend24m: 0,
      retentionMonthsElapsed: 0,
      retentionMonthsRemaining: 0,
      sourceTemplateName: null,
      organization: { id: 'org-1', name: '光谷实验室', status: 'active' },
      isOrganizationLeader: false,
      group: null,
      lastLoginAt: '2026-12-10T10:30:00.000Z',
      overdueBalance: 0,
      bluePointsCredit: { limit: 0, source: 'none' },
      creditAccount: {
        id: 'credit_target',
        baseLimit: 5000,
        overrideLimit: null,
        temporaryLimit: 0,
        temporaryUntil: null,
        usedAmount: 0,
        status: 'active',
        statusSource: 'system',
        paymentTermDays: 30,
        manuallyUnlockedAt: null,
        limit: 5000,
        effectiveLimit: 5000,
        used: 0,
        availableAmount: 5000,
        overdueBalance: 0,
        bluePointsTemporaryLimit: 0,
        bluePointsCreditSource: 'none',
      },
    };
    const updatedCreditAccount = {
      ...targetRow.creditAccount!,
      overrideLimit: 16000,
      limit: 16000,
      effectiveLimit: 16000,
      availableAmount: 16000,
    };

    let savedOverride = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('/api/admin/access')) {
          return makeJsonResponse({
            permissions: ['customers.read', 'customers.write', 'pricing.read', 'pricing.write', 'finance.read', 'finance.write'],
          });
        }
        if (url === '/api/admin/users/meta') {
          return makeJsonResponse({
            tiers: [{ level: 1, name: '璞玉', min: 0, discountRate: 1, creditLimit: 5000 }],
            templates: [],
            organizations: [],
            groups: [],
          });
        }
        if (url === '/api/admin/users/usr_target/credit' && init?.method === 'PATCH') {
          savedOverride = true;
          return makeJsonResponse({
            account: {
              ...baseSummary,
              overrideLimit: 16000,
              permanentLimit: 16000,
              effectiveLimit: 16000,
              availableAmount: 16000,
              hasAccount: true,
            },
          });
        }
        if (url === '/api/admin/users/usr_target') {
          return makeJsonResponse({
            user: {
              ...targetRow,
              creditAccount: savedOverride ? updatedCreditAccount : targetRow.creditAccount,
              organizations: [],
              tierHistory: [],
              receivables: [],
              auditLogs: [],
            },
          });
        }
        if (url.startsWith('/api/admin/users')) {
          return makeJsonResponse({
            users: [savedOverride ? { ...targetRow, creditAccount: updatedCreditAccount } : targetRow],
            total: 1,
            page: 1,
            pageSize: 25,
            stats: { total: 1, pendingApproval: 0, frozen: 0, deactivated: 0, overdueCredit: 0, inRetention: 0 },
          });
        }
        return makeJsonResponse({});
      }),
    );

    const { container } = render(<AdminUsersPage />);

    const creditTab = await screen.findByTestId('user-detail-credit-tab');
    expect(within(creditTab).getByText('授信账户')).toBeInTheDocument();

    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.className).not.toContain('min-w-[1240px]');
    expect(table).toHaveTextContent('绿 50 (+10待) · 蓝 1.11');
    expect(within(table!).getByTitle('绿色积分：可用 50 绿分 · 待解冻 10 绿分；蓝色积分：1.11 蓝分')).toBeInTheDocument();
    for (const heading of ['用户', '账号状态', '等级与24月消费', '账期授信', '组织与模板', '积分与活跃', '操作']) {
      expect(within(table!).getByRole('columnheader', { name: heading })).toBeInTheDocument();
    }

    const saveCreditBtn = within(creditTab).getByRole('button', { name: '保存授信调整' });
    await waitFor(() => {
      expect(saveCreditBtn).toBeEnabled();
    });

    fireEvent.change(within(creditTab).getByLabelText('永久覆盖额度（留空清除）'), { target: { value: '16000' } });
    fireEvent.click(saveCreditBtn);

    await waitFor(() => {
      expect(savedOverride).toBe(true);
    });
    expect((await screen.findAllByText('¥16,000.00')).length).toBeGreaterThan(0);
  });

  it('shows 超授信待审 and the Chinese credit error after reviewing either acceptance preview', async () => {
    const customerEmail = 'credit-customer@example.invalid';
    const acceptance: MerchantOrderApprovalPreview = {
      version: 'a'.repeat(64),
      action: 'accept_order',
      snapshot: {
        orderId: 'ORD-OVER-001', inquiryId: null, organizationId: null, ownerScope: 'personal',
        customerId: 'usr_target', customerEmail, payee: 'Libereal', paymentMethod: 'rjmart',
        subtotal: 13230, total: 13230, adjustmentTotal: 0, pointsDiscount: 0, status: 'pending',
        recipient: null, paidAt: null, alipay: null, adjustments: [],
        credit: {
          debtorId: 'usr_target', paymentTermDays: 30, effectiveLimit: 5000, availableAmount: 5000,
          status: 'active', receivable: null,
        },
        lines: [{
          id: 'order-line-1', productId: null, variantId: null, name: '测试抗体',
          brand: null, catalogNumber: null, spec: null, unit: null, quantity: 1, unitPrice: 13230,
          leadTime: null, conditions: null,
        }],
      },
    };
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/orders/ORD-OVER-001/quote' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toMatchObject({ action: 'accept_order', approvalVersion: acceptance.version });
        return makeJsonResponse({ error: 'CREDIT_LIMIT_EXCEEDED' }, 409);
      }
      if (
        (url === '/api/admin/orders/ORD-OVER-001' || url === '/api/orders/ORD-OVER-001')
        && init?.method === 'PATCH'
      ) {
        const body = JSON.parse(String(init.body || '{}')) as { status?: string };
        if (body.status === 'confirmed') {
          expect(body).toMatchObject({ action: 'accept_order', approvalVersion: acceptance.version });
          return makeJsonResponse({ error: 'CREDIT_LIMIT_EXCEEDED' }, 409);
        }
        return makeJsonResponse({ ok: true });
      }
      if (url.startsWith('/api/admin/orders/ORD-OVER-001')) {
        return makeJsonResponse({
          order: {
            id: 'ORD-OVER-001',
            name: '张工',
            email: customerEmail,
            phone: '13800138000',
            institution: '测试高校',
            status: 'pending',
            subtotal: 13230,
            total: 13230,
            paymentMethod: 'rjmart',
            createdAt: '2026-11-22T01:00:00.000Z',
            items: acceptance.snapshot.lines.map(({ unitPrice, ...line }) => ({ ...line, price: unitPrice })),
            approvalPreview: acceptance,
            events: [],
            creditReview: {
              userId: 'usr_target',
              tier: '璞玉',
              orderTotal: 13230,
              paymentMethod: 'rjmart',
              flaggedAtSubmission: true,
              needsReview: true,
              suspended: false,
              exceedsLimit: true,
              shortfall: 8230,
              summary: baseSummary,
            },
          },
        });
      }
      if (url.startsWith('/api/admin/orders')) {
        return makeJsonResponse({
          orders: [
            {
              id: 'ORD-OVER-001',
              name: '张工',
              email: customerEmail,
              phone: '13800138000',
              institution: '测试高校',
              status: 'pending',
              subtotal: 13230,
              total: 13230,
              paymentMethod: 'rjmart',
              createdAt: '2026-11-22T01:00:00.000Z',
              items: [],
              creditReview: {
                needsReview: true,
                flaggedAtSubmission: true,
                suspended: false,
                exceedsLimit: true,
                shortfall: 8230,
                availableAmount: 5000,
                effectiveLimit: 5000,
              },
            },
          ],
          total: 1,
          statusCounts: { pending: 1 },
        });
      }
      if (url.startsWith('/api/admin/access') || url.startsWith('/api/admin/permissions/me')) {
        return makeJsonResponse({
          permissions: ['orders.read', 'orders.write', 'finance.write'],
        });
      }
      return makeJsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminOrdersPage />);

    expect((await screen.findAllByText('ORD-OVER-001')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('超授信待审').length).toBeGreaterThan(0);

    // Expand order row
    fireEvent.click(screen.getAllByText('ORD-OVER-001')[0]!);

    const reviewSections = await screen.findAllByRole('region', { name: '订单授信人工审批' });
    const reviewSection = reviewSections[0]!;
    expect(reviewSection).toBeInTheDocument();
    const userLink = within(reviewSection).getByRole('link', { name: '去用户管理查看' });
    expect(userLink).toHaveAttribute('href', '/admin/users?q=credit-customer%40example.invalid&creditUserId=usr_target');

    // Toggle inline CustomerCreditEditor
    fireEvent.click(within(reviewSection).getByRole('button', { name: '调整永久 / 临时额度' }));
    expect(within(reviewSection).getByText(/授信额度与账期调整/)).toBeInTheDocument();

    fireEvent.click(within(reviewSection).getByRole('button', { name: '收起调额面板' }));
    expect(within(reviewSection).queryByText(/授信额度与账期调整/)).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: '确认接单' })[0]!);
    const acceptancePanel = within((await screen.findAllByRole('region', { name: '订单确认明细' }))[0]!);
    expect(acceptancePanel.getByText(/测试抗体.*× 1/)).toBeInTheDocument();
    expect(acceptancePanel.getByText(/账期 30 天/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === 'PATCH')).toBe(false);
    fireEvent.click(acceptancePanel.getByRole('button', { name: '确认 Libereal 接单' }));
    await waitFor(() => {
      const patches = fetchMock.mock.calls.filter(
        ([u, opts]) =>
          (String(u) === '/api/admin/orders/ORD-OVER-001' || String(u) === '/api/orders/ORD-OVER-001')
          && opts?.method === 'PATCH',
      );
      expect(patches).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryAllByText(/客户可用授信额度不足，无法确认接单/).length).toBeGreaterThanOrEqual(1);
    });
    expect(alertSpy).not.toHaveBeenCalledWith('CREDIT_LIMIT_EXCEEDED');

    fireEvent.click(screen.getAllByRole('button', { name: '确认接单并通知客户' })[0]!);
    const notifyPanel = within((await screen.findAllByRole('region', { name: '订单确认明细' }))[0]!);
    expect(notifyPanel.getByText(/订单合计.*13,230/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === 'POST')).toBe(false);
    fireEvent.click(notifyPanel.getByRole('button', { name: '确认接单并通知客户' }));
    await waitFor(() => {
      const quoteCalls = fetchMock.mock.calls.filter(
        ([u, opts]) => String(u) === '/api/orders/ORD-OVER-001/quote' && opts?.method === 'POST',
      );
      expect(quoteCalls).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryAllByText(/客户可用授信额度不足，无法确认接单/).length).toBeGreaterThanOrEqual(1);
    });
    expect(alertSpy).not.toHaveBeenCalledWith('CREDIT_LIMIT_EXCEEDED');
  });

  it('shows 待授信审核 on /account/orders for pending credit review orders and clears it on cancel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/orders' && !init?.method) {
          return makeJsonResponse([
            {
              id: 'ORD-CUST-1',
              inquiryId: 'INQ-1',
              email: 'buyer@test.com',
              userName: '张工',
              userInstitution: '测试高校',
              userPhone: '13800138000',
              userDepartment: '生科院',
              items: [{ name: '测试试剂', price: 13230, quantity: 1 }],
              subtotal: 13230,
              adjustmentTotal: 0,
              total: 13230,
              status: 'pending',
              creditReviewPending: true,
              paymentMethod: 'rjmart',
              adjustments: [],
              shipments: [],
              createdAt: '2026-11-22T01:00:00.000Z',
              updatedAt: '2026-11-22T01:00:00.000Z',
            },
          ]);
        }
        if (url === '/api/orders/ORD-CUST-1' && init?.method === 'PATCH') {
          return makeJsonResponse({ success: true });
        }
        return makeJsonResponse({});
      }),
    );

    render(<AccountOrdersPage />);

    expect((await screen.findAllByText('待授信审核')).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getAllByRole('button', { name: /详情/ })[0]!);
    expect((await screen.findAllByText(/订单已提交，待人工授信审核/)).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole('button', { name: /取消订单/ })[0]!);
    const dialog = await screen.findByRole('dialog', { name: '取消订单' });
    const cancelRequests = () => vi.mocked(fetch).mock.calls.filter(
      ([url, options]) => String(url) === '/api/orders/ORD-CUST-1' && options?.method === 'PATCH',
    );
    expect(cancelRequests()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认取消订单' }));
    await waitFor(() => {
      expect(cancelRequests()).toHaveLength(1);
      expect(screen.queryByText('待授信审核')).toBeNull();
    });
    expect(screen.queryByText(/订单已提交，待人工授信审核/)).toBeNull();
  });

  it('displays blue-points temporary credit breakdown, deducts it from shortfall fill, and warns on credit_limited > ¥5,000', () => {
    render(
      <CustomerCreditEditor
        userId="u-bp-1"
        userName="蓝分用户"
        tier="standard"
        summary={{
          ...baseSummary,
          baseLimit: 5000,
          permanentLimit: 5000,
          bluePointsTemporaryLimit: 10000,
          bluePointsCreditSource: 'group',
          effectiveLimit: 15000,
          availableAmount: 15000,
          hasAccount: true,
        }}
        canWriteCredit
        suggestedMinTotal={18000}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByText(/含蓝色积分默认临时授信/)).toBeInTheDocument();
    expect(screen.getByText(/课题组共享蓝色积分/)).toBeInTheDocument();
    // Shortfall should be 18000 - 5000 - 10000 = 3000 (not 13000)
    expect(screen.getByRole('button', { name: /填入本单所需临时额度 \(\+¥3,000\)/ })).toBeInTheDocument();

    // credit_limited warning when suggestedMinTotal > 5000
    render(
      <CustomerCreditEditor
        userId="u-bp-2"
        userName="限额用户"
        tier="standard"
        summary={{
          ...baseSummary,
          baseLimit: 5000,
          permanentLimit: 5000,
          bluePointsTemporaryLimit: 10000,
          bluePointsCreditSource: 'personal',
          effectiveLimit: 5000,
          availableAmount: 5000,
          status: 'credit_limited',
          hasAccount: true,
        }}
        canWriteCredit
        suggestedMinTotal={8000}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByText(/逾期限额（¥5,000 封顶）/)).toBeInTheDocument();
  });
});
