import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminPointsMutation } from '@/lib/admin-points-step-up';
import { writeAuditLog } from '@/lib/audit';
import { validatePointsTarget } from '@/lib/points';
import { defaultRebateExpiryAt } from '@/lib/points-dual-wallet-service';

interface UndoRequest {
  logId: string;
  stepUpToken?: string;
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export async function POST(req: NextRequest) {
  try {
    const body: UndoRequest = await req.json();
    const user = await requireAdminPointsMutation(typeof body.stepUpToken === 'string' ? body.stepUpToken.trim() : undefined);
    if (user instanceof NextResponse) return user;
    const { logId } = body;

    if (!logId) {
      return NextResponse.json({ error: 'logId required' }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const log = await tx.pointsLog.findUnique({
        where: { id: logId },
        select: { id: true, userId: true, delta: true, type: true, walletType: true, reason: true, undoOfId: true },
      });
      if (!log) return { status: 404 as const, error: '日志记录不存在' };
      if (log.walletType === 'cash_wallet') {
        return { status: 400 as const, error: '蓝色积分流水不支持此撤销操作' };
      }
      if (log.type !== 'admin_adjust') {
        return { status: 400 as const, error: '只能撤销管理员调整的积分' };
      }

      const existingUndo = await tx.pointsLog.findFirst({
        where: {
          type: 'admin_undo',
          OR: [
            { undoOfId: log.id },
            { relatedId: log.id },
          ],
        },
        select: { id: true },
      });
      if (log.undoOfId || existingUndo) {
        return { status: 409 as const, error: '这条积分调整已经撤销' };
      }

      const isRebate = log.walletType === 'rebate_points';
      const target = await tx.user.findUnique({
        where: { id: log.userId },
        select: { id: true, points: true, rebatePoints: true, email: true },
      });
      if (!target) return { status: 404 as const, error: '用户不存在' };

      const currentBalance = isRebate ? target.rebatePoints : target.points;
      const reverseDelta = -log.delta;
      const newPoints = currentBalance + reverseDelta;
      if (newPoints < 0) {
        return { status: 400 as const, error: '撤销后积分为负，不允许' };
      }
      const targetCheck = validatePointsTarget(newPoints);
      if (!targetCheck.valid) {
        return { status: 400 as const, error: targetCheck.error };
      }

      // 以撤销前余额作为条件，避免撤销覆盖同时发生的其他积分调整。
      const updated = await tx.user.updateMany({
        where: isRebate
          ? { id: log.userId, rebatePoints: currentBalance }
          : { id: log.userId, points: currentBalance },
        data: isRebate ? { rebatePoints: newPoints } : { points: newPoints },
      });
      if (updated.count !== 1) {
        return { status: 409 as const, error: '积分已被其他操作修改，请刷新后重试' };
      }

      await tx.pointsLog.create({
        data: isRebate
          ? {
              userId: log.userId,
              delta: reverseDelta,
              type: 'admin_undo',
              walletType: 'rebate_points',
              expiresAt: reverseDelta > 0 ? defaultRebateExpiryAt() : null,
              reason: `撤销：${log.reason || '管理员调整'} (${logId})`,
              relatedId: logId,
              undoOfId: log.id,
              adminEmail: user.email,
            }
          : {
              userId: log.userId,
              delta: reverseDelta,
              type: 'admin_undo',
              reason: `撤销：${log.reason || '管理员调整'} (${logId})`,
              relatedId: logId,
              undoOfId: log.id,
              adminEmail: user.email,
            },
      });
      await writeAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        action: 'points.adjustment_undone',
        resource: 'points',
        targetType: 'User',
        targetId: log.userId,
        before: isRebate ? { rebatePoints: currentBalance } : { points: currentBalance },
        after: isRebate ? { rebatePoints: newPoints } : { points: newPoints },
        reason: `撤销积分记录 ${logId}`,
        metadata: isRebate ? { undoOfId: log.id, walletType: 'rebate_points' } : { undoOfId: log.id },
      }, tx);

      return { status: 200 as const, isRebate, oldPoints: currentBalance, newPoints, delta: reverseDelta, userEmail: target.email };
    });

    if (result.status !== 200) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      success: true,
      ...(result.isRebate ? { walletType: 'rebate_points' } : {}),
      oldPoints: result.oldPoints,
      newPoints: result.newPoints,
      delta: result.delta,
      userEmail: result.userEmail,
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return NextResponse.json({ error: '这条积分调整已经撤销' }, { status: 409 });
    }
    console.error('[points/undo]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
