import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminPointsMutation } from '@/lib/admin-points-step-up';
import { validatePointsDelta, validatePointsTarget } from '@/lib/points';
import { defaultRebateExpiryAt } from '@/lib/points-dual-wallet-service';
import { writeAuditLog } from '@/lib/audit';

interface AdjustRequest {
  userId?: string;
  email?: string;
  delta?: number;
  reason?: string;
  setTo?: number;
  walletType?: string;
  stepUpToken?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body: AdjustRequest = await req.json();
    const user = await requireAdminPointsMutation(typeof body.stepUpToken === 'string' ? body.stepUpToken.trim() : undefined);
    if (user instanceof NextResponse) return user;
    const { userId, delta, reason, setTo } = body;
    const walletType = body.walletType ?? 'rebate_points';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (walletType === 'cash_wallet') {
      return NextResponse.json({ error: '蓝色积分请通过「蓝色积分注入」页面管理' }, { status: 400 });
    }
    if (walletType !== 'legacy' && walletType !== 'rebate_points') {
      return NextResponse.json({ error: 'walletType 仅支持 rebate_points 或 legacy' }, { status: 400 });
    }

    if (!userId && !email) {
      return NextResponse.json({ error: 'userId required' }, { status: 400 });
    }

    const hasSetTo = setTo !== undefined;
    if (hasSetTo && delta !== undefined) {
      return NextResponse.json({ error: 'delta 和 setTo 只能提供一个' }, { status: 400 });
    }
    if (hasSetTo) {
      const validation = validatePointsTarget(setTo as number);
      if (!validation.valid) {
        return NextResponse.json({ error: validation.error }, { status: 400 });
      }
    } else {
      const validation = validatePointsDelta(delta as number);
      if (!validation.valid) {
        return NextResponse.json({ error: validation.error }, { status: 400 });
      }
    }

    const isRebate = walletType === 'rebate_points';
    const adminEmail = user.email;
    const reasonText = reason?.trim() || (isRebate ? '管理员调整绿色积分' : '管理员调整');

    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: userId ? { id: userId } : { email },
        select: { id: true, points: true, rebatePoints: true, email: true },
      });
      if (!target) return { status: 404 as const, error: '用户不存在' };

      const currentBalance = isRebate ? target.rebatePoints : target.points;
      const newPoints = hasSetTo ? (setTo as number) : currentBalance + (delta as number);
      if (newPoints < 0) {
        return { status: 400 as const, error: '积分不能为负' };
      }
      const balanceValidation = validatePointsTarget(newPoints);
      if (!balanceValidation.valid) {
        return { status: 400 as const, error: balanceValidation.error };
      }
      if (newPoints === currentBalance) {
        return { status: 400 as const, error: '目标积分与当前积分相同' };
      }

      // 以旧余额作为条件，避免并发请求互相覆盖积分。
      const updated = await tx.user.updateMany({
        where: isRebate
          ? { id: target.id, rebatePoints: currentBalance }
          : { id: target.id, points: currentBalance },
        data: isRebate ? { rebatePoints: newPoints } : { points: newPoints },
      });
      if (updated.count !== 1) {
        return { status: 409 as const, error: '积分已被其他操作修改，请刷新后重试' };
      }

      const actualDelta = newPoints - currentBalance;
      await tx.pointsLog.create({
        data: isRebate
          ? {
              userId: target.id,
              delta: actualDelta,
              type: 'admin_adjust',
              walletType: 'rebate_points',
              expiresAt: actualDelta > 0 ? defaultRebateExpiryAt() : null,
              reason: reasonText,
              adminEmail,
            }
          : {
              userId: target.id,
              delta: actualDelta,
              type: 'admin_adjust',
              reason: reasonText,
              adminEmail,
            },
      });
      await writeAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        action: 'points.adjusted',
        resource: 'points',
        targetType: 'User',
        targetId: target.id,
        before: isRebate ? { rebatePoints: currentBalance } : { points: currentBalance },
        after: isRebate ? { rebatePoints: newPoints } : { points: newPoints },
        reason: reasonText,
        ...(isRebate ? { metadata: { walletType: 'rebate_points' } } : {}),
      }, tx);

      return { status: 200 as const, oldPoints: currentBalance, newPoints, delta: actualDelta, userEmail: target.email };
    });

    if (result.status !== 200) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      success: true,
      ...(isRebate ? { walletType: 'rebate_points' } : {}),
      oldPoints: result.oldPoints,
      newPoints: result.newPoints,
      delta: result.delta,
      userEmail: result.userEmail,
    });
  } catch (err) {
    console.error('[points/adjust]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
