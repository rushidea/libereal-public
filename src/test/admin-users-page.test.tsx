import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { UserDetail, UserListRow, UsersList, UsersMeta } from '@/components/admin/users/types';
import AdminUsersPage from '@/app/admin/users/page';

const { session } = vi.hoisted(() => ({
  session: {
    data: { user: { id: 'admin-actor', role: 'admin', email: 'admin@example.test' } },
    status: 'authenticated' as const,
  },
}));

vi.mock('next-auth/react', () => ({
  useSession: () => session,
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('notFound'); },
}));

type ListOverrides = Partial<UsersList>;
type ApiOptions = {
  permissions?: string[];
  meta?: UsersMeta;
  lists?: Map<string, UsersList>;
  detail?: UserDetail;
  detailSequence?: UserDetail[];
  onMutation?: (request: { url: URL; method: string; body: Record<string, unknown>; init?: RequestInit }) => Response | Promise<Response>;
};

const tiers: UsersMeta['tiers'] = [
  { level: 0, min: 0, name: 'standard', creditLimit: 1000, discountRate: 1 },
  { level: 1, min: 1000, name: 'plus', creditLimit: 2500, discountRate: 0.9 },
];

const meta: UsersMeta = {
  tiers,
  templates: [{ id: 'tpl-standard', name: '标准模板' }, { id: 'tpl-lab', name: '实验室模板' }],
  organizations: [{ id: 'org-lab', name: '合成生物实验室' }],
  groups: [{ id: 'group-a', name: 'A 研究组' }],
};

function userFixture(overrides: Partial<UserListRow> = {}): UserListRow {
  return {
    id: 'user-alex',
    name: 'Alex Chen',
    email: 'alex@example.test',
    role: 'customer',
    phone: '+86 13800001111',
    identity: '教授',
    institution: 'Synthetic University',
    department: 'Biology',
    institutionType: '高校',
    institutionName: 'Synthetic University',
    institutionUnit: '生命科学学院',
    institutionFacility: 'A-101',
    school: 'Synthetic University',
    college: '生命科学学院',
    major: 'Biology',
    building: 'A-101',
    piLab: 'Alex Lab',
    affiliatedLab: 'Shared Lab',
    approvalStatus: 'approved',
    isNewUser: false,
    isFrozen: false,
    isBlacklisted: false,
    deactivatedAt: null,
    deactivatedReason: null,
    tier: 'standard',
    tierBelowSince: null,
    tierEvaluatedAt: '2026-12-01T00:00:00.000Z',
    points: 128,
    sourceTemplateId: 'tpl-standard',
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deactivated: false,
    pointsBalance: 128,
    spend24m: 1200,
    retentionMonthsElapsed: 0,
    retentionMonthsRemaining: 0,
    sourceTemplateName: '标准模板',
    organization: { id: 'org-lab', name: '合成生物实验室', status: 'active' },
    isOrganizationLeader: false,
    group: { id: 'group-a', name: 'A 研究组' },
    lastLoginAt: '2026-12-10T10:30:00.000Z',
    overdueBalance: 0,
    creditAccount: {
      id: 'credit-alex',
      baseLimit: 1000,
      overrideLimit: null,
      temporaryLimit: 0,
      temporaryUntil: null,
      usedAmount: 100,
      status: 'active',
      statusSource: 'system',
      paymentTermDays: 30,
      manuallyUnlockedAt: null,
      limit: 1000,
      effectiveLimit: 1000,
      used: 100,
      availableAmount: 900,
      overdueBalance: 0,
    },
    ...overrides,
  } as UserListRow;
}

function detailFixture(overrides: Partial<UserDetail> = {}): UserDetail {
  const row = userFixture(overrides as Partial<UserListRow>);
  return {
    ...row,
    organizations: [{ id: 'org-lab', name: '合成生物实验室', status: 'active', isLeader: false }],
    tierHistory: [{
      id: 'tier-history-1', userId: row.id, fromTier: 'plus', toTier: 'standard', reason: 'monthly_downgrade_after_12m_retention',
      rollingSpend: 800, calculationFrom: '2024-12-01T00:00:00.000Z', calculationTo: '2026-12-01T00:00:00.000Z', actorId: 'system', createdAt: '2026-12-01T00:00:00.000Z',
    }],
    receivables: [],
    auditLogs: [{ id: 'audit-1', actorId: 'admin-actor', action: 'customer.created', resource: 'customers', createdAt: '2026-01-02T00:00:00.000Z' }],
    ...overrides,
  } as UserDetail;
}

function listFixture(users: UserListRow[] = [userFixture()], overrides: ListOverrides = {}): UsersList {
  return {
    users,
    total: users.length,
    page: 1,
    pageSize: 25,
    stats: { total: 1201, pendingApproval: 17, readyForReview: 12, pendingProfile: 5, frozen: 23, deactivated: 5, overdueCredit: 11, inRetention: 8 },
    ...overrides,
  } as UsersList;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type RequestRecord = { url: URL; method: string; body: Record<string, unknown>; init?: RequestInit };

function installApi(options: ApiOptions = {}) {
  const requests: RequestRecord[] = [];
  let detailCall = 0;
  const defaultList = listFixture();
  const lists = options.lists ?? new Map<string, UsersList>();
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {};
    const request = { url, method, body, init };
    requests.push(request);

    if (url.pathname === '/api/admin/access') return jsonResponse({ permissions: options.permissions ?? ['customers.read', 'customers.write', 'pricing.read', 'pricing.write', 'finance.read', 'finance.write', 'roles.manage'] });
    if (url.pathname === '/api/admin/users/meta') return jsonResponse(options.meta ?? meta);
    if (url.pathname === '/api/admin/users' && method === 'GET') {
      const key = url.searchParams.toString();
      return jsonResponse(lists.get(key) ?? lists.get(`page=${url.searchParams.get('page')}`) ?? defaultList);
    }
    if (url.pathname === '/api/auth/security/step-up') {
      if (method === 'GET') return jsonResponse({ methods: ['totp'], preferredMethod: 'totp' });
      return body.challengeId ? jsonResponse({ grantToken: 'mfa-grant' }) : jsonResponse({ challengeId: 'mfa-challenge' });
    }
    const detailMatch = url.pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (detailMatch && method === 'GET') {
      const sequence = options.detailSequence;
      const detail = sequence?.[Math.min(detailCall++, Math.max(0, (sequence?.length ?? 1) - 1))]
        ?? options.detail
        ?? detailFixture({ id: detailMatch[1] });
      return jsonResponse({ user: detail });
    }
    if (options.onMutation) return options.onMutation(request);
    return jsonResponse({ success: true, updated: 1, user: options.detail ?? detailFixture() });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, requests };
}

function listRequests(requests: RequestRecord[]) {
  return requests.filter(({ url, method }) => url.pathname === '/api/admin/users' && method === 'GET');
}

function lastListRequest(requests: RequestRecord[]) {
  const calls = listRequests(requests);
  return calls[calls.length - 1];
}

async function waitForUser(name: string) {
  return screen.findByRole('button', { name });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('admin users workbench list contract', () => {
  it('renders all server stats and starts with the minimal default list query', async () => {
    const { requests } = installApi({ lists: new Map([['page=1&pageSize=25', listFixture([userFixture()])]]) });
    render(<AdminUsersPage />);

    await waitForUser('Alex Chen');
    const cards = screen.getByRole('group', { name: '用户统计筛选' });
    for (const [label, value] of [
      ['全部用户', 1201], ['待审核', 12], ['待完善资料', 5], ['临时冻结', 23], ['已停用', 5], ['账期逾期', 11], ['保级观察中', 8],
    ] as const) {
      const card = within(cards).getByRole('button', { name: new RegExp(`^${label}`) });
      expect(card).toHaveTextContent(value.toLocaleString('zh-CN'));
    }
    expect(lastListRequest(requests)?.url.toString()).toBe('http://localhost/api/admin/users?page=1&pageSize=25');
    expect(requests.some(({ url }) => url.pathname === '/api/admin/access' && url.search === '?view=current')).toBe(true);
    expect(requests.some(({ url }) => url.pathname === '/api/admin/users/meta')).toBe(true);
  });

  it('applies each stat card on the server while preserving the mounted search input', async () => {
    const { requests } = installApi();
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    const cards = screen.getByRole('group', { name: '用户统计筛选' });
    const search = screen.getByRole('searchbox', { name: '用户搜索' });
    const href = window.location.href;
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    for (const [label, expected] of [
      ['待审核', { approvalStatus: 'pending', registrationStage: 'formal', deactivated: 'active' }],
      ['待完善资料', { approvalStatus: 'pending', registrationStage: 'email_verified', deactivated: 'active' }],
      ['临时冻结', { frozen: 'true' }],
      ['已停用', { deactivated: 'deactivated' }], ['账期逾期', { creditStatus: 'overdue' }],
      ['保级观察中', { inRetention: 'true' }], ['全部用户', {}],
    ] as const) {
      const card = within(cards).getByRole('button', { name: new RegExp(`^${label}`) });
      fireEvent.click(card);
      await waitFor(() => expect(Object.fromEntries(lastListRequest(requests).url.searchParams)).toEqual({ page: '1', pageSize: '25', ...expected }));
      expect(card).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('searchbox', { name: '用户搜索' })).toBe(search);
    }
    expect(window.location.href).toBe(href);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('debounces 300 ms search and sends phone and id as q, without local-only filtering', async () => {
    const { requests } = installApi();
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    vi.useFakeTimers();
    const search = screen.getByRole('searchbox', { name: '用户搜索' });

    for (const value of ['+86 13800001111', 'user-alex']) {
      fireEvent.change(search, { target: { value } });
      const before = listRequests(requests).length;
      act(() => { vi.advanceTimersByTime(299); });
      expect(listRequests(requests)).toHaveLength(before);
      act(() => { vi.advanceTimersByTime(1); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(lastListRequest(requests)?.url.searchParams.get('q')).toBe(value);
    }
  });

  it('combines every named filter, keeps default params omitted, and resets to page one', async () => {
    const { requests } = installApi();
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');

    const select = (label: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
    select('等级', 'plus');
    select('所属组织', 'org-lab');
    fireEvent.click(screen.getByRole('button', { name: /更多筛选/ }));
    const advancedDialog = await screen.findByRole('dialog', { name: '更多筛选' });
    const selectAdvanced = (label: string, value: string) => fireEvent.change(within(advancedDialog).getByRole('combobox', { name: label }), { target: { value } });
    selectAdvanced('审批状态', 'pending');
    selectAdvanced('资料状态', 'formal');
    selectAdvanced('冻结状态', 'true');
    selectAdvanced('停用状态', 'deactivated');
    selectAdvanced('账期状态', 'overdue');
    selectAdvanced('价格模板', 'tpl-lab');
    selectAdvanced('用户角色', 'customer');
    selectAdvanced('保级状态', 'true');

    await waitFor(() => expect(lastListRequest(requests)?.url.searchParams.get('approvalStatus')).toBe('pending'));
    const url = lastListRequest(requests)!.url;
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('pageSize')).toBe('25');
    expect(url.searchParams.get('q')).toBeNull();
    expect(url.searchParams.get('approvalStatus')).toBe('pending');
    expect(url.searchParams.get('registrationStage')).toBe('formal');
    expect(url.searchParams.get('tier')).toBe('plus');
    expect(url.searchParams.get('frozen')).toBe('true');
    expect(url.searchParams.get('deactivated')).toBe('deactivated');
    expect(url.searchParams.get('creditStatus')).toBe('overdue');
    expect(url.searchParams.get('organizationId')).toBe('org-lab');
    expect(url.searchParams.get('sourceTemplateId')).toBe('tpl-lab');
    expect(url.searchParams.get('role')).toBe('customer');
    expect(url.searchParams.get('inRetention')).toBe('true');
    expect(url.search).not.toMatch(/approvalStatus=all|tier=all|frozen=all|deactivated=all|creditStatus=all|organizationId=all|sourceTemplateId=all|role=all|inRetention=all/);
  });

  it('refreshes DOM identity by server page and only selects the current page, clearing stale selection on filter changes', async () => {
    const pageOne = listFixture([userFixture({ id: 'user-one', name: 'Page One', email: 'one@example.test' }), userFixture({ id: 'user-two', name: 'Page Two', email: 'two@example.test' })], { total: 50, page: 1 });
    const pageTwo = listFixture([userFixture({ id: 'user-three', name: 'Page Three', email: 'three@example.test' }), userFixture({ id: 'user-four', name: 'Page Four', email: 'four@example.test' })], { total: 50, page: 2 });
    const filtered = listFixture([userFixture({ id: 'user-two', name: 'Filtered Two', email: 'two@example.test' })], { total: 1, page: 1 });
    const lists = new Map([
      ['page=1&pageSize=25', pageOne],
      ['page=2&pageSize=25', pageTwo],
      ['page=1&pageSize=25&approvalStatus=pending', filtered],
    ]);
    const { requests } = installApi({ lists });
    render(<AdminUsersPage />);
    await waitForUser('Page One');
    fireEvent.click(screen.getByRole('checkbox', { name: '选择本页用户' }));
    expect(screen.getByRole('checkbox', { name: '选择 Page One' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '选择 Page Two' })).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitForUser('Page Three');
    expect(screen.queryByRole('button', { name: 'Page One' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '选择 Page Three' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '选择 Page Four' })).not.toBeChecked();
    expect(lastListRequest(requests)?.url.searchParams.get('page')).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: /更多筛选/ }));
    const advancedDialog = await screen.findByRole('dialog', { name: '更多筛选' });
    fireEvent.change(within(advancedDialog).getByRole('combobox', { name: '审批状态' }), { target: { value: 'pending' } });
    await waitForUser('Filtered Two');
    expect(screen.queryByRole('checkbox', { name: '选择 Page Three' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '选择 Filtered Two' })).not.toBeChecked();
    expect(lastListRequest(requests)?.url.searchParams.get('page')).toBe('1');
  });

  it('keeps long user values readable by truncating cells with full title text', async () => {
    const longName = 'SupercalifragilisticexpialidociousUnbrokenDisplayNameForOverflowCheck';
    const longEmail = 'very.long.unbroken.local.part.that.should.not.fit.inside.a.narrow.card@example.test';
    const longPhone = '+86-13800138000-ext-123456789012345678901234567890';
    const longInstitution = 'VeryLongInstitutionNameWithoutSpacesThatShouldOverflowTheTableBoundaryExampleUniversity';
    const row = userFixture({ id: 'long-user', name: longName, email: longEmail, phone: longPhone, institutionName: longInstitution, institutionUnit: 'Long Unit' });
    installApi({ lists: new Map([['page=1&pageSize=25', listFixture([row])]]) });
    render(<AdminUsersPage />);
    await waitForUser(longName);

    for (const value of [longName, longEmail, longPhone, `${longInstitution} · Long Unit`]) {
      const node = screen.getByTitle(value);
      expect(node).toHaveClass('truncate');
      expect(node).toHaveClass('max-w-full');
    }
  });

  it('shows frozen, deactivated, approval, retention and template state when pricing.read is absent', async () => {
    const row = userFixture({
      id: 'restricted-user', name: 'Restricted Customer', approvalStatus: 'pending', isNewUser: true,
      isFrozen: true, deactivatedAt: '2026-12-02T00:00:00.000Z', deactivated: true,
      tierBelowSince: '2026-06-01T00:00:00.000Z', retentionMonthsElapsed: 6, retentionMonthsRemaining: 6,
      sourceTemplateId: 'tpl-lab', sourceTemplateName: '实验室模板',
    });
    installApi({ permissions: ['customers.read', 'customers.write'], lists: new Map([['page=1&pageSize=25', listFixture([row])]]) });
    render(<AdminUsersPage />);
    await waitForUser('Restricted Customer');

    expect(screen.getAllByText('待审核').length).toBeGreaterThan(0);
    expect(screen.getAllByText('临时冻结').length).toBeGreaterThan(0);
    expect(screen.getAllByText('已停用').length).toBeGreaterThan(0);
    expect(screen.getByText(/保级进度/)).toBeInTheDocument();
    expect(screen.getAllByText('实验室模板').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '管理折扣模板' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /设置等级/ })).not.toBeInTheDocument();
  });

  it('keeps tier labels and source template names usable when pricing and credit metadata are redacted', async () => {
    const restrictedMeta: UsersMeta = {
      tiers: tiers.map(({ level, name }) => ({ level, name })),
      templates: [], organizations: meta.organizations, groups: meta.groups,
    };
    const row = userFixture({ sourceTemplateId: 'tpl-lab', sourceTemplateName: '实验室模板' });
    installApi({
      permissions: ['customers.read'], meta: restrictedMeta,
      lists: new Map([['page=1&pageSize=25', listFixture([row])]]), detail: detailFixture(row),
    });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    expect(screen.getByRole('combobox', { name: '等级' })).toHaveValue('all');
    expect(screen.getByRole('option', { name: 'plus' })).toBeInTheDocument();
    expect(screen.getAllByText('实验室模板').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '管理折扣模板' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Alex Chen' }));
    const userDrawer = await screen.findByRole('dialog', { name: 'Alex Chen' });
    fireEvent.click(within(userDrawer).getAllByRole('tab')[1]);
    expect(screen.getByText('等级门槛与折扣需要价格读取权限。')).toBeVisible();
    expect(userDrawer).not.toHaveTextContent(/undefined|NaN/);
    expect(within(userDrawer).queryByRole('region', { name: '等级策略表' })).not.toBeInTheDocument();
    fireEvent.click(within(userDrawer).getAllByRole('tab')[2]);
    expect(screen.getAllByText('授信与应收信息需要财务读取权限。')).toHaveLength(2);
    expect(screen.queryByText('基础额度')).not.toBeInTheDocument();
    fireEvent.click(within(userDrawer).getAllByRole('tab')[3]);
    expect(screen.getAllByText('实验室模板').at(-1)).toBeVisible();
  });

  it('redacts finance-only list values for customers.read and hides finance filters', async () => {
    const row = userFixture({ spend24m: null, creditAccount: null, overdueBalance: null });
    const redacted = listFixture([row], {
      stats: { total: 1201, pendingApproval: 17, readyForReview: 12, pendingProfile: 5, frozen: 23, deactivated: 5, overdueCredit: null, inRetention: 8 },
    });
    installApi({
      permissions: ['customers.read'],
      lists: new Map([['page=1&pageSize=25', redacted]]),
      detail: detailFixture({ spend24m: null, creditAccount: null, overdueBalance: null, receivables: [] }),
    });
    render(<AdminUsersPage />);

    await waitForUser('Alex Chen');
    const list = screen.getByRole('region', { name: '用户列表' });
    expect(list).toHaveTextContent('需要财务权限');
    expect(list).not.toHaveTextContent('未开通授信');
    expect(list).not.toHaveTextContent('1,200');
    expect(screen.queryByRole('combobox', { name: '账期状态' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /账期逾期/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Alex Chen' }));
    const drawer = await screen.findByRole('dialog', { name: 'Alex Chen' });
    await waitFor(() => expect(screen.getByTestId('user-detail-profile-tab')).toBeVisible());
    fireEvent.click(within(drawer).getAllByRole('tab')[1]);
    expect(within(drawer).getByTestId('user-detail-tier-tab')).not.toHaveTextContent('800');
    fireEvent.click(within(drawer).getAllByRole('tab')[2]);
    expect(within(drawer).getAllByText('授信与应收信息需要财务读取权限。')).toHaveLength(2);
  });

  it('shows finance.read stats, spend, credit and receivables in the list and drawer', async () => {
    installApi({ permissions: ['customers.read', 'finance.read'] });
    render(<AdminUsersPage />);

    await waitForUser('Alex Chen');
    expect(within(screen.getByRole('group', { name: '用户统计筛选' })).getByRole('button', { name: /账期逾期/ })).toHaveTextContent('11');
    fireEvent.click(screen.getByRole('button', { name: /更多筛选/ }));
    expect(within(await screen.findByRole('dialog', { name: '更多筛选' })).getByRole('combobox', { name: '账期状态' })).toBeEnabled();
    const list = screen.getByRole('region', { name: '用户列表' });
    expect(list).toHaveTextContent('1,200');
    expect(list).toHaveTextContent('正常');
    expect(list).toHaveTextContent('已用');

    fireEvent.click(screen.getByRole('button', { name: 'Alex Chen' }));
    const drawer = await screen.findByRole('dialog', { name: 'Alex Chen' });
    await waitFor(() => expect(screen.getByTestId('user-detail-profile-tab')).toBeVisible());
    fireEvent.click(within(drawer).getAllByRole('tab')[2]);
    expect(within(drawer).getByText('基础额度')).toBeVisible();
    expect(within(drawer).getByText('未结金额')).toBeVisible();
    expect(within(drawer).queryByText('授信与应收信息需要财务读取权限。')).not.toBeInTheDocument();
  });

  it('lets finance_staff batch pricing and edit pricing in the drawer while customer actions stay disabled', async () => {
    const permissions = ['customers.read', 'pricing.read', 'pricing.write', 'finance.read', 'finance.write'];
    const { requests } = installApi({ permissions });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');

    const selectAll = screen.getByRole('checkbox', { name: '选择本页用户' });
    await waitFor(() => expect(selectAll).toBeEnabled());
    fireEvent.click(selectAll);
    const batch = screen.getByRole('region', { name: '批量操作' });
    expect(within(batch).getByRole('button', { name: '批量冻结' })).toBeDisabled();
    expect(within(batch).getAllByText('需要客户管理权限').length).toBeGreaterThan(0);
    expect(within(batch).getByRole('button', { name: '批量分配模板' })).toBeEnabled();

    fireEvent.click(within(batch).getByRole('button', { name: '批量分配模板' }));
    const batchDialog = screen.getByRole('dialog', { name: '批量分配模板' });
    fireEvent.change(within(batchDialog).getByRole('combobox', { name: '折扣模板' }), { target: { value: 'tpl-lab' } });
    fireEvent.click(within(batchDialog).getByRole('button', { name: '确认批量分配模板' }));
    await waitFor(() => expect(requests.some(({ url, method, body }) => url.pathname.endsWith('/batch') && method === 'POST' && body.action === 'assign_template' && body.sourceTemplateId === 'tpl-lab')).toBe(true));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Alex Chen' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Alex Chen' }));
    const drawer = await screen.findByRole('dialog', { name: 'Alex Chen' });
    await waitFor(() => expect(screen.getByTestId('user-detail-profile-tab')).toBeVisible());
    expect(within(drawer).getByRole('textbox', { name: '姓名' })).toBeDisabled();
    expect(within(drawer).queryByTestId('user-detail-save-profile')).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: '冻结账户' })).not.toBeInTheDocument();

    const tabs = within(drawer).getAllByRole('tab');
    fireEvent.click(tabs[1]);
    const tier = within(drawer).getByRole('combobox', { name: '手动调整等级' });
    expect(tier).toBeEnabled();
    fireEvent.change(tier, { target: { value: 'plus' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '保存等级' }));
    await waitFor(() => expect(requests.some(({ url, method, body }) => url.pathname.endsWith('/user-alex') && method === 'PATCH' && body.tier === 'plus')).toBe(true));

    fireEvent.click(tabs[3]);
    const template = within(drawer).getByRole('combobox', { name: '选择价格模板' });
    await waitFor(() => expect(template).toBeEnabled());
    fireEvent.change(template, { target: { value: 'tpl-lab' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '保存模板' }));
    await waitFor(() => expect(requests.some(({ url, method, body }) => url.pathname.endsWith('/user-alex') && method === 'PATCH' && body.sourceTemplateId === 'tpl-lab')).toBe(true));
  });

  it('keeps customer and pricing mutation gates independent in the selection bar', async () => {
    installApi({ permissions: ['customers.read', 'customers.write'], lists: new Map([['page=1&pageSize=25', listFixture([userFixture()])]]) });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    fireEvent.click(screen.getByRole('checkbox', { name: '选择本页用户' }));

    const batch = screen.getByRole('region', { name: '批量操作' });
    expect(within(batch).getByRole('button', { name: /冻结|批量冻结/ })).toBeEnabled();
    expect(within(batch).getByRole('button', { name: /分配模板|套用折扣模板/ })).toBeDisabled();
    expect(within(batch).getByRole('button', { name: /调等级|设置等级/ })).toBeDisabled();
  });

  it('uses an in-app confirmation dialog for batch actions and surfaces 409 and 403 responses', async () => {
    let result: Response = jsonResponse({ code: 'ORGANIZATION_LEADER_DEACTIVATION_BLOCKED', error: '组织负责人不能停用' }, 409);
    const { requests } = installApi({
      onMutation: ({ url }) => url.pathname === '/api/admin/users/batch' ? result : jsonResponse({}),
    });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    fireEvent.click(screen.getByRole('checkbox', { name: '选择本页用户' }));
    const batch = screen.getByRole('region', { name: '批量操作' });
    fireEvent.click(within(batch).getByRole('button', { name: '更多批量操作' }));
    fireEvent.click(within(batch).getByRole('menuitem', { name: '批量停用' }));

    const confirmation = screen.getByRole('dialog', { name: /停用/ });
    const reason = within(confirmation).getByRole('textbox', { name: /停用原因/ });
    const confirm = within(confirmation).getByRole('button', { name: /确认.*停用/ });
    expect(confirm).toBeDisabled();
    fireEvent.change(reason, { target: { value: '组织负责人保护测试' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/组织负责人|负责人/));
    expect(requests.find(({ url, method }) => url.pathname === '/api/admin/users/batch' && method === 'POST')?.body).toMatchObject({
      action: 'deactivate', userIds: ['user-alex'], deactivatedReason: '组织负责人保护测试',
    });

    result = jsonResponse({ error: '不能批量修改管理员账户' }, 403);
    fireEvent.click(within(batch).getByRole('button', { name: /冻结|批量冻结/ }));
    const freezeDialog = screen.getByRole('dialog', { name: /冻结/ });
    fireEvent.click(within(freezeDialog).getByRole('button', { name: /确认.*冻结/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('不能批量修改管理员账户'));
  });

  it('replays a sensitive batch action exactly once after shared MFA step-up', async () => {
    let batchCalls = 0;
    const { requests } = installApi({
      onMutation: ({ url }) => {
        if (url.pathname !== '/api/admin/users/batch') return jsonResponse({});
        batchCalls += 1;
        return batchCalls === 1 ? jsonResponse({ error: 'Admin MFA required' }, 403) : jsonResponse({ updated: 1, success: true });
      },
    });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    fireEvent.click(screen.getByRole('checkbox', { name: '选择本页用户' }));
    const batch = screen.getByRole('region', { name: '批量操作' });
    fireEvent.click(within(batch).getByRole('button', { name: /冻结|批量冻结/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: /冻结/ })).getByRole('button', { name: /确认.*冻结/ }));

    const mfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    const closeMfa = within(mfa).getByRole('button', { name: '关闭验证窗口' });
    await waitFor(() => expect(closeMfa).toHaveFocus());
    const startButton = await within(mfa).findByRole('button', { name: '开始验证' });
    startButton.focus();
    fireEvent.keyDown(startButton, { key: 'Tab' });
    expect(closeMfa).toHaveFocus();
    fireEvent.click(startButton);
    fireEvent.change(await within(mfa).findByRole('textbox', { name: '验证器应用中的验证码' }), { target: { value: '123456' } });
    fireEvent.click(within(mfa).getByRole('button', { name: '验证并继续' }));
    await waitFor(() => expect(batchCalls).toBe(2));
    const batchRequests = requests.filter(({ url, method }) => url.pathname === '/api/admin/users/batch' && method === 'POST');
    expect(batchRequests).toHaveLength(2);
    expect(batchRequests[1].body).toMatchObject({ stepUpToken: 'mfa-grant' });
  });

  it('uses metadata for finance staff batch template assignment, clearing and tier changes', async () => {
    const { requests } = installApi({ permissions: ['customers.read', 'pricing.read', 'pricing.write', 'finance.read', 'finance.write'] });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    const actions = [
      { label: '批量分配模板', overflow: false, choice: { label: '折扣模板', value: 'tpl-lab' }, body: { action: 'assign_template', sourceTemplateId: 'tpl-lab' } },
      { label: '批量清除模板', overflow: true, body: { action: 'clear_template' } },
      { label: '批量调等级', overflow: false, choice: { label: '客户等级', value: 'plus' }, body: { action: 'setTier', tier: 'plus' } },
    ];
    for (const { label, overflow, choice, body } of actions) {
      const selectAll = screen.getByRole('checkbox', { name: '选择本页用户' });
      await waitFor(() => expect(selectAll).toBeEnabled());
      fireEvent.click(selectAll);
      const batch = screen.getByRole('region', { name: '批量操作' });
      if (overflow) {
        fireEvent.click(within(batch).getByRole('button', { name: '更多批量操作' }));
        fireEvent.click(within(batch).getByRole('menuitem', { name: label }));
      } else {
        fireEvent.click(within(batch).getByRole('button', { name: label }));
      }
      const dialog = screen.getByRole('dialog', { name: label });
      if (choice) fireEvent.change(within(dialog).getByRole('combobox', { name: choice.label }), { target: { value: choice.value } });
      fireEvent.click(within(dialog).getByRole('button', { name: `确认${label}` }));
      await waitFor(() => expect(screen.queryByRole('region', { name: '批量操作' })).not.toBeInTheDocument());
      expect(requests.filter(request => request.url.pathname.endsWith('/batch')).at(-1)?.body).toEqual({ userIds: ['user-alex'], ...body });
    }
  });

  it('gates creation, uses metadata tiers and approval choices, and submits structured institution data', async () => {
    installApi({ permissions: ['customers.read'], lists: new Map([['page=1&pageSize=25', listFixture()]]) });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    expect(screen.queryByRole('button', { name: '创建用户' })).not.toBeInTheDocument();
    cleanup();

    const mutations: RequestRecord[] = [];
    installApi({
      permissions: ['customers.read', 'customers.write', 'pricing.write'],
      onMutation: (request) => { mutations.push(request); return jsonResponse({ user: { email: 'new@example.test' } }, 201); },
    });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    fireEvent.click(screen.getByRole('button', { name: '创建用户' }));
    const drawer = screen.getByRole('dialog', { name: '创建用户' });
    expect(within(drawer).getByRole('option', { name: '按系统默认等级' })).toBeInTheDocument();
    expect(within(drawer).getByRole('option', { name: 'plus' })).toBeInTheDocument();
    fireEvent.change(within(drawer).getByRole('combobox', { name: '等级' }), { target: { value: 'plus' } });
    fireEvent.change(within(drawer).getByRole('combobox', { name: '审核状态' }), { target: { value: 'pending' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '用户名' }), { target: { value: '新客户' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '邮箱' }), { target: { value: 'new@example.test' } });
    fireEvent.change(within(drawer).getByLabelText('初始密码'), { target: { value: 'password123' } });
    fireEvent.change(document.querySelector('input[list]')!, { target: { value: '医院' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '机构名称' }), { target: { value: 'Synthetic Hospital' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '组织单元' }), { target: { value: '研究所' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '部门或学系' }), { target: { value: '检验科' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '具体单元' }), { target: { value: '分子平台' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '创建用户' }));
    await waitFor(() => expect(mutations.some(({ url, method }) => url.pathname === '/api/admin/users' && method === 'POST')).toBe(true));
    const body = mutations.find(({ url, method }) => url.pathname === '/api/admin/users' && method === 'POST')!.body;
    expect(body).toMatchObject({ name: '新客户', email: 'new@example.test', tier: 'plus', approvalStatus: 'pending', institutionType: '医院', institutionName: 'Synthetic Hospital', institutionUnit: '研究所', institutionDepartment: '检验科', institutionFacility: '分子平台' });
  });

  it('requires shared MFA when creating an admin role and replays the POST with the grant', async () => {
    let createCalls = 0;
    const { requests } = installApi({
      permissions: ['customers.read', 'customers.write', 'roles.manage'],
      onMutation: ({ url }) => {
        if (url.pathname !== '/api/admin/users') return jsonResponse({});
        createCalls += 1;
        return createCalls === 1 ? jsonResponse({ error: 'Admin MFA required' }, 403) : jsonResponse({ user: { email: 'admin-created@example.test' } }, 201);
      },
    });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    fireEvent.click(screen.getByRole('button', { name: '创建用户' }));
    const drawer = screen.getByRole('dialog', { name: '创建用户' });
    fireEvent.change(within(drawer).getByRole('combobox', { name: '角色' }), { target: { value: 'admin' } });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '邮箱' }), { target: { value: 'admin-created@example.test' } });
    fireEvent.change(within(drawer).getByLabelText('初始密码'), { target: { value: 'password123' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '创建用户' }));
    const mfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    fireEvent.click(await within(mfa).findByRole('button', { name: '开始验证' }));
    fireEvent.change(await within(mfa).findByRole('textbox', { name: '验证器应用中的验证码' }), { target: { value: '123456' } });
    fireEvent.click(within(mfa).getByRole('button', { name: '验证并继续' }));
    await waitFor(() => expect(createCalls).toBe(2));
    const creates = requests.filter(({ url, method }) => url.pathname === '/api/admin/users' && method === 'POST');
    expect(creates[1].body).toMatchObject({ role: 'admin', stepUpToken: 'mfa-grant' });
  });
});

describe('admin users workbench source guardrails', () => {
  it('contains no native alert, confirm or prompt calls in the rebuilt users UI', () => {
    const root = resolve(process.cwd());
    const files: string[] = [];
    function collect(directory: string) {
      for (const entry of readdirSync(directory)) {
        const path = join(directory, entry);
        if (statSync(path).isDirectory()) collect(path);
        else if (/\.(tsx?|jsx?)$/.test(entry)) files.push(path);
      }
    }
    collect(join(root, 'src/app/admin/users'));
    collect(join(root, 'src/components/admin/users'));
    files.push(join(root, 'src/components/admin/CreateUserModal.tsx'));
    const source = files.map(path => readFileSync(path, 'utf8')).join('\n');
    expect(source).not.toMatch(/\b(?:alert|confirm|prompt)\s*\(/);
  });
});

describe('admin user detail drawer', () => {
  async function openDrawer(options: ApiOptions = {}) {
    const expectedName = options.detail?.name ?? 'Alex Chen';
    const api = installApi({
      ...options,
      lists: options.lists ?? new Map([['page=1&pageSize=25', listFixture([userFixture()])]]),
      detail: options.detail ?? detailFixture(),
    });
    render(<AdminUsersPage />);
    await waitForUser(expectedName);
    fireEvent.click(screen.getByRole('button', { name: expectedName }));
    const drawer = await screen.findByRole('dialog', { name: expectedName });
    await waitFor(() => expect(screen.getByTestId('user-detail-profile-tab')).toBeVisible());
    return { ...api, drawer };
  }

  it('omits credit policy for pricing readers and tolerates partially redacted tiers', async () => {
    const { drawer } = await openDrawer({
      permissions: ['customers.read', 'pricing.read'],
      meta: { ...meta, tiers: [tiers[0], { level: 1, name: 'plus' }] },
    });
    fireEvent.click(within(drawer).getAllByRole('tab')[1]);
    const table = within(drawer).getByRole('region', { name: '等级策略表' });
    expect(table).toHaveTextContent('24 月消费门槛');
    expect(table).toHaveTextContent('10 折');
    expect(table).toHaveTextContent('—');
    expect(table).not.toHaveTextContent(/基础授信|undefined|NaN/);
  });

  it('renders and switches all four detail tabs, including status visibility without pricing.read', async () => {
    const detail = detailFixture({
      tierBelowSince: '2026-06-01T00:00:00.000Z', retentionMonthsElapsed: 6, retentionMonthsRemaining: 6,
      sourceTemplateId: 'tpl-lab', sourceTemplateName: '实验室模板', isFrozen: true,
    });
    const { drawer } = await openDrawer({ permissions: ['customers.read', 'customers.write', 'finance.read', 'finance.write'], detail });
    const tabs = within(drawer).getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(tabs.map(tab => tab.textContent)).toEqual([
      '资料与审批', '等级与积分', '账期与授信', '组织与审计',
    ]);

    fireEvent.click(tabs[1]);
    expect(screen.getByTestId('user-detail-tier-tab')).toBeVisible();
    expect(screen.getByText('正在保级期')).toBeVisible();
    const policy = within(drawer).getByRole('region', { name: '等级策略表' });
    expect(policy).toHaveTextContent('基础授信');
    expect(policy).not.toHaveTextContent(/消费门槛|折扣|undefined|NaN/);
    expect(screen.getAllByText('plus').length).toBeGreaterThan(0);
    fireEvent.click(tabs[2]);
    expect(screen.getByTestId('user-detail-credit-tab')).toBeVisible();
    fireEvent.click(tabs[3]);
    expect(screen.getByTestId('user-detail-organization-tab')).toBeVisible();
    expect(screen.getAllByText('实验室模板').length).toBeGreaterThan(0);
    expect(screen.getByText('customer.created')).toBeVisible();
  });

  it('saves profile, promotes a customer, and handles a leader deactivation 409 without writing stale state', async () => {
    const mutations: RequestRecord[] = [];
    const { drawer } = await openDrawer({
      permissions: ['customers.read', 'customers.write', 'roles.manage'],
      onMutation: (request) => {
        mutations.push(request);
        if (request.url.pathname.endsWith('/batch')) return jsonResponse({ updated: 1 });
        if (request.url.pathname.endsWith('/recalculate-tier')) return jsonResponse({});
        return jsonResponse({ user: detailFixture() });
      },
    });
    fireEvent.change(within(drawer).getByRole('textbox', { name: '姓名' }), { target: { value: 'Alex Updated' } });
    fireEvent.click(within(drawer).getByTestId('user-detail-save-profile'));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/users/user-alex' && method === 'PATCH' && body.name === 'Alex Updated')).toBe(true));
    await waitFor(() => expect(within(drawer).getByTestId('user-detail-save-profile')).toBeEnabled());

    fireEvent.click(within(drawer).getByRole('button', { name: '设为管理员' }));
    const promote = screen.getByRole('dialog', { name: '设为管理员？' });
    fireEvent.click(within(promote).getByRole('button', { name: '继续设置' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/users/user-alex' && method === 'PATCH' && body.role === 'admin')).toBe(true));

    cleanup();
    const leader = detailFixture({ id: 'leader-user', name: 'Leader Customer', isOrganizationLeader: true, organizations: [{ id: 'org-leader', name: 'Leader Lab', status: 'active', isLeader: true }] });
    const leaderApi = await openDrawer({
      detail: leader,
      lists: new Map([['page=1&pageSize=25', listFixture([userFixture({ id: 'leader-user', name: 'Leader Customer' })])]]),
      onMutation: ({ url }) => url.pathname.endsWith('/leader-user') ? jsonResponse({ code: 'ORGANIZATION_LEADER_DEACTIVATION_BLOCKED', error: '组织负责人不能停用' }, 409) : jsonResponse({}),
    });
    fireEvent.click(within(leaderApi.drawer).getByRole('button', { name: '停用账户' }));
    const leaderConfirm = screen.getByRole('dialog', { name: '停用账户？' });
    fireEvent.change(within(leaderConfirm).getByRole('textbox', { name: /停用原因/ }), { target: { value: '负责人保护' } });
    fireEvent.click(within(leaderConfirm).getByRole('button', { name: '确认操作' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/组织负责人|负责人/));
  });

  it('keeps a dirty phone draft while refreshing an untouched external name, then patches only phone', async () => {
    const mutations: RequestRecord[] = [];
    const initial = detailFixture({ phone: '+86 13800001111' });
    const refreshed = detailFixture({ name: 'Externally Changed', phone: '+86 13800001111' });
    const { drawer } = await openDrawer({
      permissions: ['customers.read', 'customers.write'],
      detailSequence: [initial, refreshed],
      onMutation: (request) => { mutations.push(request); return jsonResponse({ success: true, user: refreshed }); },
    });

    fireEvent.change(within(drawer).getByRole('textbox', { name: '电话' }), { target: { value: '+86 13800009999' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '冻结账户' }));
    const freeze = screen.getByRole('dialog', { name: '冻结账户？' });
    fireEvent.click(within(freeze).getByRole('button', { name: '确认操作' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname.endsWith('/user-alex') && method === 'PATCH' && body.isFrozen === true)).toBe(true));
    const refreshedDrawer = await screen.findByRole('dialog', { name: 'Externally Changed' });

    fireEvent.click(within(refreshedDrawer).getByTestId('user-detail-save-profile'));
    await waitFor(() => expect(mutations.filter(({ url, method }) => url.pathname.endsWith('/user-alex') && method === 'PATCH')).toHaveLength(2));
    const profilePatch = mutations.filter(({ url, method }) => url.pathname.endsWith('/user-alex') && method === 'PATCH')[1].body;
    expect(profilePatch).toEqual({ phone: '+86 13800009999' });
  });

  it('updates approval, deactivation and reactivation while preserving the filtered second page', async () => {
    const pending = detailFixture({ approvalStatus: 'pending', isNewUser: true });
    const deactivated = { ...pending, deactivatedAt: '2026-12-12T00:00:00.000Z', deactivatedReason: '账号交接', deactivated: true };
    const { requests } = installApi({
      permissions: ['customers.read', 'customers.write', 'finance.read'],
      lists: new Map([1, 2].map(page => [`page=${page}`, listFixture([userFixture()], { page, total: 50 })])),
      detailSequence: [detailFixture(), pending, deactivated, pending],
    });
    render(<AdminUsersPage />);
    await waitForUser('Alex Chen');
    fireEvent.click(screen.getByRole('button', { name: /更多筛选/ }));
    const filterDialog = await screen.findByRole('dialog', { name: '更多筛选' });
    const filter = within(filterDialog).getByRole('combobox', { name: '账期状态' });
    fireEvent.change(filter, { target: { value: 'normal' } });
    fireEvent.click(within(filterDialog).getByRole('button', { name: '完成' }));
    const next = screen.getByRole('button', { name: '下一页' });
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
    const row = screen.getByRole('button', { name: 'Alex Chen' });
    await waitFor(() => expect(row).toBeEnabled());
    fireEvent.click(row);
    const drawer = await screen.findByRole('dialog', { name: 'Alex Chen' });
    fireEvent.click(within(drawer).getByRole('button', { name: '设为待审核' }));
    const approval = screen.getByRole('dialog', { name: '将账号设为待审核？' });
    fireEvent.click(within(approval).getByRole('button', { name: '确认操作' }));
    await waitFor(() => expect(within(drawer).getAllByRole('button', { name: '通过审核' }).length).toBeGreaterThan(0));

    fireEvent.click(within(drawer).getByRole('button', { name: '停用账户' }));
    const stop = screen.getByRole('dialog', { name: '停用账户？' });
    fireEvent.change(within(stop).getByRole('textbox', { name: /停用原因/ }), { target: { value: '账号交接' } });
    fireEvent.click(within(stop).getByRole('button', { name: '确认操作' }));
    const reopen = await within(drawer).findByRole('button', { name: '重新启用' });
    fireEvent.click(reopen);
    const resume = screen.getByRole('dialog', { name: '重新启用账户？' });
    fireEvent.click(within(resume).getByRole('button', { name: '确认操作' }));
    await within(drawer).findByRole('button', { name: '停用账户' });

    expect(requests.filter(request => request.method === 'PATCH').map(request => request.body)).toEqual([
      { approvalStatus: 'pending' }, { deactivated: true, deactivatedReason: '账号交接' }, { deactivated: false },
    ]);
    expect(Object.fromEntries(lastListRequest(requests).url.searchParams)).toEqual({ page: '2', pageSize: '25', creditStatus: 'normal' });
    expect(screen.getByRole('dialog', { name: 'Alex Chen' })).toBe(drawer);
    expect(screen.getByRole('region', { name: '已生效筛选' })).toHaveTextContent('账期状态：正常');
  });

  it('patches tier, renders the flat recalculation result and history, then patches credit through shared MFA', async () => {
    let creditCalls = 0;
    const recalculation = {
      spend24m: 3200, qualifiedTier: 'advanced', previousTier: 'plus', newTier: 'advanced', action: 'upgrade',
      tierEvaluatedAt: '2026-12-12T00:00:00.000Z', tierBelowSince: null, retentionMonthsElapsed: 0, retentionMonthsRemaining: 0,
    };
    const initial = detailFixture({ spend24m: 3200 });
    const historic = initial.tierHistory[0];
    const manual = { ...initial, tier: 'plus', tierHistory: [
      { ...historic, id: 'tier-manual', fromTier: 'standard', toTier: 'plus', reason: 'manual_admin' }, historic,
    ] };
    const recalculated = { ...manual, tier: 'advanced', tierHistory: [
      { ...historic, id: 'tier-recomputed', fromTier: 'plus', toTier: 'advanced', reason: 'monthly_upgrade' }, ...manual.tierHistory,
    ] };
    const mutations: RequestRecord[] = [];
    const { drawer, requests } = await openDrawer({
      permissions: ['customers.read', 'customers.write', 'pricing.read', 'pricing.write', 'finance.read', 'finance.write'],
      meta: { ...meta, tiers: [...tiers, { level: 2, min: 3000, name: 'advanced', creditLimit: 4500, discountRate: 0.8 }] },
      detailSequence: [initial, manual, recalculated],
      onMutation: (request) => {
        mutations.push(request);
        if (request.url.pathname.endsWith('/recalculate-tier')) return jsonResponse(recalculation);
        if (request.url.pathname.endsWith('/credit')) {
          creditCalls += 1;
          return creditCalls === 1 ? jsonResponse({ error: 'Admin MFA required' }, 403) : jsonResponse({ account: detailFixture().creditAccount });
        }
        return jsonResponse({ user: detailFixture({ tier: 'plus' }) });
      },
    });

    const tabs = within(drawer).getAllByRole('tab');
    fireEvent.click(tabs[1]);
    const tierStrategy = screen.getByRole('region', { name: '等级策略表' });
    expect(tierStrategy).toHaveTextContent('plus');
    expect(tierStrategy).toHaveTextContent(/1,000/);
    expect(tierStrategy).toHaveTextContent(/2,500/);
    expect(tierStrategy).toHaveTextContent('9 折');
    fireEvent.change(screen.getByRole('combobox', { name: '手动调整等级' }), { target: { value: 'plus' } });
    fireEvent.click(screen.getByRole('button', { name: '保存等级' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname.endsWith('/user-alex') && method === 'PATCH' && body.tier === 'plus')).toBe(true));
    await waitFor(() => expect(screen.getByRole('button', { name: '手动重算等级' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '手动重算等级' }));
    await waitFor(() => expect(screen.getByText(/本次重算.*upgrade/)).toBeVisible());
    expect(screen.getByText(/合格等级 advanced/)).toBeVisible();
    const history = screen.getByRole('list', { name: '等级历史' });
    await waitFor(() => expect(history).toHaveTextContent('月度升级'));
    expect(history).toHaveTextContent('管理员手动调整');

    fireEvent.click(tabs[2]);
    await waitFor(() => expect(screen.getByRole('button', { name: '保存授信调整' })).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: '永久覆盖额度（留空清除）' }), { target: { value: '2000' } });
    fireEvent.click(screen.getByRole('button', { name: '保存授信调整' }));
    const mfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    fireEvent.click(await within(mfa).findByRole('button', { name: '开始验证' }));
    fireEvent.change(await within(mfa).findByRole('textbox', { name: '验证器应用中的验证码' }), { target: { value: '123456' } });
    fireEvent.click(within(mfa).getByRole('button', { name: '验证并继续' }));
    await waitFor(() => expect(creditCalls).toBe(2));
    const creditRequests = requests.filter(({ url, method }) => url.pathname.endsWith('/credit') && method === 'PATCH');
    expect(creditRequests).toHaveLength(2);
    expect(creditRequests[0].body).toMatchObject({ overrideLimit: 2000 });
    expect(creditRequests[1].body).toMatchObject({ overrideLimit: 2000, stepUpToken: 'mfa-grant' });
  });

  it('patches a null credit account with finance.write without a credit GET', async () => {
    const mutations: RequestRecord[] = [];
    const { drawer, requests } = await openDrawer({
      permissions: ['customers.read', 'customers.write', 'finance.write'],
      detail: detailFixture({ creditAccount: null }),
      onMutation: (request) => { mutations.push(request); return jsonResponse({ account: null }); },
    });
    fireEvent.click(within(drawer).getAllByRole('tab')[2]);
    fireEvent.change(screen.getByRole('textbox', { name: '永久覆盖额度（留空清除）' }), { target: { value: '2000' } });
    fireEvent.click(screen.getByRole('button', { name: '保存授信调整' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname.endsWith('/credit') && method === 'PATCH' && body.overrideLimit === 2000)).toBe(true));
    expect(requests.some(({ url, method }) => url.pathname.endsWith('/credit') && method === 'GET')).toBe(false);
  });

  it('clears a template with explicit null and keeps the audit timeline visible', async () => {
    const mutations: RequestRecord[] = [];
    const { drawer } = await openDrawer({
      permissions: ['customers.read', 'customers.write', 'pricing.read', 'pricing.write'],
      onMutation: (request) => { mutations.push(request); return jsonResponse({ user: detailFixture({ sourceTemplateId: null, sourceTemplateName: null }) }); },
    });
    const tabs = within(drawer).getAllByRole('tab');
    fireEvent.click(tabs[3]);
    expect(screen.getByText('customer.created')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '清除模板' }));
    const clearTemplate = screen.getByRole('dialog', { name: '清除价格模板？' });
    fireEvent.click(within(clearTemplate).getByRole('button', { name: '清除模板' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname.endsWith('/user-alex') && method === 'PATCH' && body.sourceTemplateId === null)).toBe(true));
  });

  it('shows 审核 vs 详情 buttons, auto-opens from query params, guards incomplete approval, and wires org/research-group controls', async () => {
    const mutations: RequestRecord[] = [];
    const formalPending = userFixture({ id: 'user-formal', name: 'Formal Pending', approvalStatus: 'pending', registrationStage: 'formal', isNewUser: true, piLab: 'Li Lab' });
    const stage1Pending = userFixture({ id: 'user-stage1', name: 'Stage1 Pending', approvalStatus: 'pending', registrationStage: 'email_verified', isNewUser: true, phone: null, institutionName: null, institutionUnit: null, piLab: null });

    window.history.replaceState({}, '', '/admin/users?approvalStatus=pending&registrationStage=formal&deactivated=active&userId=user-formal');
    installApi({
      permissions: ['customers.read', 'customers.write', 'organizations.read', 'organizations.write', 'points.write'],
      meta: { ...meta, groups: [{ id: 'group-a', name: 'A 研究组', status: 'active' }] },
      lists: new Map([
        ['page=1&pageSize=25&approvalStatus=pending&registrationStage=formal&deactivated=active', listFixture([formalPending])],
        ['page=1&pageSize=25', listFixture([formalPending, stage1Pending])],
      ]),
      detail: detailFixture({
        id: 'user-formal',
        name: 'Formal Pending',
        approvalStatus: 'pending',
        registrationStage: 'formal',
        isNewUser: true,
        emailVerified: '2026-12-16T08:00:00.000Z',
        phoneVerifiedAt: '2026-12-16T08:05:00.000Z',
        legalAcceptedAt: '2026-12-16T08:00:00.000Z',
        profileCompletedAt: '2026-12-16T08:05:00.000Z',
        group: null,
        groupRole: null,
        organizationCreationGrant: null,
      }),
      onMutation: (request) => {
        mutations.push(request);
        return jsonResponse({ ok: true, user: detailFixture({ id: 'user-formal', name: 'Formal Pending' }) });
      },
    });

    render(<AdminUsersPage />);
    expect(await screen.findByRole('button', { name: '审核' })).toBeInTheDocument();
    const autoDrawer = await screen.findByRole('dialog', { name: 'Formal Pending' });
    await waitFor(() => expect(screen.getByTestId('user-detail-profile-tab')).toBeVisible());
    expect(within(autoDrawer).getAllByRole('button', { name: '通过审核' })[0]).toBeEnabled();
    expect(within(autoDrawer).getByRole('button', { name: '拒绝审核' })).toBeEnabled();

    fireEvent.click(within(autoDrawer).getAllByRole('button', { name: '通过审核' })[0]);
    const approveDialog = screen.getByRole('dialog', { name: '通过账号审核？' });
    fireEvent.click(within(approveDialog).getByRole('button', { name: '确认操作' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/users/user-formal' && method === 'PATCH' && body.approvalStatus === 'approved')).toBe(true));

    fireEvent.click(within(autoDrawer).getAllByRole('tab')[3]);
    expect(within(autoDrawer).getByText('未授权创建组织')).toBeVisible();
    const grantBtn = within(autoDrawer).getByRole('button', { name: '授权创建组织' });
    await waitFor(() => expect(grantBtn).toBeEnabled());
    fireEvent.click(grantBtn);
    const grantDialog = await screen.findByRole('dialog', { name: '授权创建组织？' });
    fireEvent.click(within(grantDialog).getByRole('button', { name: '确认授权' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/organizations' && method === 'PATCH' && body.userId === 'user-formal' && body.allowed === true)).toBe(true));

    const newGroupInput = within(autoDrawer).getByRole('textbox', { name: '为该用户新建研究组（设为负责人）' });
    await waitFor(() => expect(newGroupInput).toBeEnabled());
    fireEvent.change(newGroupInput, { target: { value: 'New PI Group' } });
    fireEvent.click(within(autoDrawer).getByRole('button', { name: '设为负责人并创建' }));
    const createGroupDialog = await screen.findByRole('dialog', { name: '创建研究组「New PI Group」？' });
    fireEvent.click(within(createGroupDialog).getByRole('button', { name: '确认创建' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/research-groups' && method === 'POST' && body.name === 'New PI Group' && body.ownerUserId === 'user-formal')).toBe(true));

    const joinSelect = within(autoDrawer).getByRole('combobox', { name: '加入已有研究组（设为成员）' });
    await waitFor(() => expect(joinSelect).toBeEnabled());
    fireEvent.change(joinSelect, { target: { value: 'group-a' } });
    fireEvent.click(within(autoDrawer).getByRole('button', { name: '加入研究组' }));
    const joinDialog = await screen.findByRole('dialog', { name: '加入研究组「A 研究组」？' });
    fireEvent.click(within(joinDialog).getByRole('button', { name: '确认加入' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/research-groups/group-a' && method === 'PATCH' && body.action === 'add_member' && body.userId === 'user-formal')).toBe(true));

    cleanup();
    window.history.replaceState({}, '', '/admin/users');
    await openDrawer({
      permissions: ['customers.read', 'customers.write', 'organizations.read', 'organizations.write', 'points.write'],
      lists: new Map([['page=1&pageSize=25', listFixture([stage1Pending])]]),
      detail: detailFixture({
        id: 'user-stage1',
        name: 'Stage1 Pending',
        approvalStatus: 'pending',
        registrationStage: 'email_verified',
        isNewUser: true,
        phone: null,
        institutionName: null,
        institutionUnit: null,
        piLab: null,
        group: { id: 'group-pending', name: 'Pending Group', status: 'pending' },
        groupRole: 'owner',
        organizationCreationGrant: { grantedAt: '2026-12-16T09:00:00.000Z', grantedBy: { id: 'op', name: 'Admin', email: 'op@example.test' } },
      }),
      onMutation: (request) => {
        mutations.push(request);
        return jsonResponse({ ok: true });
      },
    });
    expect(screen.getByRole('button', { name: '详情' })).toBeInTheDocument();
    const stage1Drawer = screen.getByRole('dialog', { name: 'Stage1 Pending' });
    expect(within(stage1Drawer).getByText(/尚未提交手机号与机构资料/)).toBeVisible();
    for (const approveBtn of within(stage1Drawer).getAllByRole('button', { name: '通过审核' })) {
      expect(approveBtn).toBeDisabled();
    }
    expect(within(stage1Drawer).getByRole('button', { name: '拒绝审核' })).toBeEnabled();

    fireEvent.click(within(stage1Drawer).getAllByRole('tab')[3]);
    expect(within(stage1Drawer).getByText('已授权创建组织')).toBeVisible();
    expect(within(stage1Drawer).getByRole('button', { name: '撤销创建授权' })).toBeEnabled();
    fireEvent.click(within(stage1Drawer).getByRole('button', { name: '通过建组审核' }));
    const approveGroupDialog = screen.getByRole('dialog', { name: '通过研究组「Pending Group」审核？' });
    fireEvent.click(within(approveGroupDialog).getByRole('button', { name: '确认通过' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname === '/api/admin/research-groups/group-pending' && method === 'PATCH' && body.action === 'approve')).toBe(true));
  });

  it('exposes contextual row actions, grouped overflow menu, and top-bar drawer approval actions', async () => {
    const pendingRow = userFixture({ id: 'user-pending', name: 'Pending Scholar', approvalStatus: 'pending', isNewUser: true, registrationStage: 'formal' });
    const approvedRow = userFixture({ id: 'user-approved', name: 'Approved Scholar', approvalStatus: 'approved', isNewUser: false });
    const mutations: RequestRecord[] = [];
    installApi({
      lists: new Map([['page=1&pageSize=25', listFixture([pendingRow, approvedRow])]]),
      detail: detailFixture(pendingRow),
      onMutation: (request) => {
        mutations.push(request);
        return jsonResponse({ user: detailFixture({ ...pendingRow, approvalStatus: 'approved', isNewUser: false }) });
      },
    });

    render(<AdminUsersPage />);
    await waitForUser('Pending Scholar');

    const pendingTr = screen.getByRole('button', { name: 'Pending Scholar' }).closest('tr')!;
    const approvedTr = screen.getByRole('button', { name: 'Approved Scholar' }).closest('tr')!;
    expect(within(pendingTr).getByRole('button', { name: '审核' })).toBeVisible();
    expect(within(approvedTr).getByRole('button', { name: '详情' })).toBeVisible();

    fireEvent.click(within(pendingTr).getByRole('button', { name: '更多操作' }));
    const rowMenu = within(pendingTr).getByRole('menu');
    fireEvent.click(within(rowMenu).getByRole('menuitem', { name: '临时冻结' }));
    const freezeDialog = screen.getByRole('dialog', { name: /冻结账户/ });
    fireEvent.click(within(freezeDialog).getByRole('button', { name: '确认操作' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname.endsWith('/user-pending') && method === 'PATCH' && body.isFrozen === true)).toBe(true));

    await waitFor(() => expect(within(pendingTr).getByRole('button', { name: '审核' })).toBeEnabled());
    fireEvent.click(within(pendingTr).getByRole('button', { name: '审核' }));
    const drawer = await screen.findByRole('dialog', { name: 'Pending Scholar' });
    await waitFor(() => expect(screen.getByTestId('user-detail-profile-tab')).toBeVisible());
    fireEvent.click(within(drawer).getAllByRole('button', { name: '通过审核' })[0]);
    const approveDialog = screen.getByRole('dialog', { name: '通过账号审核？' });
    fireEvent.click(within(approveDialog).getByRole('button', { name: '确认操作' }));
    await waitFor(() => expect(mutations.some(({ url, method, body }) => url.pathname.endsWith('/user-pending') && method === 'PATCH' && body.approvalStatus === 'approved')).toBe(true));
  });
});
