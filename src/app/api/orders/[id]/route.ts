import { assertCustomerNotDeactivated, AmbiguousCheckoutCustomerError, DeactivatedCustomerError } from '@/lib/checkout-account';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireActiveSession, requireAdmin } from '@/lib/session';
import type { Prisma } from '@prisma/client';
import { orderItemView, toOrderItemCreates } from '@/lib/commerce-records';
import { recalculateUserTier, releaseOrderReceivableOnCancellation, reserveOrderCredit, settleOrderReceivable } from '@/lib/customer-credit';
import { orderStatusRequiresFinanceWrite, receivableOccupiesCredit } from '@/lib/order-finance-access';
import { assertOrderFullyShipped, assertOrderTransition, calculateOrderAmounts, isAutoCloseableOrderStatus, isInactiveOrderStatus, ORDER_STATUS_LABELS, requiresPaidAlipayRefund } from '@/lib/order-domain';
import { restoreRedeemedOrderCoupons } from '@/lib/coupon-service';
import { releaseOrderInventory, reserveOrderInventory } from '@/lib/inventory';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { resolveQuoteLines } from '@/lib/quote-acceptance-guards';
import { CustomerUnavailableProductError } from '@/lib/product-visibility';
import { getAlipayPaymentSummary } from '@/data/alipay-payment';
import { refundOrderPointsProportionally, requirePointsRefund, POINTS_REFUND_FAILED } from '@/lib/points-checkout-service';
import { canAccessOrganizationRecord } from '@/lib/organization-record-access';
import { requireOrganizationPermission } from '@/lib/organization-service';
import { emailKeyedAccess } from '@/lib/verified-email-access';
import { writeAuditLog } from '@/lib/audit';
import { commerceLineRefFromRecord, readVariantId, reviewCommerceLinesWithCatalog } from '@/lib/commerce-line-catalog';
import { decideCommerceLineReview, type CommerceLineFinding } from '@/lib/commerce-line-review';
import { ownerPrepaySettlementViews } from '@/lib/order-prepay-settlement';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await requireActiveSession();
  if (user instanceof NextResponse) return user;
  if (user.role === 'admin') {
    const admin = await requireAdmin('orders.read');
    if (admin instanceof NextResponse) return admin;
  }
  const isAdmin = user.role === 'admin';

  try {
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        orderItems: { orderBy: { position: 'asc' } },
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
    if (!isAdmin) {
      let allowed = order.ownerScope === 'organization'
        ? Boolean(order.organizationId) && await canAccessOrganizationRecord(user.id, order.organizationId as string)
        : order.customerId === user.id || await emailKeyedAccess(user.id, order.email);
      if (!allowed && order.ownerScope === 'organization' && order.organizationId && order.customerId === user.id) {
        try {
          await requireOrganizationPermission(user.id, order.organizationId, 'organization.orders.create');
          allowed = true;
        } catch {
          allowed = false;
        }
      }
      if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    let inquiry = null;
    if (order.inquiryId) {
      inquiry = await prisma.inquiry.findFirst({
        where: order.ownerScope === 'organization'
          ? { id: order.inquiryId, organizationId: order.organizationId, ownerScope: 'organization' }
          : { id: order.inquiryId },
        select: { id: true, name: true, institution: true, department: true, address: true, phone: true },
      });
    }

    const { orderItems, paymentAttempts, ...rest } = order;
    const settlementViews = await ownerPrepaySettlementViews(prisma, [order]);
    return NextResponse.json({
      ...rest,
      items: orderItems.map(orderItemView),
      inquiry,
      payment: getAlipayPaymentSummary(order, paymentAttempts[0]),
      ownerPrepaySettlement: settlementViews.get(order.id) ?? null,
    });
  } catch (err) {
    console.error('[order GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const sessionUser = await requireActiveSession();
  if (sessionUser instanceof NextResponse) return sessionUser;
  let user = sessionUser;
  const isPlatformAdmin = sessionUser.role === 'admin';
  if (isPlatformAdmin) {
    const reader = await requireAdmin('orders.read');
    if (reader instanceof NextResponse) return reader;
  }
  if (!isPlatformAdmin) {
    const account = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { deactivatedAt: true },
    });
    if (!account) return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    if (account.deactivatedAt) return NextResponse.json({ error: '账户已停用，暂时无法操作订单。', code: 'ACCOUNT_DEACTIVATED' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        adjustments: true,
        paymentAttempts: { where: { provider: 'alipay' }, select: { id: true }, take: 1 },
      },
    });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (isPlatformAdmin) {
      const hasOpenReceivable = typeof body.status === 'string'
        && isPostDeliveryPaymentMethod(order.paymentMethod)
        && (body.status === 'cancelled' || body.status === 'closed')
        && body.status !== order.status
        ? receivableOccupiesCredit((await prisma.accountReceivable.findUnique({ where: { orderId: id }, select: { status: true } }))?.status)
        : false;
      const admin = await requireAdmin(orderStatusRequiresFinanceWrite({
        currentStatus: order.status,
        nextStatus: body.status,
        paymentMethod: order.paymentMethod,
        hasOpenReceivable,
      }) ? 'finance.write' : 'orders.write');
      if (admin instanceof NextResponse) return admin;
      user = admin;
    }

    if (!isPlatformAdmin) {
      if (order.ownerScope === 'organization' && order.organizationId) {
        try {
          await requireOrganizationPermission(user.id, order.organizationId, 'organization.orders.review');
        } catch {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
        if (body.items !== undefined || body.paymentMethod !== undefined || !['confirmed', 'cancelled'].includes(body.status)) {
          return NextResponse.json({ error: '组织成员只能审核订单状态' }, { status: 403 });
        }
        if (order.customerId === user.id) {
          return NextResponse.json({ error: '订单创建者不能审核本人订单' }, { status: 403 });
        }
      } else {
        const ownsPersonalOrder = order.ownerScope === 'personal'
          && (order.customerId === user.id || await emailKeyedAccess(user.id, order.email));
        if (!ownsPersonalOrder || body.status !== 'cancelled' || body.items !== undefined || body.paymentMethod !== undefined) {
          return NextResponse.json({ error: '个人订单仅支持本人取消' }, { status: 403 });
        }
      }
    }

    const updateData: Prisma.OrderUpdateInput = {};
    let replacementItems: ReturnType<typeof toOrderItemCreates> | undefined;
    let effectivePaymentMethod = order.paymentMethod;

    if (body.paymentMethod !== undefined) {
      const normalizedPaymentMethod = normalizeOrderPaymentMethod(body.paymentMethod);
      if (normalizedPaymentMethod === undefined) {
        return NextResponse.json({ error: '付款方式无效' }, { status: 400 });
      }
      const currentPaymentMethod = normalizeOrderPaymentMethod(order.paymentMethod);
      if (normalizedPaymentMethod !== currentPaymentMethod && (order.paidAt || order.paymentAttempts.length > 0)) {
        return NextResponse.json({ error: 'PAYMENT_METHOD_LOCKED' }, { status: 409 });
      }
      updateData.paymentMethod = normalizedPaymentMethod;
      effectivePaymentMethod = normalizedPaymentMethod;
    }

    let confirmedLineWarnings: CommerceLineFinding[] = [];
    const normalizedEffectivePaymentMethod = normalizeOrderPaymentMethod(effectivePaymentMethod);
    if (body.status === 'confirmed' && normalizedEffectivePaymentMethod === 'alipay' && !order.paidAt) {
      return NextResponse.json({ error: 'ALIPAY_PAYMENT_REQUIRED' }, { status: 409 });
    }
    if (requiresPaidAlipayRefund(body.status, normalizedEffectivePaymentMethod, order.paidAt)) {
      return NextResponse.json({ error: 'PAID_ORDER_REFUND_REQUIRED' }, { status: 409 });
    }

    if (body.status) {
      assertOrderTransition(order.status, body.status);
      updateData.status = body.status;
      if (!isAutoCloseableOrderStatus(body.status)) updateData.autoCloseAt = null;
    }

    if (body.items !== undefined) {
      if (!isAutoCloseableOrderStatus(order.status)) return NextResponse.json({ error: 'ORDER_ITEMS_LOCKED' }, { status: 409 });
      if (normalizedEffectivePaymentMethod === 'alipay' && (order.paidAt || order.paymentAttempts.length > 0)) {
        return NextResponse.json({ error: 'ORDER_ITEMS_LOCKED' }, { status: 409 });
      }
      const items = body.items;
      if (!Array.isArray(items)) {
        return NextResponse.json({ error: 'items must be an array' }, { status: 400 });
      }
      // 改订单行价格沿用 orders.write。不另要求 pricing.write，也不在原有 MFA 之外加验证。
      const lineReview = await reviewCommerceLinesWithCatalog(
        (items as Array<Record<string, unknown>>).map(commerceLineRefFromRecord),
      );
      const lineDecision = decideCommerceLineReview(lineReview, body.confirmWarnings);
      if (!lineDecision.ok) return NextResponse.json(lineDecision.body, { status: lineDecision.status });
      confirmedLineWarnings = lineDecision.warnings;
      const pricedItems = (items as Array<Record<string, unknown>>).map((item) => {
        const rawPrice = item.price !== undefined ? item.price : item.unitPrice;
        const price = typeof rawPrice === 'number' ? rawPrice : Number(rawPrice);
        const quantity = typeof item.quantity === 'number' ? item.quantity : Number(item.quantity);
        return { ...item, price, quantity, shippedQty: 0 };
      });
      replacementItems = toOrderItemCreates(pricedItems);
      try {
        const amounts = calculateOrderAmounts(
          pricedItems.map((item) => ({ unitPrice: item.price, quantity: item.quantity })),
          order.adjustments,
        );
        updateData.subtotal = amounts.subtotal;
        updateData.adjustmentTotal = amounts.adjustmentTotal;
        updateData.total = amounts.total;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'INVALID_ORDER_AMOUNT';
        return NextResponse.json({ error: message }, { status: 400 });
      }
    }

    if (Object.keys(updateData).length > 0) {
      await prisma.$transaction(async (tx) => {
        if (
          (body.status === 'confirmed' && order.status !== 'confirmed')
          || (replacementItems && body.status !== 'cancelled')
        ) {
          await assertCustomerNotDeactivated(tx, order.customerId, order.email);
        }
        if (body.status === 'completed' && order.status !== 'completed') {
          const orderItems = await tx.orderItem.findMany({
            where: { orderId: id },
            select: { id: true, quantity: true, shippedQty: true },
          });
          assertOrderFullyShipped(orderItems);
        }
        if (body.status === 'cancelled') {
          // Claim cancellation before any history or resource releases. The payment
          // callback competes on the same row, so a stale unpaid snapshot cannot win.
          const cancelled = await tx.order.updateMany({
            where: { id, status: order.status, paidAt: null },
            data: { status: 'cancelled', autoCloseAt: null },
          });
          if (cancelled.count !== 1) throw new Error('ORDER_CANCELLATION_CONFLICT');
        }
        if (replacementItems) {
          // Cancellation already claimed the order above. Otherwise recheck
          // editability under the write lock before deletion cascades to holds.
          if (body.status !== 'cancelled') {
            const claimed = await tx.order.updateMany({
              where: {
                id, status: order.status,
                ...(normalizedEffectivePaymentMethod === 'alipay'
                  ? { paidAt: null, paymentAttempts: { none: { provider: 'alipay' } } } : {}),
              },
              data: { updatedAt: new Date() },
            });
            if (!claimed.count) throw new Error('ORDER_ITEMS_LOCKED');
          }
          // Resolve while holding the order lock and persist only server-derived
          // identities. A failed lookup or reservation rolls back the entire edit.
          const identities = await resolveQuoteLines(tx, replacementItems.map((item, index) => ({
            ...item, productId: item.productId ?? null, quantity: item.quantity ?? 1,
            variantId: readVariantId(body.items[index]),
            spec: typeof body.items[index].spec === 'string' ? body.items[index].spec.trim() : null,
          })), { persistSpec: true });
          updateData.orderItems = {
            deleteMany: {},
            create: replacementItems.map((item, index) => {
              const { productId, metadata, inventoryExempt } = identities[index];
              return { ...item, productId, metadata, inventoryExempt };
            }),
          };
          await releaseOrderInventory(tx, id, user.id, '修改订单前释放原库存');
        }
        const eventCreates = [
          ...(body.status && body.status !== order.status ? [{
            type: 'status_changed', actorId: user.id, actorEmail: user.email,
            message: `${order.status} -> ${body.status}`,
            metadata: JSON.stringify({ fromStatus: order.status, toStatus: body.status, reason: body.reason || null }),
          }] : []),
          ...(body.items !== undefined ? [{
            type: 'items_updated',
            actorId: user.id,
            actorEmail: user.email,
            message: '订单商品已更新',
            metadata: confirmedLineWarnings.length
              ? JSON.stringify({ confirmedWarnings: confirmedLineWarnings })
              : null,
          }] : []),
        ];
        await tx.order.update({ where: { id }, data: {
          ...updateData,
          ...(body.status && body.status !== order.status ? {
            statusHistory: {
              create: {
                fromStatus: order.status,
                toStatus: body.status,
                actorId: user.id,
                actorEmail: user.email,
                reason: body.reason || null,
              },
            },
          } : {}),
          ...(eventCreates.length ? { events: { create: eventCreates } } : {}),
        } });
        if (confirmedLineWarnings.length > 0) {
          await writeAuditLog({
            actorId: user.id,
            actorEmail: user.email,
            action: 'order.line_warnings_confirmed',
            resource: 'orders',
            targetType: 'Order',
            targetId: id,
            reason: '管理员确认订单行核对警告后保存',
            metadata: { confirmWarnings: true, warnings: confirmedLineWarnings },
          }, tx);
        }
        if (body.status === 'confirmed' && order.status !== 'confirmed') {
          if (isPostDeliveryPaymentMethod(effectivePaymentMethod)) await reserveOrderCredit(tx, id, user.id);
        }
        if (body.items !== undefined && !isInactiveOrderStatus(body.status)) {
          await reserveOrderInventory(tx, id, user.id, '修改订单后预占库存', { catalogLinesOnly: true });
        } else if (body.status === 'confirmed' && order.status !== 'confirmed') {
          await reserveOrderInventory(tx, id, user.id);
        }
        if (isInactiveOrderStatus(body.status) && !isInactiveOrderStatus(order.status)) {
          if (isPostDeliveryPaymentMethod(effectivePaymentMethod)) await releaseOrderReceivableOnCancellation(tx, id, user.id);
          if (body.items === undefined) await releaseOrderInventory(tx, id, user.id);
          await restoreRedeemedOrderCoupons(tx, id);
          const originalPaidYuan = Math.round((order.total + (order.pointsDiscount || 0)) * 100) / 100;
          requirePointsRefund(await refundOrderPointsProportionally(tx, {
            orderId: id,
            refundYuan: originalPaidYuan,
            originalPaidYuan,
            actorUserId: user.id,
            reason: body.status === 'closed' ? '订单关闭退回积分' : '订单取消退回积分',
          }));
        }
        if (body.status === 'completed' && order.status !== 'completed') {
          if (isPostDeliveryPaymentMethod(effectivePaymentMethod)) {
            await settleOrderReceivable(tx, id, user.id);
          } else if (order.customerId && order.paidAt) {
            await recalculateUserTier(tx, order.customerId, new Date(), { settlement: true, actorId: user.id });
          }
        }
      });
    }

    // On confirm: clear user's isNewUser flag
    if (body.status === 'confirmed' && order.inquiryId) {
      try {
        const inquiryRow = await prisma.inquiry.findUnique({
          where: { id: order.inquiryId },
          select: { userId: true },
        });
        if (inquiryRow?.userId) {
          // Keep approval authority with customers.write. Legacy order
          // confirmation may clear the old new-user marker only for an
          // account that is already approved; it must not approve pending or
          // rejected customers as a side effect of an order transition.
          await prisma.user.updateMany({
            where: { id: inquiryRow.userId, approvalStatus: 'approved' },
            data: { isNewUser: false },
          });
        }
      } catch (e) {
        console.error('[clear new user flag error]', e);
      }
    }

    if (body.status && body.status !== order.status) {
      const statusLabel = (ORDER_STATUS_LABELS as Record<string, string>)[body.status] || body.status;
      await prisma.notification.create({
        data: {
          email: order.email,
          role: 'customer',
          type: 'order_status_changed',
          title: '订单状态更新',
          content: `订单 ${id} 状态已更新为：${statusLabel}`,
          linkUrl: '/account/orders',
          metadata: JSON.stringify({ orderId: id, status: body.status }),
        },
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AmbiguousCheckoutCustomerError) return err.response();
    if (err instanceof DeactivatedCustomerError) return err.response();
    console.error('[order PATCH] error:', err);
    const message = err instanceof Error ? err.message : '';
    if (message === POINTS_REFUND_FAILED) {
      return NextResponse.json({ error: POINTS_REFUND_FAILED }, { status: 409 });
    }
    if (err instanceof CustomerUnavailableProductError) {
      return NextResponse.json({ error: err.customerMessage, code: 'CATALOG_LINE_UNAVAILABLE' }, { status: 409 });
    }
    if (['CREDIT_LIMIT_EXCEEDED', 'CREDIT_ACCOUNT_SUSPENDED', 'RECEIVABLE_NOT_FOUND', 'INVALID_ORDER_TRANSITION', 'INVENTORY_CATALOG_UNRESOLVED', 'INVENTORY_PRODUCT_NOT_FOUND', 'INSUFFICIENT_AVAILABLE_INVENTORY', 'VARIANT_INSUFFICIENT_STOCK', 'ALIPAY_PAYMENT_REQUIRED', 'PAID_ORDER_REFUND_REQUIRED', 'ORDER_CANCELLATION_CONFLICT', 'ORDER_ITEMS_LOCKED', 'SHIPMENT_REQUIRED'].includes(message)) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (['INVALID_ORDER_STATUS', 'INVALID_ORDER_AMOUNT'].includes(message)) return NextResponse.json({ error: message }, { status: 400 });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
