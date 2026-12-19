import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getAlipaySdk } from '@/lib/alipay';
import { getDualWalletBalance } from '@/lib/points-dual-wallet-service';
import {
  CASH_WALLET_TOPUP_DISABLED_MESSAGE,
  isCashWalletTopupEnabled,
} from '@/lib/points-topup-policy';

/**
 * 创建支付宝现金充值单（个人或课题组现金钱包，人民币实付金额精确到分，永不过期）。
 * 实际入账在支付宝异步通知中通过 topupCashWallet 完成。
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isCashWalletTopupEnabled()) {
    return NextResponse.json({ error: CASH_WALLET_TOPUP_DISABLED_MESSAGE }, { status: 403 });
  }

  const client = getAlipaySdk();
  if (!client) {
    return NextResponse.json({ error: '支付宝支付暂未配置' }, { status: 503 });
  }

  let body: { targetType?: string; amountYuan?: number; points?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
  }

  let amount = 0;
  let amountCents = 0;
  let points = 0;
  if (body.amountYuan !== undefined) {
    const rawYuan = Number(body.amountYuan);
    const cents = Math.round(rawYuan * 100);
    if (!Number.isFinite(rawYuan) || cents <= 0 || cents > 100_000_000 || Math.abs(rawYuan * 100 - cents) > 1e-6) {
      return NextResponse.json({ error: '充值金额无效' }, { status: 400 });
    }
    amountCents = cents;
    amount = cents / 100;
    points = Math.round(amount);
  } else {
    const legacyPoints = Math.floor(Number(body.points));
    if (!Number.isFinite(legacyPoints) || legacyPoints <= 0 || legacyPoints > 1_000_000) {
      return NextResponse.json({ error: '充值积分数量无效' }, { status: 400 });
    }
    amount = legacyPoints;
    amountCents = legacyPoints * 100;
    points = legacyPoints;
  }

  const targetType = body.targetType === 'group' ? 'group' : 'personal';
  const balance = await getDualWalletBalance(prisma, session.user.id as string);
  if (!balance) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (targetType === 'group' && (!balance.group || !balance.group.usable)) {
    return NextResponse.json({
      error: balance.group?.status === 'pending'
        ? '课题组待审核通过后方可充值'
        : '未加入可用课题组，无法充值到课题组',
    }, { status: 400 });
  }

  const outTradeNo = `PT${Date.now()}${Math.random().toString(36).slice(2, 8)}`.slice(0, 64);

  const topup = await prisma.pointsTopup.create({
    data: {
      userId: session.user.id as string,
      targetType,
      groupId: targetType === 'group' ? balance.group!.id : null,
      points,
      amount,
      status: 'pending',
      outTradeNo,
    },
  });

  // 复用 PaymentAttempt 表不合适；充值跳转走专用 redirect
  return NextResponse.json({
    topupId: topup.id,
    outTradeNo,
    amount,
    amountCents,
    points,
    targetType,
    walletType: 'cash_wallet',
    redirectUrl: `/api/points/topup/alipay/redirect?outTradeNo=${encodeURIComponent(outTradeNo)}`,
  });
}
