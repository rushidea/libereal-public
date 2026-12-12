import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { creditLimitForAccount, retentionProgress, spend24mByUser } from '@/lib/customer-credit';

const organizationSelect = { id: true, name: true, status: true } as const;
const userSelect = {
  id: true, name: true, email: true, role: true, phone: true, identity: true,
  institution: true, department: true, institutionType: true, institutionName: true,
  institutionUnit: true, institutionFacility: true, school: true, college: true,
  major: true, building: true, piLab: true, affiliatedLab: true,
  approvalStatus: true, isNewUser: true, isFrozen: true, isBlacklisted: true,
  deactivatedAt: true, deactivatedReason: true, tier: true, tierBelowSince: true, tierEvaluatedAt: true,
  points: true, sourceTemplateId: true, createdAt: true, updatedAt: true,
  creditAccount: { select: {
    id: true, baseLimit: true, overrideLimit: true, temporaryLimit: true, temporaryUntil: true,
    usedAmount: true, status: true, statusSource: true, paymentTermDays: true, manuallyUnlockedAt: true,
  } },
  ownedOrganizations: { where: { status: 'active' }, select: organizationSelect, orderBy: { id: 'asc' } },
  organizationMemberships: {
    where: { status: 'active' }, orderBy: { organizationId: 'asc' },
    select: { organization: { select: organizationSelect } },
  },
  researchGroupMembership: { select: { group: { select: { id: true, name: true } } } },
  securitySessions: { select: { lastSeenAt: true }, orderBy: { lastSeenAt: 'desc' }, take: 1 },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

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

function filters(params: URLSearchParams, now: Date): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [];
  const q = (params.get('q') || params.get('search') || '').trim();
  if (q) and.push(userSearch(q));
  for (const field of ['approvalStatus', 'tier', 'role', 'sourceTemplateId'] as const) {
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
  const credit = params.get('creditStatus');
  const due = params.get('overdue');
  if (credit === 'suspended' || due === 'suspended') and.push({ creditAccount: { status: { in: ['paused', 'overdue_hold'] } } });
  if (credit === 'normal' || due === 'normal') and.push({
    OR: [{ creditAccount: null }, { creditAccount: { status: 'active' } }], receivables: { none: overdue(now) },
  });
  if (credit === 'overdue' || due === 'true' || due === 'overdue') and.push({ receivables: { some: overdue(now) } });
  if (due === 'false') and.push({ receivables: { none: overdue(now) } });
  return { AND: and };
}

// Cards describe the whole directory. The separate pagination total follows all filters.
async function directoryStats(now: Date) {
  const count = (where: Prisma.UserWhereInput) => prisma.user.count({ where });
  const [total, pendingApproval, frozen, deactivated, overdueCredit, inRetention] = await Promise.all([
    count({}), count({ approvalStatus: 'pending' }), count({ isFrozen: true }),
    count({ deactivatedAt: { not: null } }), count({ receivables: { some: overdue(now) } }),
    count({ tierBelowSince: { not: null } }),
  ]);
  return { total, pendingApproval, frozen, deactivated, overdueCredit, inRetention };
}

async function enrich(rows: UserRow[], now: Date) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const templateIds = rows.flatMap(row => row.sourceTemplateId ? [row.sourceTemplateId] : []);
  const [templates, spend, overdueAmounts] = await Promise.all([
    prisma.discountTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, name: true } }),
    spend24mByUser(prisma, ids, now),
    prisma.accountReceivable.groupBy({
      by: ['userId'], where: { userId: { in: ids }, ...overdue(now) }, _sum: { amount: true },
    }),
  ]);
  const names = new Map(templates.map(t => [t.id, t.name]));
  const balances = new Map(overdueAmounts.map(r => [r.userId, r._sum.amount ?? 0]));
  return rows.map(({ creditAccount, organizationMemberships, ownedOrganizations, researchGroupMembership, securitySessions, ...row }) => {
    const limit = creditAccount && creditLimitForAccount(creditAccount, now);
    const overdueBalance = balances.get(row.id) ?? 0;
    return {
      ...row, deactivated: row.deactivatedAt !== null, pointsBalance: row.points,
      spend24m: spend.get(row.id) ?? 0, ...retentionProgress(row.tierBelowSince, row.tierEvaluatedAt ?? now),
      sourceTemplateName: row.sourceTemplateId ? names.get(row.sourceTemplateId) ?? null : null,
      organization: ownedOrganizations[0] ?? organizationMemberships[0]?.organization ?? null,
      isOrganizationLeader: ownedOrganizations.length > 0, group: researchGroupMembership?.group ?? null,
      lastLoginAt: securitySessions[0]?.lastSeenAt ?? null, overdueBalance,
      creditAccount: creditAccount && limit !== null ? {
        ...creditAccount, limit, effectiveLimit: limit, used: creditAccount.usedAmount,
        availableAmount: limit - creditAccount.usedAmount, overdueBalance,
      } : null,
    };
  });
}

export async function listAdminUsers(params: URLSearchParams) {
  const now = new Date();
  const page = Math.min(10_000_000, Math.max(1, parseInt(params.get('page') || '', 10) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(params.get('pageSize') || '', 10) || 25));
  const where = filters(params, now);
  const [rows, total, stats] = await Promise.all([
    prisma.user.findMany({ where, select: userSelect, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
    prisma.user.count({ where }), directoryStats(now),
  ]);
  return { users: await enrich(rows, now), total, page, pageSize, stats };
}

export async function adminUserDetail(id: string) {
  const row = await prisma.user.findUnique({ where: { id }, select: userSelect });
  if (!row) return null;
  const now = new Date();
  const [[user], tierHistory, receivables, auditLogs] = await Promise.all([
    enrich([row], now),
    prisma.userTierHistory.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.accountReceivable.findMany({ where: { userId: id, status: { in: ['open', 'overdue'] } }, orderBy: { dueAt: 'asc' } }),
    prisma.auditLog.findMany({
      where: { OR: [
        { targetType: 'User', targetId: id },
        ...(row.creditAccount ? [{ targetType: 'CreditAccount', targetId: row.creditAccount.id }] : []),
      ] },
      orderBy: { createdAt: 'desc' }, take: 20,
      // Historical snapshots and free-text metadata may contain sensitive fields.
      select: { id: true, actorId: true, action: true, resource: true, createdAt: true },
    }),
  ]);
  return { ...user, tierHistory, receivables, auditLogs };
}
