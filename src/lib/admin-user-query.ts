import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { creditLimitForAccount, retentionProgress, spend24mByUser } from '@/lib/customer-credit';

const organizationSelect = { id: true, name: true, status: true } as const;
const creditAccountSelect = {
  id: true, baseLimit: true, overrideLimit: true, temporaryLimit: true, temporaryUntil: true,
  usedAmount: true, status: true, statusSource: true, paymentTermDays: true, manuallyUnlockedAt: true,
} as const;
const baseUserSelect = {
  id: true, name: true, email: true, role: true, phone: true, identity: true,
  institution: true, department: true, institutionType: true, institutionName: true,
  institutionUnit: true, institutionFacility: true, school: true, college: true,
  major: true, building: true, piLab: true, affiliatedLab: true,
  approvalStatus: true, isNewUser: true, isFrozen: true, isBlacklisted: true,
  registrationStage: true, profileCompletedAt: true,
  kycStatus: true, kycDocType: true, kycVerifiedAt: true, kycRejectReason: true, kycReviewedBy: true,
  emailVerified: true, phoneVerifiedAt: true, legalAcceptedAt: true,
  deactivatedAt: true, deactivatedReason: true, tier: true, tierBelowSince: true, tierEvaluatedAt: true,
  points: true, rebatePoints: true, pendingRebatePoints: true, cashWalletCents: true,
  sourceTemplateId: true, createdAt: true, updatedAt: true,
  ownedOrganizations: { where: { status: 'active' }, select: organizationSelect, orderBy: { id: 'asc' } },
  organizationMemberships: {
    where: { status: 'active' }, orderBy: { organizationId: 'asc' },
    select: { organization: { select: organizationSelect } },
  },
  researchGroupMembership: { select: { role: true, group: { select: { id: true, name: true, status: true } } } },
  securitySessions: { select: { lastSeenAt: true }, orderBy: { lastSeenAt: 'desc' }, take: 1 },
} satisfies Prisma.UserSelect;

const financeUserSelect = {
  ...baseUserSelect,
  creditAccount: { select: creditAccountSelect },
} satisfies Prisma.UserSelect;

type FinanceUserRow = Prisma.UserGetPayload<{ select: typeof financeUserSelect }>;
type UserRow = Omit<FinanceUserRow, 'creditAccount'> & { creditAccount?: FinanceUserRow['creditAccount'] | null };

function userSelect(canReadFinance: boolean) {
  return canReadFinance ? financeUserSelect : baseUserSelect;
}

export function userSearch(q: string): Prisma.UserWhereInput {
  const match = { contains: q };
  return { OR: [
    { name: match }, { email: match }, { phone: match }, { id: match },
    { institution: match }, { institutionName: match }, { institutionUnit: match },
    { school: match }, { department: match }, { college: match }, { piLab: match },
  ] };
}

function overdue(now: Date): Prisma.AccountReceivableWhereInput {
  return { OR: [{ status: 'overdue' }, { status: 'open', dueAt: { lt: now } }] };
}

export function adminUserReadAccess(permissions: readonly string[]) {
  return {
    canReadFinance: permissions.includes('finance.read'),
    canReadSpend: permissions.some(p => p === 'finance.read' || p === 'orders.read' || p === 'pricing.read'),
    canReadOrganizations: permissions.includes('organizations.read') || permissions.includes('organizations.write'),
  };
}

type AdminUserQueryOptions = ReturnType<typeof adminUserReadAccess>;

export function pendingUserReviewWhere(): Prisma.UserWhereInput {
  return {
    deactivatedAt: null,
    OR: [
      { approvalStatus: 'pending', registrationStage: 'formal' },
      { kycStatus: 'pending' },
    ],
  };
}

function filters(params: URLSearchParams, now: Date, canReadFinance: boolean): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [];
  const q = (params.get('q') || params.get('search') || '').trim();
  if (q) and.push({ OR: [
    userSearch(q),
    { organizationMemberships: { some: { status: 'active', organization: { name: { contains: q } } } } },
    { ownedOrganizations: { some: { status: 'active', name: { contains: q } } } },
  ] });
  if (params.get('reviewQueue') === 'pending') {
    and.push(pendingUserReviewWhere());
  }
  for (const field of ['approvalStatus', 'tier', 'role', 'sourceTemplateId', 'registrationStage'] as const) {
    const value = params.get(field) || (field === 'role' && params.get('userType'));
    if (value && value !== 'all') and.push({ [field]: value });
  }
  const org = params.get('organizationId');
  if (org && org !== 'all') and.push({ OR: [
    { organizationMemberships: { some: { organizationId: org, status: 'active' } } },
    { ownedOrganizations: { some: { id: org, status: 'active' } } },
  ] });
  const frozen = params.get('frozen');
  if (frozen === 'true' || frozen === 'false') and.push({ isFrozen: frozen === 'true' });
  // Default "all" includes deactivated accounts so they can be found and reactivated.
  const state = params.get('deactivated');
  if (state === 'active' || state === 'deactivated') and.push({ deactivatedAt: state === 'active' ? null : { not: null } });
  if (params.get('inRetention') === 'true') and.push({ tierBelowSince: { not: null } });
  if (canReadFinance) {
    const credit = params.get('creditStatus');
    const due = params.get('overdue');
    if (credit === 'suspended' || due === 'suspended') and.push({ creditAccount: { status: { in: ['paused', 'overdue_hold'] } } });
    if (credit === 'normal' || due === 'normal') and.push({
      OR: [{ creditAccount: null }, { creditAccount: { status: 'active' } }], receivables: { none: overdue(now) },
    });
    if (credit === 'overdue' || due === 'true' || due === 'overdue') and.push({ receivables: { some: overdue(now) } });
    if (due === 'false') and.push({ receivables: { none: overdue(now) } });
  }
  return { AND: and };
}

// Cards describe the whole directory. The separate pagination total follows all filters.
async function directoryStats(now: Date, canReadFinance: boolean) {
  const count = (where: Prisma.UserWhereInput) => prisma.user.count({ where });
  const overdueCreditCount = canReadFinance
    ? count({ receivables: { some: overdue(now) } })
    : Promise.resolve(null);
  const [total, pendingApproval, readyForReview, pendingProfile, frozen, deactivated, overdueCredit, inRetention] = await Promise.all([
    count({}),
    count({ approvalStatus: 'pending' }),
    count(pendingUserReviewWhere()),
    count({ approvalStatus: 'pending', registrationStage: 'email_verified', deactivatedAt: null }),
    count({ isFrozen: true }),
    count({ deactivatedAt: { not: null } }), overdueCreditCount,
    count({ tierBelowSince: { not: null } }),
  ]);
  return { total, pendingApproval, readyForReview, pendingProfile, frozen, deactivated, overdueCredit, inRetention };
}

async function enrich(rows: UserRow[], now: Date, options: AdminUserQueryOptions) {
  if (!rows.length) return [];
  const { canReadFinance, canReadSpend } = options;
  const ids = rows.map(row => row.id);
  const templateIds = rows.flatMap(row => row.sourceTemplateId ? [row.sourceTemplateId] : []);
  const [templates, spend, overdueAmounts] = await Promise.all([
    prisma.discountTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, name: true } }),
    canReadSpend ? spend24mByUser(prisma, ids, now) : Promise.resolve(new Map<string, number>()),
    canReadFinance ? prisma.accountReceivable.groupBy({
      by: ['userId'], where: { userId: { in: ids }, ...overdue(now) }, _sum: { amount: true },
    }) : Promise.resolve([]),
  ]);
  const names = new Map(templates.map(t => [t.id, t.name]));
  const balances = new Map(overdueAmounts.map(r => [r.userId, r._sum.amount ?? 0]));
  return rows.map(({ creditAccount = null, organizationMemberships, ownedOrganizations, researchGroupMembership, securitySessions, ...row }) => {
    const limit = canReadFinance && creditAccount ? creditLimitForAccount(creditAccount, now) : null;
    const overdueBalance = canReadFinance ? balances.get(row.id) ?? 0 : null;
    return {
      ...row, deactivated: row.deactivatedAt !== null, pointsBalance: row.points,
      spend24m: canReadSpend ? spend.get(row.id) ?? 0 : null,
      ...retentionProgress(row.tierBelowSince, row.tierEvaluatedAt ?? now),
      sourceTemplateName: row.sourceTemplateId ? names.get(row.sourceTemplateId) ?? null : null,
      organization: ownedOrganizations[0] ?? organizationMemberships[0]?.organization ?? null,
      isOrganizationLeader: ownedOrganizations.length > 0,
      group: researchGroupMembership?.group ?? null,
      groupRole: researchGroupMembership?.role ?? null,
      lastLoginAt: securitySessions[0]?.lastSeenAt ?? null, overdueBalance,
      creditAccount: canReadFinance && creditAccount && limit !== null ? {
        ...creditAccount, limit, effectiveLimit: limit, used: creditAccount.usedAmount,
        availableAmount: limit - creditAccount.usedAmount, overdueBalance,
      } : null,
    };
  });
}

export async function listAdminUsers(params: URLSearchParams, options: AdminUserQueryOptions = adminUserReadAccess([])) {
  const { canReadFinance } = options;
  const now = new Date();
  const page = Math.min(10_000_000, Math.max(1, parseInt(params.get('page') || '', 10) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(params.get('pageSize') || '', 10) || 25));
  const where = filters(params, now, canReadFinance);
  const rowsPromise = prisma.user.findMany({
    where, select: userSelect(canReadFinance), orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip: (page - 1) * pageSize, take: pageSize,
  });
  const [rows, total, stats] = await Promise.all([
    rowsPromise,
    prisma.user.count({ where }), directoryStats(now, canReadFinance),
  ]);
  return { users: await enrich(rows, now, options), total, page, pageSize, stats };
}

export async function adminUserDetail(id: string, options: AdminUserQueryOptions = adminUserReadAccess([])) {
  const { canReadFinance, canReadSpend, canReadOrganizations } = options;
  const row: UserRow | null = await prisma.user.findUnique({ where: { id }, select: userSelect(canReadFinance) });
  if (!row) return null;
  const now = new Date();
  const receivablesQuery = canReadFinance
    ? prisma.accountReceivable.findMany({ where: { userId: id, status: { in: ['open', 'overdue'] } }, orderBy: { dueAt: 'asc' } })
    : Promise.resolve([]);
  const orgGrantQuery = canReadOrganizations
    ? prisma.organizationCreationGrant.findUnique({
      where: { userId: id },
      select: {
        createdAt: true,
        grantedBy: { select: { id: true, name: true, email: true } },
      },
    })
    : Promise.resolve(null);
  const auditWhere: Prisma.AuditLogWhereInput = canReadFinance && row.creditAccount
    ? { OR: [
      { targetType: 'User', targetId: id },
      { targetType: 'CreditAccount', targetId: row.creditAccount.id },
    ] }
    : { targetType: 'User', targetId: id };
  const [[user], tierHistoryRows, receivables, auditLogs, orgGrant, kycSubmissions] = await Promise.all([
    enrich([row], now, options),
    prisma.userTierHistory.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    receivablesQuery,
    prisma.auditLog.findMany({
      where: auditWhere,
      orderBy: { createdAt: 'desc' }, take: 20,
      // Historical snapshots and free-text metadata may contain sensitive fields.
      select: { id: true, actorId: true, action: true, resource: true, createdAt: true },
    }),
    orgGrantQuery,
    prisma.kycSubmission.findMany({
      where: { userId: id },
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: {
        id: true,
        docType: true,
        status: true,
        captureSource: true,
        consentVersion: true,
        imageRelativePath: true,
        imageDeletedAt: true,
        imageDeleteAfterAt: true,
        reviewedAt: true,
        reviewedBy: true,
        reviewNote: true,
        triggerContext: true,
        createdAt: true,
      },
    }),
  ]);
  const organizations = new Map(row.ownedOrganizations.map(org => [org.id, { ...org, isLeader: true }]));
  for (const { organization } of row.organizationMemberships) {
    if (!organizations.has(organization.id)) organizations.set(organization.id, { ...organization, isLeader: false });
  }
  const tierHistory = tierHistoryRows.map(history => ({
    ...history, rollingSpend: canReadSpend ? history.rollingSpend : null,
  }));
  return {
    ...user,
    organizations: [...organizations.values()],
    organizationCreationGrant: orgGrant ? { grantedAt: orgGrant.createdAt, grantedBy: orgGrant.grantedBy } : null,
    tierHistory,
    receivables,
    auditLogs,
    kycSubmissions: kycSubmissions.map(({ imageRelativePath, ...rest }) => ({
      ...rest,
      hasImage: Boolean(imageRelativePath),
    })),
  };
}
