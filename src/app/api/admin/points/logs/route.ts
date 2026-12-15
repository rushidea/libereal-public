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
    const orderBy = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.PointsLogOrderByWithRelationInput[];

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
      const where: Prisma.GroupPointsLogWhereInput = {
        ...(userId ? { actorUserId: userId } : {}),
        ...(walletTypeParam && walletTypeParam !== 'all' ? { walletType: walletTypeParam } : {}),
        ...(q ? { OR: [
          { actorUserId: { contains: q } },
          { actor: { email: { contains: q } } },
          { actor: { name: { contains: q } } },
          { reason: { contains: q } },
          { group: { name: { contains: q } } },
        ] } : {}),
      };
      const [entries, total] = await Promise.all([
        prisma.groupPointsLog.findMany({
          where, orderBy, skip, take: pageSize,
          include: { actor: { select: { name: true, email: true } }, group: { select: { name: true } } },
        }),
        prisma.groupPointsLog.count({ where }),
      ]);
      const logs = entries.map(({ actor, group, actorUserId, ...log }) => ({
        ...log,
        type: log.type.startsWith('group_') ? log.type : `group_${log.type}`,
        groupName: group.name,
        userId: actorUserId ?? '',
        userName: actor?.name ?? null,
        userEmail: actor?.email ?? '',
        undoOfId: null,
        isUndone: false,
      }));
      return NextResponse.json({ logs, total, page, pageSize });
    }

    const where: Prisma.PointsLogWhereInput = {};
    if (userId) where.userId = userId;
    if (walletTypeParam && walletTypeParam !== 'all') {
      where.walletType = walletTypeParam;
    }
    if (type) where.type = Object.hasOwn(logFamilies, type) ? { in: logFamilies[type] } : type;
    if (q) where.OR = [
      { userId: { contains: q } },
      { reason: { contains: q } },
      { user: { email: { contains: q } } },
      { user: { name: { contains: q } } },
    ];

    const [logs, total] = await Promise.all([
      prisma.pointsLog.findMany({
        where, orderBy, skip, take: pageSize,
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.pointsLog.count({ where }),
    ]);

    const adjustmentIds = logs.filter((log) => log.type === 'admin_adjust').map((log) => log.id);
    const undoneLogs = adjustmentIds.length === 0
      ? []
      : await prisma.pointsLog.findMany({
          where: {
            type: 'admin_undo',
            OR: [
              { undoOfId: { in: adjustmentIds } },
              { relatedId: { in: adjustmentIds } },
            ],
          },
          select: { undoOfId: true, relatedId: true },
        });
    const undoneIds = new Set(
      undoneLogs.flatMap((log) => [log.undoOfId, log.relatedId]).filter((id): id is string => Boolean(id)),
    );
    const flat = logs.map((l) => ({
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
    }));

    return NextResponse.json({ logs: flat, total, page, pageSize });
  } catch (err) {
    console.error('[admin/points/logs]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
