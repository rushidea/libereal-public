import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import type { Prisma } from '@prisma/client';
import { pointsPagination } from '../pagination';

const logFamilies: Record<string, string[]> = {
  earn: ['earn', 'order_credit', 'order_rebate_pending', 'order_rebate_settled', 'topup_alipay', 'topup_cash_wallet', 'cash_topup_alipay'],
  inject: ['admin_inject', 'admin_inject_reverse', 'topup_cash_wallet', 'cash_topup_alipay'],
  redeem: ['redeem', 'redemption', 'order_redeem', 'order_cash_wallet_redeem', 'order_cash_wallet_pay', 'order_rebate_expire'],
  refund: ['refund', 'redemption_refund', 'order_redeem_refund', 'order_cash_wallet_refund', 'order_rebate_clawback'],
};

const orderBy = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.PointsLogOrderByWithRelationInput[];

type UserLogWithUser = Prisma.PointsLogGetPayload<{
  include: { user: { select: { name: true; email: true } } };
}>;

type GroupLogWithRelations = Prisma.GroupPointsLogGetPayload<{
  include: { actor: { select: { name: true; email: true } }; group: { select: { name: true } } };
}>;

type MergedKey = { source: 'user' | 'group'; id: string; createdAt: Date };

function buildGroupTypesFilter(type: string): string[] {
  if (Object.hasOwn(logFamilies, type)) {
    const family = logFamilies[type];
    return [...family, ...family.map((t) => `group_${t}`)];
  }
  return type.startsWith('group_') ? [type, type.slice(6)] : [type, `group_${type}`];
}

function buildGroupWhere(
  params: { userId: string | null; walletTypeParam: string | null; q: string | undefined; type: string | null },
  includeTypeFilter: boolean,
): Prisma.GroupPointsLogWhereInput {
  const { userId, walletTypeParam, q, type } = params;
  return {
    ...(userId ? { actorUserId: userId } : {}),
    ...(walletTypeParam && walletTypeParam !== 'all' ? { walletType: walletTypeParam } : {}),
    ...(includeTypeFilter && type ? { type: { in: buildGroupTypesFilter(type) } } : {}),
    ...(q
      ? {
          OR: [
            { actorUserId: { contains: q } },
            { actor: { email: { contains: q } } },
            { actor: { name: { contains: q } } },
            { reason: { contains: q } },
            { group: { name: { contains: q } } },
          ],
        }
      : {}),
  };
}

async function resolveUndoneIds(logs: UserLogWithUser[]): Promise<Set<string>> {
  const adjustmentIds = logs.filter((log) => log.type === 'admin_adjust').map((log) => log.id);
  if (adjustmentIds.length === 0) return new Set();
  const undoneLogs = await prisma.pointsLog.findMany({
    where: {
      type: 'admin_undo',
      OR: [{ undoOfId: { in: adjustmentIds } }, { relatedId: { in: adjustmentIds } }],
    },
    select: { undoOfId: true, relatedId: true },
  });
  return new Set(
    undoneLogs.flatMap((log) => [log.undoOfId, log.relatedId]).filter((id): id is string => Boolean(id)),
  );
}

function serializeUserLog(l: UserLogWithUser, undoneIds: Set<string>) {
  return {
    id: l.id,
    userId: l.userId,
    delta: l.delta,
    type: l.type,
    walletType: l.walletType,
    expiresAt: l.expiresAt,
    reason: l.reason,
    relatedId: l.relatedId,
    undoOfId: l.undoOfId,
    isUndone: undoneIds.has(l.id),
    adminEmail: l.adminEmail,
    createdAt: l.createdAt,
    userName: l.user?.name ?? null,
    userEmail: l.user?.email ?? '',
  };
}

function serializeGroupLog(entry: GroupLogWithRelations) {
  const { actor, group, actorUserId, ...log } = entry;
  return {
    ...log,
    type: log.type.startsWith('group_') ? log.type : `group_${log.type}`,
    groupName: group.name,
    userId: actorUserId ?? '',
    userName: actor?.name ?? null,
    userEmail: actor?.email ?? '',
    undoOfId: null,
    isUndone: false,
  };
}

function compareLogKeysDesc(a: MergedKey, b: MergedKey): number {
  const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
  if (timeDiff !== 0) return timeDiff;
  if (b.id > a.id) return 1;
  if (b.id < a.id) return -1;
  return 0;
}

export async function GET(req: NextRequest) {
  const user = await requireAdmin('points.read');
  if (user instanceof NextResponse) return user;

  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    const type = searchParams.get('type');
    const walletTypeParam = searchParams.get('walletType');
    const q = searchParams.get('q')?.trim();
    const { page, pageSize, skip } = pointsPagination(searchParams);

    if (
      walletTypeParam &&
      walletTypeParam !== 'all' &&
      walletTypeParam !== 'rebate_points' &&
      walletTypeParam !== 'cash_wallet' &&
      walletTypeParam !== 'legacy'
    ) {
      return NextResponse.json({ error: 'walletType 参数无效' }, { status: 400 });
    }

    if (type === 'group') {
      const groupWhere = buildGroupWhere({ userId, walletTypeParam, q, type }, false);
      const [entries, total] = await Promise.all([
        prisma.groupPointsLog.findMany({
          where: groupWhere,
          orderBy,
          skip,
          take: pageSize,
          include: { actor: { select: { name: true, email: true } }, group: { select: { name: true } } },
        }),
        prisma.groupPointsLog.count({ where: groupWhere }),
      ]);
      return NextResponse.json({ logs: entries.map(serializeGroupLog), total, page, pageSize });
    }

    const userWhere: Prisma.PointsLogWhereInput = {};
    if (userId) userWhere.userId = userId;
    if (walletTypeParam && walletTypeParam !== 'all') {
      userWhere.walletType = walletTypeParam;
    }
    if (type) userWhere.type = Object.hasOwn(logFamilies, type) ? { in: logFamilies[type] } : type;
    if (q) {
      userWhere.OR = [
        { userId: { contains: q } },
        { reason: { contains: q } },
        { user: { email: { contains: q } } },
        { user: { name: { contains: q } } },
      ];
    }

    const groupWhere = buildGroupWhere({ userId, walletTypeParam, q, type }, true);
    const [userTotal, groupTotal] = await Promise.all([
      prisma.pointsLog.count({ where: userWhere }),
      prisma.groupPointsLog.count({ where: groupWhere }),
    ]);
    const total = userTotal + groupTotal;

    if (skip >= total) {
      return NextResponse.json({ logs: [], total, page, pageSize });
    }

    if (groupTotal === 0) {
      const logs = await prisma.pointsLog.findMany({
        where: userWhere,
        orderBy,
        skip,
        take: pageSize,
        include: { user: { select: { name: true, email: true } } },
      });
      const undoneIds = await resolveUndoneIds(logs);
      return NextResponse.json({
        logs: logs.map((l) => serializeUserLog(l, undoneIds)),
        total,
        page,
        pageSize,
      });
    }

    if (userTotal === 0) {
      const entries = await prisma.groupPointsLog.findMany({
        where: groupWhere,
        orderBy,
        skip,
        take: pageSize,
        include: { actor: { select: { name: true, email: true } }, group: { select: { name: true } } },
      });
      return NextResponse.json({ logs: entries.map(serializeGroupLog), total, page, pageSize });
    }

    const [userKeys, groupKeys] = await Promise.all([
      prisma.pointsLog.findMany({
        where: userWhere,
        orderBy,
        take: Math.min(userTotal, skip + pageSize),
        select: { id: true, createdAt: true },
      }),
      prisma.groupPointsLog.findMany({
        where: groupWhere,
        orderBy,
        take: Math.min(groupTotal, skip + pageSize),
        select: { id: true, createdAt: true },
      }),
    ]);

    const mergedKeys: MergedKey[] = [
      ...userKeys.map((k) => ({ source: 'user' as const, id: k.id, createdAt: k.createdAt })),
      ...groupKeys.map((k) => ({ source: 'group' as const, id: k.id, createdAt: k.createdAt })),
    ].sort(compareLogKeysDesc);

    const pageKeys = mergedKeys.slice(skip, skip + pageSize);
    const pageUserIds = pageKeys.filter((k) => k.source === 'user').map((k) => k.id);
    const pageGroupIds = pageKeys.filter((k) => k.source === 'group').map((k) => k.id);

    const [userRows, groupRows] = await Promise.all([
      pageUserIds.length > 0
        ? prisma.pointsLog.findMany({
            where: { id: { in: pageUserIds } },
            include: { user: { select: { name: true, email: true } } },
          })
        : Promise.resolve([]),
      pageGroupIds.length > 0
        ? prisma.groupPointsLog.findMany({
            where: { id: { in: pageGroupIds } },
            include: { actor: { select: { name: true, email: true } }, group: { select: { name: true } } },
          })
        : Promise.resolve([]),
    ]);

    const undoneIds = await resolveUndoneIds(userRows);
    const userById = new Map(userRows.map((row) => [row.id, serializeUserLog(row, undoneIds)]));
    const groupById = new Map(groupRows.map((row) => [row.id, serializeGroupLog(row)]));

    const logs = pageKeys
      .map((k) => (k.source === 'user' ? userById.get(k.id) : groupById.get(k.id)))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);

    return NextResponse.json({ logs, total, page, pageSize });
  } catch (err) {
    console.error('[admin/points/logs]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
