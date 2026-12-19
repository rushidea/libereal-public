import { assertCustomerNotDeactivated, AmbiguousCheckoutCustomerError, DeactivatedCustomerError } from '@/lib/checkout-account';
import { NextRequest, NextResponse } from 'next/server';
import { prepareOrderPurchases } from '@/lib/purchase-orders';
import { purchaseObject } from '@/lib/purchase-activity';
import { prisma } from '@/lib/prisma';
import { assertOrderPricingResolved, closeOrderRepricing, jsonObject } from '@/lib/order-catalog-repricing';
import { requireActiveSession, requireAdmin } from '@/lib/session';
import { authorizeAdminOrderMutation, consumeAdminOrderStepUp, extractStepUpToken } from '@/lib/admin-order-step-up';
import type { Prisma } from '@prisma/client';
import { orderItemView, toOrderItemCreates } from '@/lib/commerce-records';
import { customerShipmentFields, requirePhysicalStatus } from '@/lib/fulfillment-legacy';
import { recalculateUserTier, releaseOrderReceivableOnCancellation, reserveOrderCredit } from '@/lib/customer-credit';
import { orderStatusRequiresFinanceWrite, receivableOccupiesCredit } from '@/lib/order-finance-access';
import { alipayCancellationPending, recordOrderChangeDuringAlipayReview } from '@/lib/order-payment-review';
import { alipayReceiptWhere } from '@/lib/payment-concurrency';
import { assertOrderTransition, calculateOrderAmounts, isAutoCloseableOrderStatus, isInactiveOrderStatus, ORDER_STATUS_LABELS, requiresPaidAlipayRefund } from '@/lib/order-domain';
import { restoreRedeemedOrderCoupons } from '@/lib/coupon-service';
import { releaseOrderInventory, reserveOrderInventory } from '@/lib/inventory';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { resolveQuoteLines } from '@/lib/quote-acceptance-guards';
import { CustomerUnavailableProductError } from '@/lib/product-visibility';
import { getAlipayPaymentSummary } from '@/data/alipay-payment';
import { refundOrderPointsProportionally, requirePointsRefund, POINTS_REFUND_FAILED } from '@/lib/points-checkout-service';
import {
  commitOrderDualWalletAllocation,
  creditOrderPendingRebatePoints,
  previewDualWalletCheckout,
  releaseUnpaidOrderDualWalletHold,
  reverseAllOrderDualWalletLinesOnCancel,
} from '@/lib/points-dual-wallet-service';
import { buildDualWalletAdjustments, buildDualWalletPreviewLines, validateDualWalletPaymentCompatibility } from '@/lib/points-dual-wallet-checkout';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';
import { validateCorporateInvoiceInput } from '@/lib/order-invoice';
import { customerCanReadOrder } from '@/lib/customer-order-access';
import { requireOrganizationPermission } from '@/lib/organization-service';
import { emailKeyedAccess } from '@/lib/verified-email-access';
import { writeAuditLog } from '@/lib/audit';
import { commerceLineRefFromRecord, readVariantId, reviewCommerceLinesWithCatalog } from '@/lib/commerce-line-catalog';
import { decideCommerceLineReview, type CommerceLineFinding } from '@/lib/commerce-line-review';
import { ownerPrepaySettlementViews } from '@/lib/order-prepay-settlement';
import { customerOrderStatusMetadata, getLatestAlipayAttempt, merchantOrderApprovalPreview, ORDER_APPROVAL_INCLUDE, orderApprovalConflict, verifyMerchantOrderAcceptance } from '@/lib/order-approval';

const customerEventLabels: Record<string,string> = {
  order_created: '订单已提交', items_updated: '订单商品已更新', status_changed: '订单状态已更新',
  shipment_created: '商品已发出', customer_delivery_confirmed: '商品已按实际收货确认交付',
  shipment_shortfall_confirmed: '包裹已核实短少或退回，正在办理后续交付', organization_order_approved: '组织已审核订单',
};

function customerEvents(events: { id: string; type: string; createdAt: Date; metadata: string | null }[]) {
  return events.flatMap(({ id, type, createdAt, metadata }) => {
    if (!Object.hasOwn(customerEventLabels, type)) return [];
    const event = { id, type, createdAt, message: customerEventLabels[type] };
    if (type !== 'organization_order_approved') return [event];
    const details = jsonObject(metadata);
    const snapshot = purchaseObject(details.snapshot);
    const lines = Array.isArray(snapshot.lines) ? snapshot.lines.map(line => {
      const { name, brand, catalogNumber, spec, unit, quantity, unitPrice, leadTime, conditions } = purchaseObject(line);
      return { name, brand, catalogNumber, spec, unit, quantity, unitPrice, leadTime, conditions };
    }) : [];
    const { total, subtotal, paymentMethod, payee, pointsDiscount, adjustmentTotal } = snapshot;
    return [{ ...event, metadata: JSON.stringify({ version: details.version, snapshot: {
      total, subtotal, paymentMethod, payee, pointsDiscount, adjustmentTotal, lines,
    } }) }];
  });
}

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
        ...ORDER_APPROVAL_INCLUDE,
        statusHistory: { orderBy: { createdAt: 'asc' } },
        shipments: { orderBy: { createdAt: 'desc' }, select: customerShipmentFields },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    if (!isAdmin && !await customerCanReadOrder(user.id, order)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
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

    const { orderItems, statusHistory, events, paymentAttempts, ...rest } = order;
    const settlementViews = await ownerPrepaySettlementViews(prisma, [order]);
    const creditReviewPending = order.status === 'pending'
      && isPostDeliveryPaymentMethod(order.paymentMethod)
      && order.events.some((event) => event.type === 'credit_review_required');
    return NextResponse.json({
      ...rest,
      receivable: undefined,
      items: orderItems.map(orderItemView),
      inquiry,
      events: isAdmin ? events : customerEvents(events),
      statusHistory: isAdmin ? statusHistory : statusHistory.map(({ id, fromStatus, toStatus, createdAt, metadata }) => ({
        id, fromStatus, toStatus, createdAt, metadata: jsonObject(metadata).action === 'accept_order'
          && jsonObject(metadata).version === 2 ? customerOrderStatusMetadata(metadata) : null,
      })),
      ...(isAdmin ? { approvalPreview: await merchantOrderApprovalPreview(prisma, order) } : {}),
      payment: getAlipayPaymentSummary(order, getLatestAlipayAttempt(paymentAttempts)),
      ownerPrepaySettlement: settlementViews.get(order.id) ?? null,
      creditReviewPending,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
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

  let accepting = false;
  try {
    const body = await req.json();
    accepting = isPlatformAdmin && body.status === 'confirmed';
    const stepUpToken = isPlatformAdmin ? extractStepUpToken(body) : undefined;
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        adjustments: true,
        paymentAttempts: { where: { provider: 'alipay' }, select: { id: true }, take: 1 },
        receivable: { select: { id: true, status: true } },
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
      const admin = await authorizeAdminOrderMutation(orderStatusRequiresFinanceWrite({
        currentStatus: order.status,
        nextStatus: body.status,
        paymentMethod: order.paymentMethod,
        hasOpenReceivable,
      }) ? 'finance.write' : 'orders.write', stepUpToken);
      if (admin instanceof NextResponse) return admin;
      user = admin;
      if (body.status === 'confirmed' && order.ownerScope === 'organization' && body.action !== 'accept_order') {
        return NextResponse.json({ error: '请从管理后台确认 Libereal 接单。' }, { status: 409 });
      }
    }

    if (!isPlatformAdmin) {
      if (order.ownerScope === 'organization' && order.organizationId) {
        try {
          await requireOrganizationPermission(user.id, order.organizationId, 'organization.orders.review');
        } catch {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
        if (
          body.items !== undefined
          || body.paymentMethod !== undefined
          || body.invoiceTitle !== undefined
          || body.invoiceTaxId !== undefined
          || !['confirmed', 'cancelled'].includes(body.status)
        ) {
          return NextResponse.json({ error: '组织成员只能审核订单状态' }, { status: 403 });
        }
        if (order.customerId === user.id) {
          return NextResponse.json({ error: '订单创建者不能审核本人订单' }, { status: 403 });
        }
        if (body.status === 'confirmed') {
          return NextResponse.json({ error: '请在组织采购页面查看订单明细后提交组织审核。', code: 'ORG_ORDER_REVIEW_PREVIEW_REQUIRED' }, { status: 409 });
        }
      } else {
        const ownsPersonalOrder = order.ownerScope === 'personal'
          && (order.customerId === user.id || await emailKeyedAccess(user.id, order.email));
        if (
          !ownsPersonalOrder
          || body.status !== 'cancelled'
          || body.items !== undefined
          || body.paymentMethod !== undefined
          || body.invoiceTitle !== undefined
          || body.invoiceTaxId !== undefined
        ) {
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
      if (currentPaymentMethod !== null && normalizedPaymentMethod === null) {
        return NextResponse.json({ error: 'PAYMENT_METHOD_REQUIRED' }, { status: 400 });
      }
      const hasOpenReceivable = Boolean(order.receivable && receivableOccupiesCredit(order.receivable.status));
      if (
        normalizedPaymentMethod !== currentPaymentMethod
        && (!isAutoCloseableOrderStatus(order.status) || order.paidAt || order.paymentAttempts.length > 0 || hasOpenReceivable)
      ) {
        return NextResponse.json({ error: 'PAYMENT_METHOD_LOCKED' }, { status: 409 });
      }
      if (order.cashWalletCentsUsed > 0 && normalizedPaymentMethod) {
        const paymentCompat = validateDualWalletPaymentCompatibility(normalizedPaymentMethod, order.cashWalletCentsUsed);
        if (!paymentCompat.ok) {
          return NextResponse.json({ error: paymentCompat.error, code: paymentCompat.code }, { status: 400 });
        }
      }
      updateData.paymentMethod = normalizedPaymentMethod;
      effectivePaymentMethod = normalizedPaymentMethod;
    }

    let confirmedLineWarnings: CommerceLineFinding[] = [];
    let prospectiveItems: Prisma.OrderItemCreateWithoutOrderInput[] | undefined;
    const normalizedEffectivePaymentMethod = normalizeOrderPaymentMethod(effectivePaymentMethod);
    const hasInvoiceEdit = isPlatformAdmin && (body.invoiceTitle !== undefined || body.invoiceTaxId !== undefined);
    if (hasInvoiceEdit) {
      if (['completed', 'cancelled', 'closed'].includes(order.status)) {
        return NextResponse.json({ error: '已完成或已关闭订单不能修改开票信息' }, { status: 409 });
      }
      if (normalizedEffectivePaymentMethod !== 'bank_transfer') {
        return NextResponse.json({ error: '仅对公转账订单支持填写开票信息' }, { status: 400 });
      }
      const invoiceCheck = validateCorporateInvoiceInput({
        paymentMethod: effectivePaymentMethod,
        invoiceTitle: body.invoiceTitle !== undefined ? body.invoiceTitle : order.invoiceTitle,
        invoiceTaxId: body.invoiceTaxId !== undefined ? body.invoiceTaxId : order.invoiceTaxId,
        required: false,
      });
      if (!invoiceCheck.ok) {
        return NextResponse.json({ error: invoiceCheck.error, field: invoiceCheck.field }, { status: 400 });
      }
      updateData.invoiceTitle = invoiceCheck.invoiceTitle;
      updateData.invoiceTaxId = invoiceCheck.invoiceTaxId;
    }
    if (body.status === 'confirmed' && normalizedEffectivePaymentMethod === 'alipay' && !order.paidAt) {
      return NextResponse.json({ error: 'ALIPAY_PAYMENT_REQUIRED' }, { status: 409 });
    }
    if (
      body.status === 'confirmed'
      && normalizedEffectivePaymentMethod !== 'alipay'
      && !isPostDeliveryPaymentMethod(effectivePaymentMethod)
    ) {
      return NextResponse.json({ error: 'PAYMENT_METHOD_REQUIRED' }, { status: 409 });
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
      if (order.rebatePointsPolicyVersion != null && order.paidAt != null) {
        return NextResponse.json({ error: 'DUAL_WALLET_ORDER_ITEMS_LOCKED' }, { status: 409 });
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
      prospectiveItems = toOrderItemCreates(pricedItems);
      replacementItems = prospectiveItems;
      const previewAdjustments = order.rebatePointsPolicyVersion != null
        ? order.adjustments.filter((adj) => adj.type !== 'rebate_points_redeem' && adj.type !== 'cash_wallet_redeem')
        : order.adjustments;
      try {
        const amounts = calculateOrderAmounts(
          pricedItems.map((item) => ({ unitPrice: item.price, quantity: item.quantity })),
          previewAdjustments,
        );
        updateData.subtotal = amounts.subtotal;
        updateData.adjustmentTotal = amounts.adjustmentTotal;
        updateData.total = amounts.total;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'INVALID_ORDER_AMOUNT';
        return NextResponse.json({ error: message }, { status: 400 });
      }
    }

    let confirmedInquiryId: string | null = null;
    if (Object.keys(updateData).length > 0) {
      if (isPlatformAdmin) {
        const consumedFailure = await consumeAdminOrderStepUp(user, stepUpToken);
        if (consumedFailure) return consumedFailure;
      }
      const result = await prisma.$transaction(async (tx) => {
        if ((body.status === 'cancelled' || body.status === 'closed')
          && await recordOrderChangeDuringAlipayReview(tx, id, user, body.status, body.reason)) return { blocked: true } as const;
        if (
          (body.status === 'confirmed' && order.status !== 'confirmed')
          || (replacementItems && !isInactiveOrderStatus(body.status))
        ) {
          await assertCustomerNotDeactivated(tx, order.customerId, order.email);
        }
        if (accepting || body.items !== undefined) await assertOrderPricingResolved(tx, id, prospectiveItems);
        if (accepting && (body.items !== undefined || body.paymentMethod !== undefined)) {
          throw new Error('ORDER_APPROVAL_SAVE_CHANGES_FIRST');
        }
        await requirePhysicalStatus(tx, id, order.status, body.status);
        const acceptance = accepting ? await verifyMerchantOrderAcceptance(tx, id, body.approvalVersion) : null;
        if ((body.status === 'cancelled' || body.status === 'closed') && body.status !== order.status) {
          const inactive = await tx.order.updateMany({
            where: { id, status: order.status, ...(body.status === 'cancelled' || normalizedEffectivePaymentMethod === 'alipay' ? { paidAt: null } : {}),
              NOT: { paymentAttempts: { some: alipayReceiptWhere } } },
            data: { status: body.status, autoCloseAt: null },
          });
          if (inactive.count !== 1) throw new Error('ORDER_CANCELLATION_CONFLICT');
        }
        const hadDualWallet = order.rebatePointsPolicyVersion != null;
        const priorRebatePointsUsed = order.rebatePointsUsed ?? 0;
        const priorCashWalletCentsUsed = order.cashWalletCentsUsed ?? 0;
        const priorWalletSource = order.pointsGroupId ? 'group' : 'personal';

        if (replacementItems) {
          if (hadDualWallet) {
            const releasedDual = await releaseUnpaidOrderDualWalletHold(tx, id, user.id);
            if (!releasedDual.ok) throw new Error('DUAL_WALLET_ORDER_ITEMS_LOCKED');
            await tx.orderAdjustment.deleteMany({
              where: { orderId: id, type: { in: ['rebate_points_redeem', 'cash_wallet_redeem'] } },
            });
          }
          // Cancellation already claimed the order above. Otherwise recheck
          // editability under the write lock before deletion cascades to holds.
          if (!isInactiveOrderStatus(body.status)) {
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
          ...(hasInvoiceEdit ? [{
            type: 'invoice_info_updated',
            actorId: user.id,
            actorEmail: user.email,
            message: '管理员更新了对公转账开票信息',
            metadata: JSON.stringify({
              invoiceTitle: updateData.invoiceTitle ?? null,
              invoiceTaxId: updateData.invoiceTaxId ?? null,
            }),
          }] : []),
        ];
        const updated = await tx.order.update({
          where: { id, ...(acceptance ? { status: 'pending', archivedAt: null } : {}) },
          data: {
            ...updateData,
            ...(body.status && body.status !== order.status ? {
              statusHistory: {
                create: {
                  fromStatus: order.status,
                  toStatus: body.status,
                  actorId: user.id,
                  actorEmail: user.email,
                  reason: body.reason || null,
                  ...(acceptance ? { metadata: acceptance.metadata } : {}),
                },
              },
            } : {}),
            ...(eventCreates.length ? { events: { create: eventCreates } } : {}),
          },
          include: replacementItems ? {
            orderItems: {
              orderBy: { position: 'asc' },
              select: { id: true, position: true, productId: true, unitPrice: true, quantity: true, metadata: true },
            },
            adjustments: true,
          } : undefined,
        });
        if (hasInvoiceEdit) {
          await writeAuditLog({
            actorId: user.id,
            actorEmail: user.email,
            action: 'order.invoice_updated',
            resource: 'orders',
            targetType: 'Order',
            targetId: id,
            before: { invoiceTitle: order.invoiceTitle ?? null, invoiceTaxId: order.invoiceTaxId ?? null },
            after: { invoiceTitle: updateData.invoiceTitle ?? null, invoiceTaxId: updateData.invoiceTaxId ?? null },
          }, tx);
        }
        if (replacementItems && hadDualWallet && !isInactiveOrderStatus(body.status) && order.customerId) {
          const updatedWithLines = updated as typeof updated & {
            orderItems: Array<{ id: string; position: number; productId: string | null; unitPrice: number; quantity: number; metadata: string | null }>;
            adjustments: Array<{ type: string; amount: number }>;
          };
          const couponDiscountYuan = updatedWithLines.adjustments
            .filter((adj) => adj.type === 'coupon')
            .reduce((sum, adj) => sum + Math.max(0, -adj.amount), 0);
          const dualLines = buildDualWalletPreviewLines({
            items: updatedWithLines.orderItems.map((item) => ({
              productId: item.productId,
              variantId: readVariantId(item as unknown as Record<string, unknown>),
              quantity: item.quantity,
              lineTotal: item.unitPrice * item.quantity,
            })),
            couponDiscountYuan,
            inquiryQuoteConfirmed: Boolean(order.inquiryId),
          });
          let preview = await previewDualWalletCheckout(tx, {
            userId: order.customerId,
            policy: getActivePointsTierPolicy(),
            lines: dualLines,
            requestedRebatePoints: priorRebatePointsUsed,
            requestedCashWalletCents: priorCashWalletCentsUsed,
            walletSource: priorWalletSource,
            useGroupWallets: priorWalletSource === 'group',
          });
          if (!preview.ok && priorRebatePointsUsed === 0 && priorCashWalletCentsUsed === 0) {
            preview = await previewDualWalletCheckout(tx, {
              userId: order.customerId,
              policy: getActivePointsTierPolicy(),
              lines: dualLines,
              requestedRebatePoints: 0,
              requestedCashWalletCents: 0,
              walletSource: 'personal',
              useGroupWallets: false,
            });
          }
          if (!preview.ok) throw new Error('DUAL_WALLET_ORDER_ITEMS_LOCKED');

          const dualAdjustments = buildDualWalletAdjustments(preview.allocation);
          if (dualAdjustments.length > 0) {
            await tx.orderAdjustment.createMany({
              data: dualAdjustments.map((adj) => ({
                orderId: id,
                type: adj.type,
                label: adj.label,
                amount: adj.amount,
                reason: adj.reason ?? null,
              })),
            });
          }
          const finalAmounts = calculateOrderAmounts(
            updatedWithLines.orderItems.map((item) => ({ unitPrice: item.unitPrice, quantity: item.quantity })),
            [...updatedWithLines.adjustments, ...dualAdjustments],
          );
          await tx.order.update({
            where: { id },
            data: {
              subtotal: finalAmounts.subtotal,
              adjustmentTotal: finalAmounts.adjustmentTotal,
              total: finalAmounts.total,
            },
          });
          const lineIdToOrderItemId = new Map(
            updatedWithLines.orderItems.map((oi) => [`L${oi.position}`, oi.id]),
          );
          const committed = await commitOrderDualWalletAllocation(tx, {
            orderId: id,
            userId: order.customerId,
            groupId: preview.groupId,
            allocation: preview.allocation,
            lineIdToOrderItemId,
            reason: '管理员修改订单商品后重算积分',
          });
          if (!committed.ok) throw new Error('DUAL_WALLET_ORDER_ITEMS_LOCKED');
        }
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
        if (acceptance) {
          if (isPostDeliveryPaymentMethod(acceptance.order.paymentMethod)) await reserveOrderCredit(tx, id, user.id);
          await reserveOrderInventory(tx, id, user.id, '订单确认预占库存', { catalogLinesOnly: true });
          await prepareOrderPurchases(tx, id, user);
          if (order.rebatePointsPolicyVersion && order.customerId && (order.rebatePointsEarned ?? 0) > 0) {
            await creditOrderPendingRebatePoints(tx, { orderId: id, userId: order.customerId });
          }
          await tx.notification.create({
            data: {
              email: acceptance.order.email, role: 'customer', type: 'order_status_changed',
              title: '订单状态更新', content: `订单 ${id} 状态已更新为：${ORDER_STATUS_LABELS.confirmed}`,
              linkUrl: '/account/orders', metadata: JSON.stringify({ orderId: id, status: 'confirmed' }),
            },
          });
        } else if (body.items !== undefined && !isInactiveOrderStatus(body.status)) {
          await reserveOrderInventory(tx, id, user.id, '修改订单后预占库存', { catalogLinesOnly: true });
        }
        if (isInactiveOrderStatus(body.status) && !isInactiveOrderStatus(order.status)) {
          await closeOrderRepricing(tx, id, { id: user.id, email: user.email });
          if (isPostDeliveryPaymentMethod(effectivePaymentMethod)) await releaseOrderReceivableOnCancellation(tx, id, user.id);
          if (body.items === undefined) await releaseOrderInventory(tx, id, user.id);
          await restoreRedeemedOrderCoupons(tx, id);
          const cancelReason = body.status === 'closed' ? '订单关闭退回积分' : '订单取消退回积分';
          const dualRev = await reverseAllOrderDualWalletLinesOnCancel(tx, {
            orderId: id,
            actorUserId: user.id,
            reason: cancelReason,
          });
          if (!dualRev.ok) {
            throw new Error(POINTS_REFUND_FAILED, { cause: dualRev.error });
          }
          if (!dualRev.handled) {
            const originalPaidYuan = Math.round((order.total + (order.pointsDiscount || 0)) * 100) / 100;
            requirePointsRefund(await refundOrderPointsProportionally(tx, {
              orderId: id,
              refundYuan: originalPaidYuan,
              originalPaidYuan,
              actorUserId: user.id,
              reason: cancelReason,
            }));
          }
        }
        if (body.status === 'completed' && order.status !== 'completed' && updated.customerId && updated.paidAt) {
          await recalculateUserTier(tx, updated.customerId, new Date(), { settlement: true, actorId: user.id });
        }
        return { blocked: false, confirmedInquiryId: acceptance?.order.inquiryId ?? null } as const;
      }, { isolationLevel: 'Serializable' });
      if (result.blocked) return NextResponse.json(alipayCancellationPending, { status: 409 });
      confirmedInquiryId = result.confirmedInquiryId;
    }

    // On confirm: clear user's isNewUser flag
    if (confirmedInquiryId) {
      try {
        const inquiryRow = await prisma.inquiry.findUnique({
          where: { id: confirmedInquiryId },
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

    if (!accepting && body.status && body.status !== order.status) {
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
    const approvalConflict = accepting && orderApprovalConflict(err);
    if (approvalConflict) return NextResponse.json(approvalConflict, { status: 409 });
    if ((err as { code?: string })?.code === 'P2025') return NextResponse.json({ error: '订单已变化，请重新查看。' }, { status: 409 });
    if (message === 'QUOTE_REPRICE_REQUIRED') return NextResponse.json({ error: '商品价格已变化，请先完成原订单价格复核', code: message }, { status: 409 });
    if (message === 'FULFILLMENT_RECORDS_REQUIRED') return NextResponse.json({ error: '请先按发货明细登记实际运送和签收情况。' }, { status: 409 });
    if (message === 'CREDIT_RESERVATION_REVIEW_REQUIRED' || message === 'CREDIT_ACCOUNT_NOT_FOUND') {
      return NextResponse.json({ error: '请联系财务核对原订单的授信预占。', code: message }, { status: 409 });
    }
    if (message === POINTS_REFUND_FAILED) {
      return NextResponse.json({ error: POINTS_REFUND_FAILED }, { status: 409 });
    }
    if (err instanceof CustomerUnavailableProductError) {
      return NextResponse.json({ error: err.customerMessage, code: 'CATALOG_LINE_UNAVAILABLE' }, { status: 409 });
    }
    if (['CREDIT_LIMIT_EXCEEDED', 'CREDIT_ACCOUNT_SUSPENDED', 'CREDIT_USER_NOT_FOUND', 'RECEIVABLE_NOT_FOUND', 'INVALID_ORDER_TRANSITION', 'INVENTORY_CATALOG_UNRESOLVED', 'INVENTORY_PRODUCT_NOT_FOUND', 'INSUFFICIENT_AVAILABLE_INVENTORY', 'VARIANT_INSUFFICIENT_STOCK', 'ALIPAY_PAYMENT_REQUIRED', 'PAID_ORDER_REFUND_REQUIRED', 'ORDER_CANCELLATION_CONFLICT', 'ORDER_ITEMS_LOCKED', 'DUAL_WALLET_ORDER_ITEMS_LOCKED', 'SHIPMENT_REQUIRED'].includes(message)) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (['INVALID_ORDER_STATUS', 'INVALID_ORDER_AMOUNT'].includes(message)) return NextResponse.json({ error: message }, { status: 400 });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
