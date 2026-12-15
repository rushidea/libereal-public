import { NextRequest, NextResponse } from 'next/server';
import { AdminOrderWithdrawalError, recordWithdrawalsAwaitingAlipayReview, withdrawAdminOrders } from '@/lib/admin-order-withdrawal';
import { writeAuditLog } from '@/lib/audit';
import { alipayCancellationPending } from '@/lib/order-payment-review';
import { isAdminMfaScenarioEnabled } from '@/lib/admin-mfa-settings';
import { prisma } from '@/lib/prisma';
import { authorizeAdminOrderMutation, consumeAdminOrderStepUp, extractStepUpToken } from '@/lib/admin-order-step-up';
import { requireAdminStepUp } from '@/lib/session';
import { orderAutoCloseAt } from '@/lib/order-auto-close';
import { AUTO_CLOSEABLE_ORDER_STATUSES } from '@/lib/order-domain';
import { orderStatusRequiresFinanceWrite, receivableOccupiesCredit } from '@/lib/order-finance-access';

const ARCHIVE_ALLOWED_STATUSES = new Set(['completed', 'cancelled', 'closed']);

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null) as { orderIds?: unknown; action?: unknown; stepUpToken?: unknown } | null;
  const stepUpToken = extractStepUpToken(body);
  const session = await authorizeAdminOrderMutation('orders.write', stepUpToken);
  if (session instanceof NextResponse) return session;

  try {
    const orderIds = Array.isArray(body?.orderIds)
      ? body.orderIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];
    const action = typeof body?.action === 'string' ? body.action : '';

    if (orderIds.length === 0) {
      return NextResponse.json({ error: "缺少orderIds" }, { status: 400 });
    }

    const uniqueOrderIds = [...new Set(orderIds.map((id) => id.trim()))];
    const now = new Date();

    if (action === 'archive') {
      const precheck = await prisma.$transaction(async (tx) => {
        const alipayBlocked = await recordWithdrawalsAwaitingAlipayReview(tx, uniqueOrderIds, session, 'archived');
        if (alipayBlocked) return { alipayBlocked } as const;
        const targets = await tx.order.findMany({
          where: { id: { in: uniqueOrderIds } },
          select: {
            id: true,
            status: true,
            archivedAt: true,
            receivable: { select: { status: true } },
          },
        });
        const byId = new Map(targets.map((order) => [order.id, order]));
        for (const id of uniqueOrderIds) {
          const target = byId.get(id);
          if (!target) return { missing: true } as const;
          if (!ARCHIVE_ALLOWED_STATUSES.has(target.status) || receivableOccupiesCredit(target.receivable?.status)) {
            return { archiveBlocked: target.id } as const;
          }
        }
        return { targets } as const;
      });
      if ('alipayBlocked' in precheck) {
        return NextResponse.json({ ...alipayCancellationPending, orderId: precheck.alipayBlocked }, { status: 409 });
      }
      if ('missing' in precheck) {
        return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
      }
      if ('archiveBlocked' in precheck) {
        return NextResponse.json({ error: 'ORDER_ARCHIVE_BLOCKED', orderId: precheck.archiveBlocked }, { status: 409 });
      }

      const stepUpFailure = await consumeAdminOrderStepUp(session, stepUpToken);
      if (stepUpFailure) return stepUpFailure;

      const archiveResult = await prisma.$transaction(async (tx) => {
        const currentTargets = await tx.order.findMany({
          where: { id: { in: uniqueOrderIds } },
          select: { id: true, status: true, archivedAt: true, receivable: { select: { status: true } } },
        });
        const currentById = new Map(currentTargets.map((order) => [order.id, order]));
        for (const id of uniqueOrderIds) {
          const target = currentById.get(id);
          if (!target) return { missing: true } as const;
          if (!ARCHIVE_ALLOWED_STATUSES.has(target.status) || receivableOccupiesCredit(target.receivable?.status)) {
            return { archiveBlocked: target.id } as const;
          }
        }
        await tx.order.updateMany({
          where: { id: { in: uniqueOrderIds } },
          data: { archivedAt: now, autoCloseAt: null },
        });
        for (const target of currentTargets) {
          await writeAuditLog({
            actorId: session.id,
            actorEmail: session.email,
            action: 'order.archived',
            resource: 'orders',
            targetType: 'Order',
            targetId: target.id,
            before: { status: target.status, archivedAt: target.archivedAt },
            after: { status: target.status, archivedAt: now.toISOString() },
            reason: 'admin_archive',
          }, tx);
        }
        return { count: uniqueOrderIds.length } as const;
      });
      if ('missing' in archiveResult) return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
      if ('archiveBlocked' in archiveResult) {
        return NextResponse.json({ error: 'ORDER_ARCHIVE_BLOCKED', orderId: archiveResult.archiveBlocked }, { status: 409 });
      }
      return NextResponse.json({ success: true, count: archiveResult.count });
    } else if (action === 'unarchive') {
      const stepUpFailure = await consumeAdminOrderStepUp(session, stepUpToken);
      if (stepUpFailure) return stepUpFailure;
      // 反归档：订单若仍处于未付款或待确认，重武装 autoCloseAt
      await prisma.$transaction(async (tx) => {
        const targets = await tx.order.findMany({
          where: { id: { in: uniqueOrderIds } },
          select: { id: true, status: true, paymentMethod: true, archivedAt: true },
        });
        await tx.order.updateMany({
          where: { id: { in: uniqueOrderIds } },
          data: { archivedAt: null },
        });
        for (const order of targets) {
          if (AUTO_CLOSEABLE_ORDER_STATUSES.includes(order.status as (typeof AUTO_CLOSEABLE_ORDER_STATUSES)[number])) {
            await tx.order.update({
              where: { id: order.id },
              data: { autoCloseAt: orderAutoCloseAt(order.paymentMethod) },
            });
          }
          await writeAuditLog({
            actorId: session.id,
            actorEmail: session.email,
            action: 'order.unarchived',
            resource: 'orders',
            targetType: 'Order',
            targetId: order.id,
            before: { status: order.status, archivedAt: order.archivedAt },
            after: { status: order.status, archivedAt: null },
            reason: 'admin_unarchive',
          }, tx);
        }
      });
    } else if (action === 'delete') {
      // 物理删除会级联掉预占和应收，但不会回退库存占用、授信和已扣积分。
      // 改为取消并归档：能取消的订单先释放这三项，财务和履约记录保留。
      const alipayBlocked = await prisma.$transaction((tx) => (
        recordWithdrawalsAwaitingAlipayReview(tx, uniqueOrderIds, session, 'removed')
      ));
      if (alipayBlocked) return NextResponse.json({ ...alipayCancellationPending, orderId: alipayBlocked }, { status: 409 });

      const targets = await prisma.order.findMany({
        where: { id: { in: uniqueOrderIds } },
        select: { id: true, status: true, paymentMethod: true, receivable: { select: { status: true } } },
      });
      const needsFinanceWrite = targets.some((order) => orderStatusRequiresFinanceWrite({
        currentStatus: order.status,
        nextStatus: 'cancelled',
        paymentMethod: order.paymentMethod,
        hasOpenReceivable: receivableOccupiesCredit(order.receivable?.status),
      }));
      if (needsFinanceWrite) {
        const financeSession = await authorizeAdminOrderMutation('finance.write', stepUpToken);
        if (financeSession instanceof NextResponse) return financeSession;
      }
      if (!stepUpToken && await isAdminMfaScenarioEnabled('finance.write')) {
        const financeAdmin = await requireAdminStepUp(session);
        if (financeAdmin instanceof NextResponse) return financeAdmin;
      }
      const stepUpFailure = await consumeAdminOrderStepUp(session, stepUpToken);
      if (stepUpFailure) return stepUpFailure;
      const { count, blockedOrderId } = await prisma.$transaction((tx) => withdrawAdminOrders(tx, uniqueOrderIds, {
        id: session.id,
        email: session.email,
      }));
      if (blockedOrderId) return NextResponse.json({ ...alipayCancellationPending, orderId: blockedOrderId }, { status: 409 });
      return NextResponse.json({ success: true, count });
    } else {
      return NextResponse.json({ error: "无效操作" }, { status: 400 });
    }

    return NextResponse.json({ success: true, count: uniqueOrderIds.length });
  } catch (err) {
    if (err instanceof AdminOrderWithdrawalError) {
      return NextResponse.json(
        { error: err.code, ...(err.orderId ? { orderId: err.orderId } : {}) },
        { status: err.status },
      );
    }
    const message = err instanceof Error ? err.message : '';
    if (message === 'PAID_ORDER_REFUND_REQUIRED' || message === 'CREDIT_ACCOUNT_NOT_FOUND') {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    console.error("[admin/orders/archive PATCH]", err);
    return NextResponse.json({ error: "服务器错误" }, { status: 500 });
  }
}
