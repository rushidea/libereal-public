import { assertCustomerNotDeactivated, AmbiguousCheckoutCustomerError, DeactivatedCustomerError } from '@/lib/checkout-account';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { orderItemView } from '@/lib/commerce-records';
import { getAlipayPaymentSummary } from '@/data/alipay-payment';
import { recalculateUserTier, releaseOrderReceivableOnCancellation, reserveOrderCredit, settleOrderReceivable } from '@/lib/customer-credit';
import { assertOrderFullyShipped, assertOrderTransition, isAutoCloseableOrderStatus, isInactiveOrderStatus, requiresPaidAlipayRefund } from '@/lib/order-domain';
import { restoreRedeemedOrderCoupons } from '@/lib/coupon-service';
import { compareBatches, eligible, releaseOrderInventory, reserveOrderInventory } from '@/lib/inventory';
import { orderStatusRequiresFinanceWrite, receivableOccupiesCredit } from '@/lib/order-finance-access';
import { requireAdmin } from '@/lib/session';
import { writeAuditLog } from '@/lib/audit';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { refundOrderPointsProportionally, requirePointsRefund, POINTS_REFUND_FAILED } from '@/lib/points-checkout-service';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin('orders.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const { id } = await params;
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        orderItems: { orderBy: { position: 'asc' }, select: {
          id: true,
          productId: true,
          catalogNumber: true,
          name: true,
          brand: true,
          unitPrice: true,
          clientPrice: true,
          quantity: true,
          quotedQuantity: true,
          shippedQty: true,
          leadTime: true,
          status: true,
          metadata: true,
          pricingSnapshot: true,
          inventoryReservation: { include: { batchAllocations: { include: { batch: true } } } },
        } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
        addressSnapshot: true,
        adjustments: { orderBy: { createdAt: 'asc' } },
        shipments: { orderBy: { createdAt: 'desc' }, omit: { idempotencyKey: true, idempotencyFingerprint: true }, include: { items: true } },
        events: { orderBy: { createdAt: 'asc' } },
        paymentAttempts: { where: { provider: 'alipay' }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    const { orderItems, paymentAttempts, ...rest } = order;
    const now = new Date();
    return NextResponse.json({
      order: {
        ...rest,
        items: orderItems.map(item => {
          const r = item.inventoryReservation;
          if (r?.status !== 'active') return orderItemView(item);
          return {
            ...orderItemView(item), inventoryAccountId: r.inventoryAccountId, supplierBackorderQty: r.supplierBackorderQty,
            suggestedBatchAllocations: r.batchAllocations
              .filter(a => a.quantity > a.fulfilledQuantity && eligible(a.batch, now))
              .sort((a, b) => compareBatches(a.batch, b.batch))
              .map(a => ({ batchId: a.batchId, batchNumber: a.batch.batchNumber, expiryDate: a.batch.expiryDate,
                quantity: a.quantity - a.fulfilledQuantity })),
          };
        }),
        payment: getAlipayPaymentSummary(rest, paymentAttempts[0]),
      },
    });
  } catch (err) {
    console.error('[admin/orders/[id] GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const reader = await requireAdmin('orders.read');
  if (reader instanceof NextResponse) return reader;

  try {
    const { id } = await params;
    const { status, reason } = await req.json();

    const existing = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        customerId: true, email: true,
        status: true,
        paymentMethod: true,
        paidAt: true,
        total: true,
        pointsDiscount: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const hasOpenReceivable = typeof status === 'string'
      && isPostDeliveryPaymentMethod(existing.paymentMethod)
      && (status === 'cancelled' || status === 'closed')
      && status !== existing.status
      ? receivableOccupiesCredit((await prisma.accountReceivable.findUnique({ where: { orderId: id }, select: { status: true } }))?.status)
      : false;
    const admin = await requireAdmin(orderStatusRequiresFinanceWrite({
      currentStatus: existing.status,
      nextStatus: status,
      paymentMethod: existing.paymentMethod,
      hasOpenReceivable,
    }) ? 'finance.write' : 'orders.write');
    if (admin instanceof NextResponse) return admin;

    const updateData: Prisma.OrderUpdateInput = {};
    const normalizedPaymentMethod = normalizeOrderPaymentMethod(existing.paymentMethod);
    if (status === 'confirmed' && normalizedPaymentMethod === 'alipay' && !existing.paidAt) {
      return NextResponse.json({ error: 'ALIPAY_PAYMENT_REQUIRED' }, { status: 409 });
    }
    if (requiresPaidAlipayRefund(status, existing.paymentMethod, existing.paidAt)) {
      return NextResponse.json({ error: 'PAID_ORDER_REFUND_REQUIRED' }, { status: 409 });
    }
    if (status) {
      assertOrderTransition(existing.status, status);
      updateData.status = status;
      if (!isAutoCloseableOrderStatus(status)) updateData.autoCloseAt = null;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (status === 'confirmed' && existing.status !== 'confirmed') {
        await assertCustomerNotDeactivated(tx, existing.customerId, existing.email);
      }
      if (status === 'completed' && existing.status !== 'completed') {
        const orderItems = await tx.orderItem.findMany({
          where: { orderId: id },
          select: { id: true, quantity: true, shippedQty: true },
        });
        assertOrderFullyShipped(orderItems);
      }
      if (status === 'cancelled') {
        // Claim cancellation before any history or resource releases. The payment
        // callback competes on the same row, so a stale unpaid snapshot cannot win.
        const cancelled = await tx.order.updateMany({
          where: { id, status: existing.status, paidAt: null },
          data: { status: 'cancelled', autoCloseAt: null },
        });
        if (cancelled.count !== 1) throw new Error('ORDER_CANCELLATION_CONFLICT');
      }
      const result = await tx.order.update({ where: { id }, data: {
        ...updateData,
        ...(status && status !== existing.status ? {
          statusHistory: {
            create: {
              fromStatus: existing.status,
              toStatus: status,
              actorId: admin.id,
              actorEmail: admin.email,
              reason: reason || 'admin_status_update',
            },
          },
          events: {
            create: {
              type: 'status_changed',
              actorId: admin.id,
              actorEmail: admin.email,
              message: `${existing.status} -> ${status}`,
              metadata: JSON.stringify({ fromStatus: existing.status, toStatus: status, reason: reason || null }),
            },
          },
        } : {}),
      } });
      if (status === 'confirmed' && existing.status !== 'confirmed' && isPostDeliveryPaymentMethod(existing.paymentMethod)) await reserveOrderCredit(tx, id, admin.id);
      if (status === 'confirmed' && existing.status !== 'confirmed') await reserveOrderInventory(tx, id, admin.id);
      if (isInactiveOrderStatus(status) && !isInactiveOrderStatus(existing.status)) {
        if (isPostDeliveryPaymentMethod(existing.paymentMethod)) await releaseOrderReceivableOnCancellation(tx, id, admin.id);
        await releaseOrderInventory(tx, id, admin.id);
        await restoreRedeemedOrderCoupons(tx, id);
        const originalPaidYuan = Math.round((existing.total + existing.pointsDiscount) * 100) / 100;
        requirePointsRefund(await refundOrderPointsProportionally(tx, {
          orderId: id,
          refundYuan: originalPaidYuan,
          originalPaidYuan,
          actorUserId: admin.id,
          reason: status === 'closed' ? '管理员关闭订单退回积分' : '管理员取消订单退回积分',
        }));
      }
      if (status === 'completed' && existing.status !== 'completed') {
        if (isPostDeliveryPaymentMethod(existing.paymentMethod)) {
          await settleOrderReceivable(tx, id, admin.id);
        } else if (result.customerId && result.paidAt) {
          await recalculateUserTier(tx, result.customerId, new Date(), { settlement: true, actorId: admin.id });
        }
      }
      if (status && status !== existing.status) await writeAuditLog({ actorId: admin.id, actorEmail: admin.email, action: 'order.status_changed', resource: 'orders', targetType: 'Order', targetId: id, before: { status: existing.status }, after: { status }, reason }, tx);
      return result;
    });
    return NextResponse.json({ order: updated });
  } catch (err) {
    if (err instanceof AmbiguousCheckoutCustomerError) return err.response();
    if (err instanceof DeactivatedCustomerError) return err.response();
    console.error('[admin/orders/[id] PATCH] error:', err);
    const message = err instanceof Error ? err.message : '';
    if (message === POINTS_REFUND_FAILED) {
      return NextResponse.json({ error: POINTS_REFUND_FAILED }, { status: 409 });
    }
    if (['CREDIT_LIMIT_EXCEEDED', 'CREDIT_ACCOUNT_SUSPENDED', 'RECEIVABLE_NOT_FOUND', 'INVALID_ORDER_TRANSITION', 'INVENTORY_CATALOG_UNRESOLVED', 'INVENTORY_PRODUCT_NOT_FOUND', 'INSUFFICIENT_AVAILABLE_INVENTORY', 'VARIANT_INSUFFICIENT_STOCK', 'ALIPAY_PAYMENT_REQUIRED', 'PAID_ORDER_REFUND_REQUIRED', 'ORDER_CANCELLATION_CONFLICT', 'SHIPMENT_REQUIRED'].includes(message)) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (message === 'INVALID_ORDER_STATUS') return NextResponse.json({ error: message }, { status: 400 });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
