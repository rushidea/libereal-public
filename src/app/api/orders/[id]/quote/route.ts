import { assertCustomerNotDeactivated, AmbiguousCheckoutCustomerError, DeactivatedCustomerError } from '@/lib/checkout-account';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { enqueueBackgroundTask } from '@/lib/background-tasks';
import { reserveOrderCredit } from '@/lib/customer-credit';
import { reserveOrderInventory } from '@/lib/inventory';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { resolveQuoteLines } from '@/lib/quote-acceptance-guards';
import { CustomerUnavailableProductError } from '@/lib/product-visibility';
import {
  assertOrderTransition,
  canEnterOrderQuoteFlow,
  orderQuoteStatusRejectionMessage,
  UNPAID_ORDER_QUOTE_CONFIRM_REJECTION,
} from '@/lib/order-domain';

const CONFIRMATION_CONFLICTS = [
  'CREDIT_LIMIT_EXCEEDED',
  'CREDIT_ACCOUNT_SUSPENDED',
  'CREDIT_USER_NOT_FOUND',
  'RECEIVABLE_NOT_FOUND',
  'INSUFFICIENT_AVAILABLE_INVENTORY', 'VARIANT_INSUFFICIENT_STOCK',
];

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await requireAdmin('orders.write');
  if (user instanceof NextResponse) return user;

  try {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // 终态和已履约状态不能从报价接口改回已确认。只允许未付款发送报价、待确认进入已确认。
    if (!canEnterOrderQuoteFlow(order.status)) {
      return NextResponse.json({ error: orderQuoteStatusRejectionMessage(order.status) }, { status: 409 });
    }

    const paymentMethod = normalizeOrderPaymentMethod(order.paymentMethod);
    const shouldConfirm = isPostDeliveryPaymentMethod(order.paymentMethod) || (paymentMethod === 'alipay' && Boolean(order.paidAt));
    if (shouldConfirm) {
      try {
        assertOrderTransition(order.status, 'confirmed');
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message === 'INVALID_ORDER_TRANSITION' || message === 'INVALID_ORDER_STATUS') {
          return NextResponse.json({ error: UNPAID_ORDER_QUOTE_CONFIRM_REJECTION }, { status: 409 });
        }
        throw error;
      }
    }

    await prisma.$transaction(async (tx) => {
      await assertCustomerNotDeactivated(tx, order.customerId, order.email);
      const claimed = await tx.order.updateMany({
        where: { id, status: order.status },
        data: {
          quoteSent: true,
          quoteSentAt: new Date(),
          ...(shouldConfirm ? { status: 'confirmed', autoCloseAt: null } : {}),
        },
      });
      if (claimed.count !== 1) throw new Error('INVALID_ORDER_TRANSITION');

      // An unpaid quote must also retain its catalog identity for the later payment callback.
      const items = await tx.orderItem.findMany({ where: { orderId: id } });
      const identities = await resolveQuoteLines(tx, items);
      for (const [index, item] of items.entries()) {
        const { productId, metadata, inventoryExempt } = identities[index];
        if (productId !== item.productId || metadata !== item.metadata || inventoryExempt !== item.inventoryExempt) {
          await tx.orderItem.update({ where: { id: item.id }, data: { productId, metadata, inventoryExempt } });
        }
      }

      if (shouldConfirm) {
        await tx.orderStatusHistory.create({
          data: {
            orderId: id,
            fromStatus: order.status,
            toStatus: 'confirmed',
            actorId: user.id,
            reason: 'quote_sent',
          },
        });
        // 与 PATCH /api/orders/:id、PATCH /api/admin/orders/:id 确认路径相同：
        // 先交货后付款扣授信，再按规格或共享库存账户预占。
        if (isPostDeliveryPaymentMethod(order.paymentMethod)) await reserveOrderCredit(tx, id, user.id);
        await reserveOrderInventory(tx, id, user.id, '报价确认预占库存', { catalogLinesOnly: true });
      }
      await enqueueBackgroundTask('email.send', {
        kind: 'quote',
        to: order.email,
        subject: shouldConfirm ? 'LIBEREAL · 订单确认' : 'LIBEREAL · 报价通知',
        message: shouldConfirm ? '订单已确认，请查看订单详情。' : '报价已发送，请在订单详情中完成支付宝付款。',
        path: '/account/orders',
      }, {
        priority: 5,
        dedupeKey: `order-confirmation-email:${id}`,
      }, tx);
    });

    await prisma.notification.create({
      data: {
        email: order.email,
        role: 'customer',
        type: 'quote_received',
        title: shouldConfirm ? '订单确认' : '报价通知',
        content: shouldConfirm ? '订单已确认，请查看订单详情' : '报价已发送，请在订单详情中完成支付宝付款',
        linkUrl: '/account/orders',
        metadata: JSON.stringify({ orderId: id }),
      },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AmbiguousCheckoutCustomerError) return err.response();
    if (err instanceof DeactivatedCustomerError) return err.response();
    console.error('[orders/[id]/quote POST] error:', err);
    const message = err instanceof Error ? err.message : '';
    if (message === 'INVALID_ORDER_TRANSITION' || message === 'INVALID_ORDER_STATUS') {
      return NextResponse.json({ error: '订单状态已变化，不能确认报价。' }, { status: 409 });
    }
    if (CONFIRMATION_CONFLICTS.includes(message)) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (err instanceof CustomerUnavailableProductError) {
      return NextResponse.json({ error: '报价商品不可用或规格不明确，无法确认报价。' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
