import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { validatePointsDelta, validatePointsTarget } from '@/lib/points';
import { requireAdminPointsMutation } from '@/lib/admin-points-step-up';
import { defaultRebateExpiryAt } from '@/lib/points-dual-wallet-service';
import { writeAuditLog } from '@/lib/audit';

interface BatchRequest {
  emails: string[];
  mode: 'add' | 'subtract' | 'set';
  amount: number;
  reason: string;
  walletType?: string;
  stepUpToken?: string;
}

interface ResultItem {
  email: string;
  userId?: string;
  userName?: string | null;
  oldPoints?: number;
  newPoints?: number;
  delta?: number;
  reason?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body: BatchRequest = await req.json();
    const user = await requireAdminPointsMutation(typeof body.stepUpToken === 'string' ? body.stepUpToken.trim() : undefined);
    if (user instanceof NextResponse) return user;
    const { emails, mode, amount, reason } = body;
    const walletType = body.walletType ?? 'rebate_points';

    if (walletType === 'cash_wallet') {
      return NextResponse.json({ error: '蓝色积分请通过「蓝色积分注入」页面管理' }, { status: 400 });
    }
    if (walletType !== 'legacy' && walletType !== 'rebate_points') {
      return NextResponse.json({ error: 'walletType 仅支持 rebate_points 或 legacy' }, { status: 400 });
    }

    if (!Array.isArray(emails) || emails.length === 0) {
      return NextResponse.json({ error: 'emails 必填且非空' }, { status: 400 });
    }
    if (!['add', 'subtract', 'set'].includes(mode)) {
      return NextResponse.json({ error: 'mode 必须是 add/subtract/set' }, { status: 400 });
    }
    const amountValidation = mode === 'set' ? validatePointsTarget(amount) : validatePointsDelta(amount);
    if (!amountValidation.valid || (mode !== 'set' && amount <= 0)) {
      return NextResponse.json({ error: amountValidation.error || 'amount 参数无效' }, { status: 400 });
    }
    if (!reason || !reason.trim()) {
      return NextResponse.json({ error: '原因必填' }, { status: 400 });
    }

    const isRebate = walletType === 'rebate_points';
    const adminEmail = user.email || 'admin';
    const succeeded: ResultItem[] = [];
    const failed: ResultItem[] = [];

    for (const rawEmail of emails) {
      const email = rawEmail.trim();
      if (!email) continue;

      try {
        const result = await prisma.$transaction(async (tx) => {
          const target = await tx.user.findUnique({
            where: { email },
            select: { id: true, name: true, email: true, points: true, rebatePoints: true },
          });
          if (!target) return { ok: false as const, reason: '用户不存在' };

          const currentBalance = isRebate ? target.rebatePoints : target.points;
          const newPoints = mode === 'set'
            ? amount
            : currentBalance + (mode === 'add' ? amount : -amount);
          if (newPoints < 0) {
            return { ok: false as const, reason: `积分不足（当前 ${currentBalance}，需扣除 ${amount}）` };
          }
          const balanceValidation = validatePointsTarget(newPoints);
          if (!balanceValidation.valid) {
            return { ok: false as const, reason: balanceValidation.error || '积分余额超出上限' };
          }
          if (newPoints === currentBalance) {
            return { ok: false as const, reason: '目标积分与当前积分相同' };
          }

          const updated = await tx.user.updateMany({
            where: isRebate
              ? { id: target.id, rebatePoints: currentBalance }
              : { id: target.id, points: currentBalance },
            data: isRebate ? { rebatePoints: newPoints } : { points: newPoints },
          });
          if (updated.count !== 1) {
            return { ok: false as const, reason: '积分已被其他操作修改，请刷新后重试' };
          }

          const delta = newPoints - currentBalance;
          await tx.pointsLog.create({
            data: isRebate
              ? {
                  userId: target.id,
                  delta,
                  type: 'admin_adjust',
                  walletType: 'rebate_points',
                  expiresAt: delta > 0 ? defaultRebateExpiryAt() : null,
                  reason: reason.trim(),
                  adminEmail,
                }
              : {
                  userId: target.id,
                  delta,
                  type: 'admin_adjust',
                  reason: reason.trim(),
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
            reason: reason.trim(),
            metadata: isRebate ? { batch: true, mode, walletType: 'rebate_points' } : { batch: true, mode },
          }, tx);
          return { ok: true as const, target, oldPoints: currentBalance, newPoints, delta };
        });
        if (!result.ok) {
          failed.push({ email, reason: result.reason });
          continue;
        }
        succeeded.push({
          email,
          userId: result.target.id,
          userName: result.target.name,
          oldPoints: result.oldPoints,
          newPoints: result.newPoints,
          delta: result.delta,
        });
      } catch {
        failed.push({ email, reason: '数据库写入失败' });
      }
    }

    return NextResponse.json({
      success: failed.length === 0,
      ...(isRebate ? { walletType: 'rebate_points' } : {}),
      succeededCount: succeeded.length,
      failedCount: failed.length,
      succeeded,
      failed,
    });
  } catch (err) {
    console.error('[admin/points/adjust-batch POST]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
