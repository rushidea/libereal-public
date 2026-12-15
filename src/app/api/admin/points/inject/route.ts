import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminPointsMutation } from '@/lib/admin-points-step-up';
import { injectGroupPoints, injectPersonalPoints } from '@/lib/points-checkout-service';
import { validatePointsDelta, validatePointsTarget } from '@/lib/points';
import { writeAuditLog } from '@/lib/audit';

const MAX_BLUE_POINT_INJECT_ONCE = 10_000_000;
const MAX_BLUE_POINT_BALANCE = 100_000_000;

export async function POST(req: NextRequest) {
  let body: {
    targetType?: string;
    userId?: string;
    email?: string;
    groupId?: string;
    points?: number;
    walletType?: string;
    reason?: string;
    stepUpToken?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
  }

  const user = await requireAdminPointsMutation(typeof body.stepUpToken === 'string' ? body.stepUpToken.trim() : undefined);
  if (user instanceof NextResponse) return user;

  const walletType = body.walletType ?? 'legacy';
  if (walletType !== 'legacy' && walletType !== 'cash_wallet') {
    return NextResponse.json({ error: 'walletType 仅支持 legacy 或 cash_wallet' }, { status: 400 });
  }

  const points = Number(body.points);
  if (walletType === 'cash_wallet') {
    if (!Number.isSafeInteger(points) || points < 1 || points > MAX_BLUE_POINT_INJECT_ONCE) {
      return NextResponse.json({ error: '单次蓝色积分注入须为 1 至 10,000,000 的整数' }, { status: 400 });
    }
  } else {
    const check = validatePointsDelta(points);
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    if (points <= 0) {
      return NextResponse.json({ error: '注入积分必须为正数' }, { status: 400 });
    }
  }

  const adminEmail = user.email || 'admin';

  try {
    if (walletType === 'cash_wallet') {
      if (body.targetType === 'personal') {
        if (!body.userId) {
          return NextResponse.json({ error: '缺少 userId' }, { status: 400 });
        }
        const reasonText = body.reason?.trim() || '管理员注入蓝色积分（Blue Point）';
        const result = await prisma.$transaction(async (tx) => {
          const target = await tx.user.findUnique({ where: { id: body.userId! }, select: { id: true, cashWalletCents: true } });
          if (!target) return { status: 404 as const, error: '用户不存在' };
          const targetBalance = target.cashWalletCents + points;
          if (!Number.isSafeInteger(targetBalance) || targetBalance > MAX_BLUE_POINT_BALANCE) {
            return { status: 400 as const, error: '注入后蓝色积分余额不能超过 100,000,000' };
          }
          const updated = await tx.user.updateMany({
            where: { id: target.id, cashWalletCents: target.cashWalletCents },
            data: { cashWalletCents: targetBalance },
          });
          if (updated.count !== 1) return { status: 409 as const, error: '蓝色积分余额已被其他操作修改，请刷新后重试' };
          await tx.pointsLog.create({
            data: {
              userId: target.id,
              delta: points,
              type: 'admin_inject',
              walletType: 'cash_wallet',
              expiresAt: null,
              adminEmail,
              reason: reasonText,
            },
          });
          await writeAuditLog({
            actorId: user.id,
            actorEmail: user.email,
            action: 'points.injected',
            resource: 'points',
            targetType: 'User',
            targetId: target.id,
            before: { cashWalletCents: target.cashWalletCents },
            after: { cashWalletCents: targetBalance },
            reason: reasonText,
            metadata: { targetType: 'personal', walletType: 'cash_wallet', points },
          }, tx);
          return { status: 200 as const, oldBalance: target.cashWalletCents, newBalance: targetBalance };
        });
        if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({
          ok: true,
          targetType: 'personal',
          walletType: 'cash_wallet',
          points,
          oldBalance: result.oldBalance,
          newBalance: result.newBalance,
        });
      }

      if (body.targetType === 'group') {
        if (!body.groupId) {
          return NextResponse.json({ error: '缺少 groupId' }, { status: 400 });
        }
        const reasonText = body.reason?.trim() || '管理员注入课题组蓝色积分（Blue Point）';
        const result = await prisma.$transaction(async (tx) => {
          const target = await tx.researchGroup.findUnique({ where: { id: body.groupId! }, select: { id: true, cashWalletCents: true, status: true } });
          if (!target) return { status: 404 as const, error: '课题组不存在' };
          if (target.status !== 'active') return { status: 400 as const, error: '仅已激活课题组支持注入蓝色积分' };
          const targetBalance = target.cashWalletCents + points;
          if (!Number.isSafeInteger(targetBalance) || targetBalance > MAX_BLUE_POINT_BALANCE) {
            return { status: 400 as const, error: '注入后蓝色积分余额不能超过 100,000,000' };
          }
          const updated = await tx.researchGroup.updateMany({
            where: { id: target.id, cashWalletCents: target.cashWalletCents },
            data: { cashWalletCents: targetBalance },
          });
          if (updated.count !== 1) return { status: 409 as const, error: '蓝色积分余额已被其他操作修改，请刷新后重试' };
          await tx.groupPointsLog.create({
            data: {
              groupId: target.id,
              delta: points,
              type: 'admin_inject',
              walletType: 'cash_wallet',
              expiresAt: null,
              actorUserId: user.id,
              adminEmail,
              reason: reasonText,
            },
          });
          await writeAuditLog({
            actorId: user.id,
            actorEmail: user.email,
            action: 'points.injected',
            resource: 'points',
            targetType: 'ResearchGroup',
            targetId: target.id,
            before: { cashWalletCents: target.cashWalletCents },
            after: { cashWalletCents: targetBalance },
            reason: reasonText,
            metadata: { targetType: 'group', walletType: 'cash_wallet', points },
          }, tx);
          return { status: 200 as const, oldBalance: target.cashWalletCents, newBalance: targetBalance };
        });
        if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({
          ok: true,
          targetType: 'group',
          walletType: 'cash_wallet',
          points,
          oldBalance: result.oldBalance,
          newBalance: result.newBalance,
        });
      }

      return NextResponse.json({ error: 'targetType 须为 personal 或 group' }, { status: 400 });
    }

    if (body.targetType === 'personal') {
      const { userId } = body;
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!userId && !email) {
        return NextResponse.json({ error: '缺少 userId' }, { status: 400 });
      }
      const result = await prisma.$transaction(async (tx) => {
        const target = await tx.user.findUnique({ where: userId ? { id: userId } : { email }, select: { id: true, points: true } });
        if (!target) return { status: 404 as const, error: '用户不存在' };
        const targetPoints = target.points + points;
        const targetCheck = validatePointsTarget(targetPoints);
        if (!targetCheck.valid) return { status: 400 as const, error: targetCheck.error };
        const injected = await injectPersonalPoints(tx, {
          userId: target.id,
          points,
          adminEmail,
          reason: body.reason,
        });
        if (injected === false) return { status: 409 as const, error: '积分余额已被其他操作修改，请刷新后重试' };
        await writeAuditLog({
          actorId: user.id,
          actorEmail: user.email,
          action: 'points.injected',
          resource: 'points',
          targetType: 'User',
          targetId: target.id,
          before: { points: target.points },
          after: { points: targetPoints },
          reason: body.reason?.trim() || '管理员注入积分',
          metadata: { targetType: 'personal', points },
        }, tx);
        return { status: 200 as const };
      });
      if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ ok: true, targetType: 'personal', points });
    }

    if (body.targetType === 'group') {
      if (!body.groupId) {
        return NextResponse.json({ error: '缺少 groupId' }, { status: 400 });
      }
      const result = await prisma.$transaction(async (tx) => {
        const target = await tx.researchGroup.findUnique({ where: { id: body.groupId! }, select: { id: true, points: true } });
        if (!target) return { status: 404 as const, error: '课题组不存在' };
        const targetPoints = target.points + points;
        const targetCheck = validatePointsTarget(targetPoints);
        if (!targetCheck.valid) return { status: 400 as const, error: targetCheck.error };
        const injected = await injectGroupPoints(tx, {
          groupId: body.groupId!,
          points,
          adminEmail,
          reason: body.reason,
        });
        if (injected === false) return { status: 409 as const, error: '积分余额已被其他操作修改，请刷新后重试' };
        await writeAuditLog({
          actorId: user.id,
          actorEmail: user.email,
          action: 'points.injected',
          resource: 'points',
          targetType: 'ResearchGroup',
          targetId: target.id,
          before: { points: target.points },
          after: { points: targetPoints },
          reason: body.reason?.trim() || '管理员注入课题组积分',
          metadata: { targetType: 'group', points },
        }, tx);
        return { status: 200 as const };
      });
      if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ ok: true, targetType: 'group', points });
    }

    return NextResponse.json({ error: 'targetType 须为 personal 或 group' }, { status: 400 });
  } catch (error) {
    console.error('[admin/points/inject]', error);
    return NextResponse.json({ error: '注入失败' }, { status: 500 });
  }
}
