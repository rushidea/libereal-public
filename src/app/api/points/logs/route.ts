import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getUserPointsBalance } from '@/lib/points-checkout-service';
import { getDualWalletBalance } from '@/lib/points-dual-wallet-service';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }
  const userId = (session.user as { id: string }).id;
  const rawWalletType = req.nextUrl.searchParams.get('walletType');
  const walletType = rawWalletType === 'cash_wallet' || rawWalletType === 'rebate_points' || rawWalletType === 'legacy'
    ? rawWalletType
    : undefined;

  try {
    const [logs, user, balance, dual] = await Promise.all([
      prisma.pointsLog.findMany({
        where: walletType ? { userId, walletType } : { userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          delta: true,
          type: true,
          walletType: true,
          expiresAt: true,
          expiredAt: true,
          reason: true,
          relatedId: true,
          adminEmail: true,
          createdAt: true,
        },
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { points: true, tier: true },
      }),
      getUserPointsBalance(prisma, userId),
      getDualWalletBalance(prisma, userId),
    ]);

    const groupLogs = balance?.group
      ? await prisma.groupPointsLog.findMany({
          where: walletType ? { groupId: balance.group.id, walletType } : { groupId: balance.group.id },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            delta: true,
            type: true,
            walletType: true,
            expiresAt: true,
            expiredAt: true,
            reason: true,
            relatedId: true,
            adminEmail: true,
            createdAt: true,
          },
        })
      : [];

    return NextResponse.json({
      logs,
      groupLogs: groupLogs.map((log) => ({
        id: log.id,
        delta: log.delta,
        type: log.type,
        walletType: log.walletType ?? 'legacy',
        expiresAt: log.expiresAt ?? null,
        expiredAt: log.expiredAt ?? null,
        reason: log.reason,
        relatedId: log.relatedId,
        adminEmail: log.adminEmail,
        createdAt: log.createdAt,
      })),
      currentPoints: user?.points ?? 0,
      currentTier: user?.tier ?? 'standard',
      dualWallet: dual ? { pointsPerYuan: 100, personal: dual.personal, group: dual.group } : null,
    });
  } catch (err) {
    console.error('[points/logs]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
