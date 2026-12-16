import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authorizeAdminOrderMutation, consumeAdminOrderStepUp, extractStepUpToken } from '@/lib/admin-order-step-up';
import { calculateCumulativePointsRefund } from '@/lib/points-checkout';
import { POINTS_REFUND_FAILED, refundOrderPointsProportionally, requirePointsRefund } from '@/lib/points-checkout-service';
import { reverseOrderLineDualWalletOnReturn } from '@/lib/points-dual-wallet-service';
import { writeAuditLog } from '@/lib/audit';

/**
 * 双钱包订单按订单行与退货数量办理抵扣返利、现金钱包与获返积分冲回；
 * 旧版订单继续按累计已退现金占原应付比例退回个人/课题组积分。
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let body: {
    orderItemId?: unknown;
    returnQuantity?: unknown;
    refundYuan?: number;
    reason?: string;
    stepUpToken?: unknown;
  } | null = null;
  let invalidJson = false;
  try {
    body = await req.json();
  } catch {
    invalidJson = true;
  }
  const stepUpToken = extractStepUpToken(body);
  const admin = await authorizeAdminOrderMutation('finance.write', stepUpToken);
  if (admin instanceof NextResponse) return admin;

  const { id } = await params;
  if (invalidJson || !body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      total: true,
      pointsDiscount: true,
      pointsPersonal: true,
      pointsGroup: true,
      pointsApplied: true,
      pointsRefundedPersonal: true,
      pointsRefundedGroup: true,
      pointsRefundedCash: true,
      rebatePointsPolicyVersion: true,
    },
  });
  if (!order) return NextResponse.json({ error: '订单不存在' }, { status: 404 });

  if (order.rebatePointsPolicyVersion != null) {
    const orderItemId = typeof body.orderItemId === 'string' && body.orderItemId.trim() ? body.orderItemId.trim() : '';
    const returnQuantity = Number(body.returnQuantity);
    if (!orderItemId || !Number.isSafeInteger(returnQuantity) || returnQuantity < 1) {
      return NextResponse.json({ error: '双钱包订单请提供有效的 orderItemId 与正整数 returnQuantity' }, { status: 400 });
    }

    const stepUpFailure = await consumeAdminOrderStepUp(admin, stepUpToken);
    if (stepUpFailure) return stepUpFailure;

    try {
      const result = await prisma.$transaction(async (tx) => {
        const reversed = await reverseOrderLineDualWalletOnReturn(tx, {
          orderId: id,
          orderItemId,
          returnQuantity,
          actorUserId: admin.id,
          reason: typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim()
            : '管理员办理订单行退货双钱包冲回',
        });
        if (!reversed.ok) {
          throw new Error(POINTS_REFUND_FAILED, { cause: reversed.error });
        }
        await writeAuditLog({
          actorId: admin.id,
          actorEmail: admin.email,
          action: 'order.dual_wallet_line_return',
          resource: 'orders',
          targetType: 'Order',
          targetId: id,
          after: {
            orderItemId,
            returnQuantity,
            reversal: reversed.reversal,
            refundPersonalRebatePoints: reversed.refundPersonalRebatePoints,
            refundGroupRebatePoints: reversed.refundGroupRebatePoints,
            refundPersonalCashWalletCents: reversed.refundPersonalCashWalletCents,
            refundGroupCashWalletCents: reversed.refundGroupCashWalletCents,
          },
          reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null,
        }, tx);
        return reversed;
      });

      return NextResponse.json({
        ok: true,
        mode: 'dual_wallet',
        reversal: result.reversal,
        refundPersonalRebatePoints: result.refundPersonalRebatePoints,
        refundGroupRebatePoints: result.refundGroupRebatePoints,
        refundPersonalCashWalletCents: result.refundPersonalCashWalletCents,
        refundGroupCashWalletCents: result.refundGroupCashWalletCents,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message === POINTS_REFUND_FAILED) {
        const detail = err instanceof Error && typeof err.cause === 'string' ? err.cause : '积分未能退回，请稍后重试';
        return NextResponse.json({ error: detail }, { status: 409 });
      }
      console.error('[admin/orders/points-refund POST dual_wallet] error:', err);
      return NextResponse.json({ error: '积分退回失败' }, { status: 500 });
    }
  }

  const refundYuan = Number(body.refundYuan);
  if (!Number.isFinite(refundYuan) || refundYuan <= 0) {
    return NextResponse.json({ error: '退款金额无效' }, { status: 400 });
  }

  if (!order.pointsApplied || (order.pointsPersonal <= 0 && order.pointsGroup <= 0)) {
    return NextResponse.json({ error: '该订单无已扣积分可退' }, { status: 400 });
  }

  const originalPaidYuan = Math.round((order.total + order.pointsDiscount) * 100) / 100;
  const remainingPersonal = Math.max(0, order.pointsPersonal - order.pointsRefundedPersonal);
  const remainingGroup = Math.max(0, order.pointsGroup - order.pointsRefundedGroup);
  if (remainingPersonal + remainingGroup <= 0) {
    return NextResponse.json({ error: '积分已全部退回' }, { status: 400 });
  }

  const plan = calculateCumulativePointsRefund({
    originalPersonal: order.pointsPersonal,
    originalGroup: order.pointsGroup,
    refundedPersonal: order.pointsRefundedPersonal,
    refundedGroup: order.pointsRefundedGroup,
    refundedCashYuan: order.pointsRefundedCash,
    refundYuan,
    originalPaidYuan,
  });
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });

  const stepUpFailure = await consumeAdminOrderStepUp(admin, stepUpToken);
  if (stepUpFailure) return stepUpFailure;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const refunded = requirePointsRefund(await refundOrderPointsProportionally(tx, {
        orderId: id,
        refundYuan,
        originalPaidYuan,
        actorUserId: admin.id,
        reason: body.reason?.trim() || '管理员按退款金额退回积分',
      }));
      await writeAuditLog({
        actorId: admin.id,
        actorEmail: admin.email,
        action: 'order.points_refund',
        resource: 'orders',
        targetType: 'Order',
        targetId: id,
        after: {
          refundYuan,
          personal: refunded.personal,
          group: refunded.group,
        },
        reason: body.reason || null,
      }, tx);
      return refunded;
    });

    return NextResponse.json({
      ok: true,
      personal: result.personal,
      group: result.group,
      originalPaidYuan,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === POINTS_REFUND_FAILED) {
      const detail = err instanceof Error && typeof err.cause === 'string' ? err.cause : '积分未能退回，请稍后重试';
      return NextResponse.json({ error: detail }, { status: 409 });
    }
    console.error('[admin/orders/points-refund POST] error:', err);
    return NextResponse.json({ error: '积分退回失败' }, { status: 500 });
  }
}
