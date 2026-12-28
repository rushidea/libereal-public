import type { Prisma, PrismaClient } from '@prisma/client';
import {
  computeBluePointsTemporaryCredit,
  type BluePointsCreditSource,
} from '@/lib/credit-summary';
import { DEFAULT_TIER, TIERS } from '@/lib/discount';

type DbReader = Prisma.TransactionClient | PrismaClient;

export type PendingCashWalletDeduction = {
  personalCents?: number;
  groupCents?: number;
};

export type CreditAccountLimitLike = {
  baseLimit: number;
  overrideLimit: number | null;
  temporaryLimit: number;
  temporaryUntil: Date | string | null;
  usedAmount: number;
};

export type UserBluePointsCreditState = {
  bluePointsTemporaryLimit: number;
  bluePointsTemporaryLimitCents: number;
  bluePointsCreditSource: BluePointsCreditSource;
  personalCashWalletCents: number;
  groupId: string | null;
  groupActive: boolean;
  groupCashWalletCents: number;
  otherMembersGroupLockedCents: number;
  groupPoolCents: number;
  personalLockedCents: number;
  groupLockedCents: number;
  memberGroupBackedCents: number;
  spendablePersonalCashWalletCents: number;
  spendableGroupCashWalletCents: number;
};

export type GroupBluePointsLockState = {
  groupId: string;
  status: string;
  cashWalletCents: number;
  totalLockedCents: number;
  spendableCents: number;
  memberLocks: Array<{ userId: string; groupBackedCents: number }>;
};

const creditAccountLimitSelect = {
  baseLimit: true,
  overrideLimit: true,
  temporaryLimit: true,
  temporaryUntil: true,
  usedAmount: true,
} as const;

function toCents(amountYuan: number): number {
  return Math.round((amountYuan + Number.EPSILON) * 100);
}

function emptyBluePointsCreditState(): UserBluePointsCreditState {
  return {
    bluePointsTemporaryLimit: 0,
    bluePointsTemporaryLimitCents: 0,
    bluePointsCreditSource: 'none',
    personalCashWalletCents: 0,
    groupId: null,
    groupActive: false,
    groupCashWalletCents: 0,
    otherMembersGroupLockedCents: 0,
    groupPoolCents: 0,
    personalLockedCents: 0,
    groupLockedCents: 0,
    memberGroupBackedCents: 0,
    spendablePersonalCashWalletCents: 0,
    spendableGroupCashWalletCents: 0,
  };
}

export function permanentAndManualLimitCents(
  userTier: string | null | undefined,
  account: CreditAccountLimitLike | null | undefined,
  now = new Date(),
): number {
  const tierDefaultLimit = (TIERS.find((item) => item.name === userTier) ?? DEFAULT_TIER).creditLimit;
  const permanent = account ? (account.overrideLimit ?? account.baseLimit) : tierDefaultLimit;
  const rawUntil = account?.temporaryUntil ? new Date(account.temporaryUntil) : null;
  const validUntil = rawUntil && !Number.isNaN(rawUntil.getTime()) ? rawUntil : null;
  const manualTemp = validUntil && validUntil >= now ? (account?.temporaryLimit ?? 0) : 0;
  return Math.max(0, toCents(permanent + manualTemp));
}

export function computeMemberCollateralCents(input: {
  usedCents: number;
  permanentAndManualCents: number;
  personalCashWalletCents: number;
}): { blueBackedCents: number; groupBackedCents: number } {
  const blueBackedCents = Math.max(0, Math.round(input.usedCents) - Math.max(0, Math.round(input.permanentAndManualCents)));
  const personalCents = Math.max(0, Math.round(input.personalCashWalletCents));
  const groupBackedCents = personalCents >= blueBackedCents ? 0 : blueBackedCents;
  return { blueBackedCents, groupBackedCents };
}

type MemberRow = {
  userId: string;
  user: {
    tier: string;
    cashWalletCents: number;
    creditAccount: CreditAccountLimitLike | null;
  };
};

export function computeUserBluePointsCreditState(input: {
  userId: string;
  tier: string | null | undefined;
  personalCashWalletCents: number;
  creditAccount: CreditAccountLimitLike | null | undefined;
  group: { id: string; status: string; cashWalletCents: number } | null;
  groupMembers: readonly MemberRow[];
  now?: Date;
  pendingDeduction?: PendingCashWalletDeduction;
}): UserBluePointsCreditState {
  const now = input.now ?? new Date();
  const rawPersonalCents = Math.max(0, Math.round(input.personalCashWalletCents ?? 0));
  const pendingPersonal = Math.max(0, Math.round(input.pendingDeduction?.personalCents ?? 0));
  const personalCents = Math.max(0, rawPersonalCents - pendingPersonal);

  const groupActive = input.group?.status === 'active';
  const rawGroupCents = groupActive ? Math.max(0, Math.round(input.group!.cashWalletCents ?? 0)) : 0;
  const pendingGroup = Math.max(0, Math.round(input.pendingDeduction?.groupCents ?? 0));
  const groupCents = Math.max(0, rawGroupCents - pendingGroup);

  const selfPermCents = permanentAndManualLimitCents(input.tier, input.creditAccount, now);
  const selfUsedCents = Math.max(0, toCents(input.creditAccount?.usedAmount ?? 0));
  const selfCollateral = computeMemberCollateralCents({
    usedCents: selfUsedCents,
    permanentAndManualCents: selfPermCents,
    personalCashWalletCents: personalCents,
  });

  let otherMembersGroupLockedCents = 0;
  if (groupActive) {
    for (const member of input.groupMembers) {
      if (member.userId === input.userId) continue;
      const memberPermCents = permanentAndManualLimitCents(member.user.tier, member.user.creditAccount, now);
      const memberUsedCents = Math.max(0, toCents(member.user.creditAccount?.usedAmount ?? 0));
      const { groupBackedCents } = computeMemberCollateralCents({
        usedCents: memberUsedCents,
        permanentAndManualCents: memberPermCents,
        personalCashWalletCents: member.user.cashWalletCents ?? 0,
      });
      otherMembersGroupLockedCents += groupBackedCents;
    }
  }

  const totalGroupBackedCents = groupActive
    ? otherMembersGroupLockedCents + selfCollateral.groupBackedCents
    : 0;
  const groupLockedCents = groupActive ? Math.min(groupCents, totalGroupBackedCents) : 0;
  const groupPoolCents = groupActive ? Math.max(0, groupCents - otherMembersGroupLockedCents) : 0;

  const personalLockedCents =
    selfCollateral.blueBackedCents <= 0 || groupPoolCents >= selfCollateral.blueBackedCents
      ? 0
      : Math.min(personalCents, selfCollateral.blueBackedCents);

  const breakdown = computeBluePointsTemporaryCredit({
    personalCashWalletCents: personalCents,
    groupCashWalletCents: groupCents,
    groupStatus: groupActive ? 'active' : null,
    otherMembersGroupLockedCents,
  });

  return {
    bluePointsTemporaryLimit: breakdown.bluePointsTemporaryLimit,
    bluePointsTemporaryLimitCents: breakdown.bluePointsTemporaryLimitCents,
    bluePointsCreditSource: breakdown.bluePointsCreditSource,
    personalCashWalletCents: personalCents,
    groupId: input.group?.id ?? null,
    groupActive,
    groupCashWalletCents: groupCents,
    otherMembersGroupLockedCents,
    groupPoolCents,
    personalLockedCents,
    groupLockedCents,
    memberGroupBackedCents: groupActive ? selfCollateral.groupBackedCents : 0,
    spendablePersonalCashWalletCents: Math.max(0, personalCents - personalLockedCents),
    spendableGroupCashWalletCents: groupActive ? Math.max(0, groupCents - groupLockedCents) : 0,
  };
}

export async function resolveUserBluePointsCredit(
  db: DbReader,
  userId: string,
  options?: { now?: Date; pendingDeduction?: PendingCashWalletDeduction },
): Promise<UserBluePointsCreditState> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      tier: true,
      cashWalletCents: true,
      creditAccount: { select: creditAccountLimitSelect },
      researchGroupMembership: {
        select: {
          group: {
            select: { id: true, status: true, cashWalletCents: true },
          },
        },
      },
    },
  });
  if (!user) return emptyBluePointsCreditState();

  const group = user.researchGroupMembership?.group ?? null;
  const groupMembers = group && group.status === 'active'
    ? await db.researchGroupMember.findMany({
        where: { groupId: group.id },
        select: {
          userId: true,
          user: {
            select: {
              tier: true,
              cashWalletCents: true,
              creditAccount: { select: creditAccountLimitSelect },
            },
          },
        },
      })
    : [];

  return computeUserBluePointsCreditState({
    userId: user.id,
    tier: user.tier,
    personalCashWalletCents: user.cashWalletCents ?? 0,
    creditAccount: user.creditAccount,
    group,
    groupMembers,
    now: options?.now,
    pendingDeduction: options?.pendingDeduction,
  });
}

export async function resolveBatchUsersBluePointsCredit(
  db: DbReader,
  userIds: readonly string[],
  now = new Date(),
): Promise<Map<string, UserBluePointsCreditState>> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  const result = new Map<string, UserBluePointsCreditState>();
  if (uniqueIds.length === 0) return result;

  const users = await db.user.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      tier: true,
      cashWalletCents: true,
      creditAccount: { select: creditAccountLimitSelect },
      researchGroupMembership: {
        select: {
          group: {
            select: { id: true, status: true, cashWalletCents: true },
          },
        },
      },
    },
  });

  const activeGroupIds = [...new Set(
    users
      .map((u) => u.researchGroupMembership?.group)
      .filter((g): g is { id: string; status: string; cashWalletCents: number } => Boolean(g && g.status === 'active'))
      .map((g) => g.id),
  )];

  const membersByGroup = new Map<string, MemberRow[]>();
  if (activeGroupIds.length > 0) {
    const allMembers = await db.researchGroupMember.findMany({
      where: { groupId: { in: activeGroupIds } },
      select: {
        groupId: true,
        userId: true,
        user: {
          select: {
            tier: true,
            cashWalletCents: true,
            creditAccount: { select: creditAccountLimitSelect },
          },
        },
      },
    });
    for (const row of allMembers) {
      const list = membersByGroup.get(row.groupId);
      if (list) list.push(row);
      else membersByGroup.set(row.groupId, [row]);
    }
  }

  for (const user of users) {
    const group = user.researchGroupMembership?.group ?? null;
    const groupMembers = group && group.status === 'active'
      ? (membersByGroup.get(group.id) ?? [])
      : [];
    result.set(
      user.id,
      computeUserBluePointsCreditState({
        userId: user.id,
        tier: user.tier,
        personalCashWalletCents: user.cashWalletCents ?? 0,
        creditAccount: user.creditAccount,
        group,
        groupMembers,
        now,
      }),
    );
  }

  return result;
}

export async function resolveGroupBluePointsLock(
  db: DbReader,
  groupId: string,
  now = new Date(),
): Promise<GroupBluePointsLockState | null> {
  const group = await db.researchGroup.findUnique({
    where: { id: groupId },
    select: {
      id: true,
      status: true,
      cashWalletCents: true,
      members: {
        select: {
          userId: true,
          user: {
            select: {
              tier: true,
              cashWalletCents: true,
              creditAccount: { select: creditAccountLimitSelect },
            },
          },
        },
      },
    },
  });
  if (!group) return null;

  const cashWalletCents = Math.max(0, Math.round(group.cashWalletCents ?? 0));
  const memberLocks: Array<{ userId: string; groupBackedCents: number }> = [];
  let totalBackedCents = 0;

  if (group.status === 'active') {
    for (const member of group.members) {
      const permCents = permanentAndManualLimitCents(member.user.tier, member.user.creditAccount, now);
      const usedCents = Math.max(0, toCents(member.user.creditAccount?.usedAmount ?? 0));
      const { groupBackedCents } = computeMemberCollateralCents({
        usedCents,
        permanentAndManualCents: permCents,
        personalCashWalletCents: member.user.cashWalletCents ?? 0,
      });
      if (groupBackedCents > 0) {
        memberLocks.push({ userId: member.userId, groupBackedCents });
        totalBackedCents += groupBackedCents;
      }
    }
  }

  const totalLockedCents = group.status === 'active' ? Math.min(cashWalletCents, totalBackedCents) : 0;
  return {
    groupId: group.id,
    status: group.status,
    cashWalletCents,
    totalLockedCents,
    spendableCents: Math.max(0, cashWalletCents - totalLockedCents),
    memberLocks,
  };
}
