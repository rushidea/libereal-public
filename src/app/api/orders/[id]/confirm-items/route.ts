import { assertCustomerNotDeactivated, AmbiguousCheckoutCustomerError, DeactivatedCustomerError } from '@/lib/checkout-account';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireActiveSession, requireAdmin } from '@/lib/session';
import { orderItemView, toOrderItemCreates } from '@/lib/commerce-records';
import { canAccessOrganizationRecord } from '@/lib/organization-record-access';
import { requireOrganizationPermission } from '@/lib/organization-service';
import { orderAutoCloseAt } from '@/lib/order-auto-close';
import { initialOrderStatus } from '@/lib/order-domain';
import { buildCheckoutRequestFingerprint, isUniqueConstraintError, validCheckoutAttemptId } from '@/lib/checkout-idempotency';
import { isInquiryLinkedOrderConflict, withAllocatedInquiryOrderNumber } from '@/data/inquiry-order-number';
import { ORDER_NUMBER_BUSY_ERROR } from '@/data/order-number';
import { inquiryQuoteAcceptBlock } from '@/lib/inquiry-status';
import { verifiedEmailMatches } from '@/lib/verified-email-access';
import { countUserValidOrdersForKyc, evaluateOrderKycRequirement, resolveEffectiveKycStatus } from '@/lib/kyc';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import {
  isFullyPaidByBluePointsOrder,
  saveUserInvoiceProfileIfPresent,
  validateCorporateInvoiceInput,
} from '@/lib/order-invoice';
import { adminActingPointsError } from '@/lib/admin-acting-points';
import { checkoutSettlementAdjustments, type CheckoutAdjustment } from '@/lib/checkout-payment';
import { loadShippingItemsMetadata } from '@/lib/checkout-shipping-loader';
import { calculateOrderAmounts } from '@/lib/order-domain';
import { normalizePointsIntent } from '@/lib/points-checkout';
import { assertCheckoutPointsAvailable, settleCheckoutPayment } from '@/lib/checkout-payment-settlement';
import { applyOrderPointsDeduction } from '@/lib/points-checkout-service';
import {
  buildDualWalletAdjustments,
  buildDualWalletPreviewLines,
  parseDualWalletCheckoutIntent,
  toCustomerSafeDualWalletSummary,
  validateDualWalletPaymentCompatibility,
} from '@/lib/points-dual-wallet-checkout';
import { commitOrderDualWalletAllocation, previewDualWalletCheckout } from '@/lib/points-dual-wallet-service';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';
import { evaluatePostDeliveryCredit } from '@/lib/customer-credit';
import { assertQuoteAcceptanceStock, quoteAcceptancePointsAudit } from '@/lib/quote-acceptance-guards';
import { isFormalMemberUser } from '@/lib/product-pricing';
import {
  isVariantStockInsufficientError,
  reserveOrderInventory,
  VARIANT_STOCK_INSUFFICIENT,
  VARIANT_STOCK_INSUFFICIENT_MESSAGE,
} from '@/lib/inventory';
import { acceptanceQuantityError, lineTotalForAcceptedQuantity, quoteLineFulfillment, requestedQuantityFromBody, validateAcceptedQuantity } from '@/lib/quote-acceptance';
import { quoteIsExpired, quoteValidUntilPassed } from '@/lib/quote-expiry';
import { settleExpiredQuotes } from '@/lib/quote-expiry-settle';
import { assertBrandDiscountPricesCurrent, discountPricingFailure } from '@/lib/pricing';
import { jsonObject } from '@/lib/order-catalog-repricing';
import { CustomerUnavailableProductError } from '@/lib/product-visibility';

class InquiryAcceptRejected extends Error {
  code: 'INQUIRY_DECLINED' | 'INQUIRY_CLOSED' | 'INQUIRY_ARCHIVED' | 'INQUIRY_NOT_ACCEPTABLE';

  constructor(code: InquiryAcceptRejected['code'], message: string) {
    super(message);
    this.name = 'InquiryAcceptRejected';
    this.code = code;
  }
}

class CommerceAccountBlocked extends Error {
  readonly code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_FROZEN' | 'ACCOUNT_BLOCKED' | 'ACCOUNT_APPROVAL_PENDING';

  constructor(code: CommerceAccountBlocked['code'], message: string) {
    super(message);
    this.name = 'CommerceAccountBlocked';
    this.code = code;
  }
}

interface OrderItem {
  productId?: string | null;
  catalogNumber?: string | null;
  name: string;
  price: number;
  quantity: number;
  quotedQuantity?: number | null;
  shippedQty: number;
  leadTime?: string | null;
  status: string;
  pricingSnapshot?: string | null;
  metadata?: string | null;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const activeUser = await requireActiveSession();
  if (activeUser instanceof NextResponse) return activeUser;
  if (activeUser.role === 'admin') {
    const admin = await requireAdmin('orders.write');
    if (admin instanceof NextResponse) return admin;
  }
  const session = { user: activeUser };

  try {
    const body = await req.json() as Record<string, unknown>;
    const { itemIndices, quantities, quoteId, quoteVersion, acceptanceAttemptId, paymentMethod, invoiceTitle, invoiceTaxId, addressId, addressText, personalPoints, groupPoints, groupId,
      pointsMode, requestedRebatePoints, requestedCashWalletCents, walletSource, useGroupWallets } = body as {
      itemIndices?: unknown; quantities?: unknown; quoteId?: unknown; quoteVersion?: unknown; acceptanceAttemptId?: unknown;
      paymentMethod?: unknown; invoiceTitle?: unknown; invoiceTaxId?: unknown; addressId?: unknown; addressText?: unknown; personalPoints?: unknown; groupPoints?: unknown; groupId?: unknown;
      pointsMode?: unknown; requestedRebatePoints?: unknown; requestedCashWalletCents?: unknown; walletSource?: unknown; useGroupWallets?: unknown;
    };
    const dualIntent = parseDualWalletCheckoutIntent({
      pointsMode, requestedRebatePoints, requestedCashWalletCents, walletSource, useGroupWallets, personalPoints, groupPoints,
    });
    if (!dualIntent.ok) {
      return NextResponse.json({ error: dualIntent.error }, { status: 400 });
    }
    if (!Array.isArray(itemIndices) || itemIndices.length === 0) {
      return NextResponse.json({ error: 'itemIndices must be a non-empty array' }, { status: 400 });
    }
    if (itemIndices.some((idx) => !Number.isInteger(idx) || idx < 0) || new Set(itemIndices).size !== itemIndices.length) {
      return NextResponse.json({ error: '商品索引必须是唯一非负整数' }, { status: 400 });
    }
    const headerAttemptId = req.headers.get('idempotency-key');
    if (headerAttemptId !== null && acceptanceAttemptId !== undefined && headerAttemptId !== acceptanceAttemptId) return NextResponse.json({ error: '幂等键不一致' }, { status: 400 });
    const attemptId = acceptanceAttemptId ?? headerAttemptId ?? undefined;
    if (attemptId !== undefined && !validCheckoutAttemptId(attemptId)) return NextResponse.json({ error: '报价确认幂等键格式无效' }, { status: 400 });
    const explicitPayment = typeof paymentMethod === 'string' && paymentMethod.trim() !== '';
    const normalizedPayment = explicitPayment ? normalizeOrderPaymentMethod(paymentMethod) : null;
    if (explicitPayment && !normalizedPayment) {
      return NextResponse.json({ error: '请选择有效的付款方式' }, { status: 400 });
    }
    const pointsIntent = normalizePointsIntent({ personalPoints, groupPoints, groupId });
    if ((pointsIntent.personalPoints > 0 || pointsIntent.groupPoints > 0) && !normalizedPayment) {
      return NextResponse.json({ error: '请选择有效的付款方式' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id as string },
      select: {
        id: true,
        role: true,
        email: true,
        emailVerified: true,
        isFrozen: true,
        deactivatedAt: true,
        isBlacklisted: true,
        approvalStatus: true,
      },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const isAdmin = user.role === 'admin';
    // A stale or mocked session must not let a deactivated customer accept a
    // quote. Administrators can still accept on behalf of a customer.
    if (!isAdmin) {
      if (user.deactivatedAt) {
        return NextResponse.json({ error: '账户已停用，暂时无法接受报价或提交订单。', code: 'ACCOUNT_DEACTIVATED' }, { status: 403 });
      }
      if (user.isFrozen) {
        return NextResponse.json({ error: '账户已冻结，暂时无法接受报价或提交订单。', code: 'ACCOUNT_FROZEN' }, { status: 403 });
      }
      if (user.isBlacklisted || user.approvalStatus === 'rejected') {
        return NextResponse.json({ error: '账户当前无法接受报价或提交订单。', code: 'ACCOUNT_BLOCKED' }, { status: 403 });
      }
      if (user.approvalStatus === 'pending') {
        return NextResponse.json(
          {
            error: '您的账户正在等待管理员审核确认，审核通过后即可接受报价并下单；如有加急需求请联系客服。',
            code: 'ACCOUNT_APPROVAL_PENDING',
          },
          { status: 403 },
        );
      }
    }
    // 管理员代客接受报价不能代扣客户积分。未传或 0 仍可接受。不新增权限。
    // 代接受生成且尚未支付的订单，由客户本人在付款前调用 POST /api/orders/:orderId/prepay-settlement 选择积分和优惠券。管理员不能代选。
    // 已过期报价（status 为 expired，或 sent 且 validUntil 已到）不能接受，返回 QUOTE_EXPIRED，并把询价标为 quote_expired。不新增权限。
    // 报价有效期内可以分批确认：每次确认新建一张订单，询价保持 quote_sent，直到可下单的报价行全部完成才把报价标为 accepted、询价标为 closed。
    // 询价已放弃、已关闭、已归档，或不是 quote_sent 时不能继续确认。不新增权限。
    // 由此生成的订单号统一为「ORD-<案号根>-<inquiryOrderSeq>」（复用原询价案号根；非标旧询价分配新案号根）。
    // 购物车和后台代客下单生成无分批后缀的「ORD-YYYYMMDD-XXXX」。不新增权限。
    if (isAdmin) {
      if (dualIntent.mode === 'dual_wallet' && (dualIntent.requestedRebatePoints > 0 || dualIntent.requestedCashWalletCents > 0)) {
        return NextResponse.json({ error: '管理员代客接受报价不能代扣客户积分或现金钱包' }, { status: 400 });
      }
      const pointsError = adminActingPointsError({ personalPoints, groupPoints, groupId });
      if (pointsError) return NextResponse.json({ error: pointsError }, { status: 400 });
    }

    const inquiry = await prisma.inquiry.findUnique({
      where: { id },
      include: {
        quotes: {
          orderBy: { version: 'desc' },
          take: 1,
          include: { items: { orderBy: { position: 'asc' } } },
        },
      },
    });
    if (!inquiry) {
      return NextResponse.json({ error: 'Inquiry not found' }, { status: 404 });
    }

    if (!isAdmin) {
      if (inquiry.ownerScope === 'organization') {
        if (!inquiry.organizationId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        try {
          await requireOrganizationPermission(user.id, inquiry.organizationId, 'organization.orders.create');
        } catch {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      } else if (inquiry.userId !== user.id && !verifiedEmailMatches(user, inquiry.email)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const fingerprint = attemptId ? buildCheckoutRequestFingerprint({ operation: 'quote-confirmation', actorId: user.id, organizationId: inquiry.organizationId, ownerScope: inquiry.ownerScope, request: { ...body, inquiryId: id, quoteId: quoteId ?? null, quoteVersion: quoteVersion ?? null } }) : null;
    const scopedAttemptId = attemptId ? `quote:${attemptId}` : null;
    const existing = scopedAttemptId ? await prisma.order.findUnique({ where: { checkoutAttemptId: scopedAttemptId } }) : null;
    if (existing && scopedAttemptId) {
      if (existing.inquiryId !== id || existing.organizationId !== inquiry.organizationId || existing.ownerScope !== inquiry.ownerScope || existing.checkoutRequestFingerprint !== fingerprint) return NextResponse.json({ error: '幂等键已用于其他报价确认', code: 'QUOTE_STALE' }, { status: 409 });
      return NextResponse.json({ order: existing, orderId: existing.id, replayed: true });
    }

    const quote = inquiry.quotes[0];
    if (inquiry.hasUnresolvedPricing) {
      return NextResponse.json({ error: '商品价格已变化，报价正在重新核算，请等待更新后的报价', code: 'QUOTE_REPRICE_REQUIRED' }, { status: 409 });
    }
    if (!quote) {
      return NextResponse.json({ error: 'Quote not sent yet' }, { status: 400 });
    }
    if (quoteId !== undefined && (typeof quoteId !== 'string' || quote.id !== quoteId || (quoteVersion !== undefined && quote.version !== quoteVersion))) {
      return NextResponse.json({ error: '报价版本已变化，请刷新后重新确认。', code: 'QUOTE_VERSION_CONFLICT' }, { status: 409 });
    }
    if (quote.status !== 'sent' || quoteIsExpired(quote)) {
      if (quote.status === 'expired' || quoteIsExpired(quote)) {
        await settleExpiredQuotes(prisma, [id]);
        return NextResponse.json({ error: '报价已过期，请刷新后重新确认。', code: 'QUOTE_EXPIRED' }, { status: 400 });
      }
      return NextResponse.json({ error: '报价版本已变化，请刷新后重新确认。', code: 'QUOTE_VERSION_CONFLICT' }, { status: 409 });
    }
    const acceptBlock = inquiryQuoteAcceptBlock(inquiry);
    if (acceptBlock) return NextResponse.json({ error: acceptBlock.error, code: acceptBlock.code }, { status: 409 });

    try {
      const orderItems: OrderItem[] = [];
      const accepted: Array<{ quoteItemId: string; quantity: number; previousOrderedQty: number; nextOrderedQty: number; quotedQuantity: number }> = [];
      for (const idx of itemIndices) {
        const item = quote.items[idx];
        if (!item) return NextResponse.json({ error: '商品索引不存在' }, { status: 400 });
        if (!item.available || item.orderedQty >= item.quantity) throw new Error('QUOTE_CONFLICT');
        const remaining = item.quantity - item.orderedQty;
        const requested = requestedQuantityFromBody(quantities, idx, remaining);
        if (requested == null) return NextResponse.json({ error: '报价商品数量必须是正整数' }, { status: 400 });
        const validated = validateAcceptedQuantity({
          quotedQuantity: item.quantity,
          orderedQty: item.orderedQty,
          requested,
          metadata: item.metadata,
        });
        if (!validated.ok) return NextResponse.json({ error: acceptanceQuantityError(validated.code) }, { status: 400 });
        const qty = validated.quantity;
        const fulfillment = quoteLineFulfillment({
          quotedQuantity: item.quantity,
          orderedQty: item.orderedQty,
          acceptedQuantity: qty,
        });

        orderItems.push({
          productId: item.productId || null,
          catalogNumber: item.catalogNumber,
          name: item.name,
          price: item.unitPrice,
          quantity: qty,
          quotedQuantity: item.quantity,
          shippedQty: 0,
          leadTime: item.leadTime || null,
          status: 'pending',
          metadata: item.metadata || null,
          pricingSnapshot: item.pricingSnapshot,
        });
        accepted.push({
          quoteItemId: item.id,
          quantity: qty,
          previousOrderedQty: item.orderedQty,
          nextOrderedQty: fulfillment.orderedQty,
          quotedQuantity: item.quantity,
        });
      }

      if (orderItems.length === 0) {
        return NextResponse.json({ error: 'No valid items to order' }, { status: 400 });
      }

      const subtotal = orderItems.reduce((sum, item) => sum + lineTotalForAcceptedQuantity(item.price, item.quantity), 0);
      let resolvedQuoteAddressText = typeof addressText === 'string' && addressText.trim()
        ? addressText.trim()
        : (inquiry.address ?? '');
      if (typeof addressId === 'string' && addressId.trim() && prisma.address?.findFirst) {
        const savedAddress = await prisma.address.findFirst({
          where: { id: addressId.trim(), userId: inquiry.userId ?? user.id },
          select: { address: true },
        }).catch(() => null);
        if (savedAddress?.address) resolvedQuoteAddressText = savedAddress.address;
      }
      const shippingItems = await loadShippingItemsMetadata(
        prisma,
        orderItems.map((item) => ({
          productId: item.productId ?? null,
          metadata: item.metadata ?? null,
          quantity: item.quantity,
          name: item.name,
        })),
      );
      const pointsUserId = inquiry.userId ?? (isAdmin ? null : user.id);
      if (
        !isAdmin
        && dualIntent.mode === 'dual_wallet'
        && (dualIntent.requestedRebatePoints > 0 || dualIntent.requestedCashWalletCents > 0)
        && pointsUserId !== user.id
      ) {
        return NextResponse.json(
          { error: '仅询价归属客户本人可动用个人双钱包或课题组钱包抵扣' },
          { status: 403 },
        );
      }
      if ((pointsIntent.personalPoints > 0 || pointsIntent.groupPoints > 0) && !pointsUserId) {
        return NextResponse.json({ error: '订单缺少客户，不能使用积分抵扣' }, { status: 400 });
      }
      if (dualIntent.mode === 'dual_wallet' && !normalizedPayment) {
        return NextResponse.json({ error: '请选择有效的付款方式' }, { status: 400 });
      }
      if (dualIntent.mode === 'dual_wallet') {
        const paymentCompat = validateDualWalletPaymentCompatibility(normalizedPayment, dualIntent.requestedCashWalletCents);
        if (!paymentCompat.ok) {
          return NextResponse.json({ error: paymentCompat.error, code: paymentCompat.code }, { status: 400 });
        }
      }
      if (dualIntent.mode === 'dual_wallet' && !pointsUserId) {
        return NextResponse.json({ error: '订单缺少客户，不能使用双钱包结算' }, { status: 400 });
      }

      let dualPreview: {
        allocation: import('@/lib/points-tier-engine').DualWalletCheckoutAllocation;
        groupId: string | null;
        lines: ReturnType<typeof buildDualWalletPreviewLines>;
        adjustments: CheckoutAdjustment[];
        amounts: { subtotal: number; adjustmentTotal: number; total: number };
      } | null = null;
      let settled: {
        paymentMethod: NonNullable<typeof normalizedPayment>;
        intent: ReturnType<typeof normalizePointsIntent>;
        pointsBreakdown: import('@/lib/points-checkout').PointsRedeemBreakdown | null;
        adjustments: CheckoutAdjustment[];
        amountsBeforePoints: { subtotal: number; adjustmentTotal: number; total: number };
        amounts: { subtotal: number; adjustmentTotal: number; total: number };
      } | null = null;

      if (dualIntent.mode === 'dual_wallet' && normalizedPayment && pointsUserId) {
        const dualLines = buildDualWalletPreviewLines({
          items: orderItems.map((item) => {
            let parsedVariantId: string | null = null;
            if (item.metadata) {
              try {
                const parsed = JSON.parse(item.metadata) as { variantId?: unknown };
                if (typeof parsed.variantId === 'string' && parsed.variantId) parsedVariantId = parsed.variantId;
              } catch { /* Ignore malformed quote item metadata. */ }
            }
            return {
              productId: item.productId ?? null,
              variantId: parsedVariantId,
              quantity: item.quantity,
              lineTotal: lineTotalForAcceptedQuantity(item.price, item.quantity),
            };
          }),
          inquiryQuoteConfirmed: true,
        });
        const preview = await previewDualWalletCheckout(prisma, {
          userId: pointsUserId,
          policy: getActivePointsTierPolicy(),
          lines: dualLines,
          requestedRebatePoints: dualIntent.requestedRebatePoints,
          requestedCashWalletCents: dualIntent.requestedCashWalletCents,
          walletSource: dualIntent.walletSource,
          useGroupWallets: dualIntent.useGroupWallets,
        });
        if (!preview.ok) {
          return NextResponse.json({ error: preview.error }, { status: 400 });
        }
        const dualSettlement = checkoutSettlementAdjustments({
          paymentMethod: normalizedPayment,
          netMerchandise: subtotal,
          addressText: resolvedQuoteAddressText,
          items: shippingItems,
        });
        const dualAdjustments: CheckoutAdjustment[] = [
          ...dualSettlement.adjustments,
          ...buildDualWalletAdjustments(preview.allocation),
        ];
        const dualAmounts = calculateOrderAmounts(
          orderItems.map((item) => ({ unitPrice: item.price, quantity: item.quantity })),
          dualAdjustments,
        );
        dualPreview = {
          allocation: preview.allocation,
          groupId: preview.groupId,
          lines: dualLines,
          adjustments: dualAdjustments,
          amounts: dualAmounts,
        };
      } else {
        const settlement = normalizedPayment
          ? await settleCheckoutPayment(prisma, pointsUserId ?? user.id, {
              paymentMethod: normalizedPayment,
              lineItems: orderItems.map((item) => ({ unitPrice: item.price, quantity: item.quantity })),
              platformFeeBase: subtotal,
              addressText: resolvedQuoteAddressText,
              shippingItems,
              personalPoints: pointsIntent.personalPoints,
              groupPoints: pointsIntent.groupPoints,
              groupId: pointsIntent.groupId,
            })
          : null;
        if (settlement && !settlement.ok) {
          return NextResponse.json({ error: settlement.error }, { status: 400 });
        }
        settled = settlement && settlement.ok ? settlement : null;
      }

      const orderPaymentMethod = dualPreview ? normalizedPayment : (settled?.paymentMethod ?? inquiry.paymentMethod);
      const isFullyPaidByBluePoints = isFullyPaidByBluePointsOrder({
        cashWalletCentsUsed: dualPreview?.allocation.totals.cashWalletCentsUsed,
        totalYuan: dualPreview?.amounts.total,
      });
      const invoiceCheck = validateCorporateInvoiceInput({
        paymentMethod: orderPaymentMethod,
        invoiceTitle,
        invoiceTaxId,
        required: !isAdmin,
        fullyPaidByBluePoints: isFullyPaidByBluePoints,
      });
      if (!invoiceCheck.ok) {
        return NextResponse.json(
          { error: invoiceCheck.error, field: invoiceCheck.field, code: 'CORPORATE_INVOICE_REQUIRED' },
          { status: 400 },
        );
      }
      const orderTotal = dualPreview ? dualPreview.amounts.total : (settled?.amounts.total ?? subtotal);
      const orderSubtotal = dualPreview ? dualPreview.amounts.subtotal : (settled?.amounts.subtotal ?? subtotal);
      const orderAdjustmentTotal = dualPreview ? dualPreview.amounts.adjustmentTotal : (settled?.amounts.adjustmentTotal ?? 0);
      const orderAdjustments = dualPreview?.adjustments ?? settled?.adjustments ?? [];

      const fullyCoveredByPoints = orderTotal <= 0;
      const orderStatus = fullyCoveredByPoints ? 'pending' : initialOrderStatus(orderPaymentMethod);
      const legacyPointsRedeemed =
        (settled?.pointsBreakdown?.personalPoints ?? 0) + (settled?.pointsBreakdown?.groupPoints ?? 0);
      const basePointsAudit = quoteAcceptancePointsAudit(
        orderTotal,
        dualPreview
          ? {
              policyVersion: dualPreview.allocation.policyVersion,
              earnedRebatePoints: dualPreview.allocation.totals.earnedRebatePoints,
              redeemedRebatePoints: dualPreview.allocation.totals.redeemedRebatePoints,
              cashWalletCentsUsed: dualPreview.allocation.totals.cashWalletCentsUsed,
            }
          : null,
      );
      const pointsAudit = dualPreview
        ? basePointsAudit
        : { ...basePointsAudit, pointsRedeemed: legacyPointsRedeemed };
      const { orderId, allOrdered, creditReviewRequired, creditReviewSummary } = await withAllocatedInquiryOrderNumber(prisma, id, async (tx, orderId, inquiryOrderSeq) => {
        let allOrdered = false;
        if (isAdmin || inquiry.userId !== user.id) await assertCustomerNotDeactivated(tx, inquiry.userId, inquiry.email);
        const current = await tx.quote.findFirst({ where: { inquiryId: id }, orderBy: { version: 'desc' }, include: { items: true } });
        if (current && (current.status === 'expired' || quoteValidUntilPassed(current.validUntil))) {
          throw new Error('QUOTE_EXPIRED');
        }
        if (!current || current.id !== quote.id || current.version !== quote.version || current.status !== 'sent') {
          throw new Error('QUOTE_CONFLICT');
        }
        const currentItems = new Map(current.items.map((item) => [item.id, item]));
        if (accepted.some(({ quoteItemId }, index) => {
          const item = currentItems.get(quoteItemId);
          const snapshot = orderItems[index];
          return !item || (item.productId || null) !== snapshot.productId || item.catalogNumber !== snapshot.catalogNumber
            || (item.metadata || null) !== snapshot.metadata;
        })) throw new Error('QUOTE_CONFLICT');
        const currentInquiry = await tx.inquiry.findUnique({
          where: { id },
          select: { status: true, archivedAt: true },
        });
        if (!isAdmin) {
          const currentUser = await tx.user.findUnique({
            where: { id: user.id },
            select: {
              isFrozen: true,
              deactivatedAt: true,
              isBlacklisted: true,
              approvalStatus: true,
            },
          });
          if (!currentUser || currentUser.deactivatedAt) {
            throw new CommerceAccountBlocked('ACCOUNT_DEACTIVATED', '账户已停用，暂时无法接受报价或提交订单。');
          }
          if (currentUser.isFrozen) {
            throw new CommerceAccountBlocked('ACCOUNT_FROZEN', '账户已冻结，暂时无法接受报价或提交订单。');
          }
          if (currentUser.isBlacklisted || currentUser.approvalStatus === 'rejected') {
            throw new CommerceAccountBlocked('ACCOUNT_BLOCKED', '账户当前无法接受报价或提交订单。');
          }
          if (currentUser.approvalStatus === 'pending') {
            throw new CommerceAccountBlocked(
              'ACCOUNT_APPROVAL_PENDING',
              '您的账户正在等待管理员审核确认，审核通过后即可接受报价并下单；如有加急需求请联系客服。',
            );
          }
        }
        const blocked = currentInquiry
          ? inquiryQuoteAcceptBlock(currentInquiry)
          : { code: 'INQUIRY_NOT_ACCEPTABLE' as const, error: '当前询价不能确认报价' };
        if (blocked) throw new InquiryAcceptRejected(blocked.code, blocked.error);
        await assertBrandDiscountPricesCurrent(tx, accepted.map(acceptedLine => {
          const line = current.items.find(item => item.id === acceptedLine.quoteItemId)!;
          const snapshot = jsonObject(line.pricingSnapshot);
          return { productId: line.productId, catalogNumber: line.catalogNumber, name: line.name,
            unitPrice: line.unitPrice, quantity: acceptedLine.quantity, lineTotal: line.unitPrice * acceptedLine.quantity,
            pricingSnapshot: line.pricingSnapshot ?? '{}', source: 'db' as const, priceMismatch: false, leadTime: line.leadTime,
            variantId: typeof snapshot.variantId === 'string' ? snapshot.variantId : null };
        }), { inquiryId: id, userId: inquiry.userId, customerEmail: inquiry.email });
        let txDualPreview: { allocation: import('@/lib/points-tier-engine').DualWalletCheckoutAllocation; groupId: string | null } | null = null;
        if (dualPreview && pointsUserId) {
          const recheck = await previewDualWalletCheckout(tx, {
            userId: pointsUserId,
            policy: getActivePointsTierPolicy(),
            lines: dualPreview.lines,
            requestedRebatePoints: dualIntent.mode === 'dual_wallet' ? dualIntent.requestedRebatePoints : 0,
            requestedCashWalletCents: dualIntent.mode === 'dual_wallet' ? dualIntent.requestedCashWalletCents : 0,
            walletSource: dualIntent.mode === 'dual_wallet' ? dualIntent.walletSource : 'personal',
            useGroupWallets: dualIntent.mode === 'dual_wallet' ? dualIntent.useGroupWallets : false,
          });
          if (!recheck.ok) {
            throw new Error(`POINTS_PRECHECK:${recheck.error}`);
          }
          const a = dualPreview.allocation.totals;
          const b = recheck.allocation.totals;
          if (
            recheck.groupId !== dualPreview.groupId
            || a.redeemedRebatePoints !== b.redeemedRebatePoints
            || a.personalRebatePointsUsed !== b.personalRebatePointsUsed
            || a.groupRebatePointsUsed !== b.groupRebatePointsUsed
            || a.cashWalletCentsUsed !== b.cashWalletCentsUsed
            || a.personalCashWalletCentsUsed !== b.personalCashWalletCentsUsed
            || a.groupCashWalletCentsUsed !== b.groupCashWalletCentsUsed
            || a.externalCashPaidCents !== b.externalCashPaidCents
            || a.earnedRebatePoints !== b.earnedRebatePoints
          ) {
            throw new Error('POINTS_PRECHECK:双钱包余额或商品档位已变化，请刷新后重试');
          }
          txDualPreview = { allocation: recheck.allocation, groupId: recheck.groupId };
        } else if (settled?.pointsBreakdown && pointsUserId) {
          await assertCheckoutPointsAvailable(tx, pointsUserId, settled.amountsBeforePoints.total, settled.intent);
        }
        const acceptanceActor = isAdmin ? null : await tx.user.findUnique({
          where: { id: user.id },
          select: { email: true, approvalStatus: true, isNewUser: true, isFrozen: true, isBlacklisted: true, registrationStage: true, identity: true, kycStatus: true, kycVerifiedAt: true, kycDocType: true },
        });
        if (!isAdmin) {
          const effectiveKyc = resolveEffectiveKycStatus({
            kycStatus: acceptanceActor?.kycStatus,
            kycVerifiedAt: acceptanceActor?.kycVerifiedAt,
            kycDocType: acceptanceActor?.kycDocType,
            userIdentity: acceptanceActor?.identity,
          });
          const priorValidOrderCount = (isPostDeliveryPaymentMethod(orderPaymentMethod) && effectiveKyc.status !== 'approved')
            ? await countUserValidOrdersForKyc(tx, user.id, acceptanceActor?.email)
            : 0;
          const kycCheck = evaluateOrderKycRequirement({
            userKycStatus: acceptanceActor?.kycStatus,
            userKycVerifiedAt: acceptanceActor?.kycVerifiedAt,
            userKycDocType: acceptanceActor?.kycDocType,
            userIdentity: acceptanceActor?.identity,
            paymentMethod: orderPaymentMethod,
            priorValidOrderCount,
            orderTotalYuan: orderTotal,
          });
          if (kycCheck.required) {
            throw Object.assign(new Error(kycCheck.message || '当前授信超限，请先完成一次身份认证'), {
              code: 'KYC_REQUIRED',
              kycStatus: kycCheck.kycStatus,
              kycExpired: kycCheck.expired,
              creditOrderRequiresKyc: true,
            });
          }
        }
        const canAcceptLoginOnly = isAdmin || isFormalMemberUser(acceptanceActor);
        const identities = await assertQuoteAcceptanceStock(tx, orderItems.map((item) => ({
          productId: item.productId ?? null,
          catalogNumber: item.catalogNumber,
          name: item.name,
          quantity: item.quantity,
          metadata: item.metadata ?? null,
        })), { canViewLoginOnly: canAcceptLoginOnly });
        const creditEval = await evaluatePostDeliveryCredit(tx, {
          userId: inquiry.userId,
          email: inquiry.email,
          paymentMethod: orderPaymentMethod ?? null,
          total: orderTotal,
        });
        if (creditEval.applicable && creditEval.suspended) {
          throw new Error('CREDIT_ACCOUNT_SUSPENDED');
        }
        const creditReviewRequired = Boolean(creditEval.applicable && creditEval.exceedsLimit);
        const creditReviewSummary = creditReviewRequired && creditEval.applicable
          ? {
              tier: creditEval.tier,
              tierDefaultLimit: creditEval.summary.tierDefaultLimit,
              effectiveLimit: creditEval.summary.effectiveLimit,
              usedAmount: creditEval.summary.usedAmount,
              availableAmount: creditEval.summary.availableAmount,
              orderTotal,
              shortfall: creditEval.shortfall,
            }
          : null;
        for (const item of accepted) {
          const claimed = await tx.quoteItem.updateMany({
            where: { id: item.quoteItemId, quoteId: quote.id, available: true, orderedQty: item.previousOrderedQty, quantity: { gte: item.nextOrderedQty } },
            data: { orderedQty: item.nextOrderedQty },
          });
          if (claimed.count !== 1) throw new Error('QUOTE_CONFLICT');
        }
        const remainingItems = await tx.quoteItem.findMany({ where: { quoteId: quote.id } });
        allOrdered = remainingItems.every((item) => !item.available || item.orderedQty >= item.quantity);
        const created = await tx.order.create({ data: {
          id: orderId,
          inquiryId: id,
          inquiryOrderSeq,
          email: inquiry.email,
          customerId: inquiry.userId,
          organizationId: inquiry.organizationId,
          ownerScope: inquiry.ownerScope,
          subtotal: orderSubtotal,
          adjustmentTotal: orderAdjustmentTotal,
          total: orderTotal,
          status: orderStatus,
          ...(scopedAttemptId ? { checkoutAttemptId: scopedAttemptId, checkoutRequestFingerprint: fingerprint } : {}),
          autoCloseAt: fullyCoveredByPoints ? null : orderAutoCloseAt(orderPaymentMethod),
          paymentMethod: orderPaymentMethod,
          invoiceTitle: invoiceCheck.invoiceTitle,
          invoiceTaxId: invoiceCheck.invoiceTaxId,
          pointsPersonal: settled?.pointsBreakdown?.personalPoints ?? 0,
          pointsGroup: settled?.pointsBreakdown?.groupPoints ?? 0,
          pointsGroupId: settled?.pointsBreakdown?.groupId ?? null,
          pointsDiscount: settled?.pointsBreakdown?.pointsDiscount ?? 0,
          ...(orderAdjustments.length ? {
            adjustments: {
              create: orderAdjustments.map((adjustment) => ({
                type: adjustment.type,
                label: adjustment.label,
                amount: adjustment.amount,
                reason: adjustment.reason ?? null,
              })),
            },
          } : {}),
          orderItems: {
            create: toOrderItemCreates(orderItems.map((item, index) => ({ ...item, ...identities[index] })))
              .map((item, index) => ({ ...item, inventoryExempt: identities[index].inventoryExempt })),
          },
          statusHistory: {
            create: {
              toStatus: orderStatus,
              actorId: session.user.id as string,
              actorEmail: user.email,
              reason: 'inquiry_items_confirmed',
            },
          },
          events: {
            create: [
              {
                type: 'order_created',
                actorId: session.user.id as string,
                actorEmail: user.email,
                message: creditReviewRequired
                  ? '客户确认报价商品并生成超授信待审订单'
                  : '客户确认报价商品并生成订单',
                metadata: JSON.stringify({
                  ...pointsAudit,
                  creditReviewRequired,
                  items: accepted.map((item) => ({
                    quoteItemId: item.quoteItemId,
                    quotedQuantity: item.quotedQuantity,
                    orderedQuantity: item.quantity,
                    quantity: item.quantity,
                  })),
                }),
              },
              ...(creditReviewRequired && creditEval.applicable && creditReviewSummary ? [{
                type: 'credit_review_required',
                actorId: session.user.id as string,
                actorEmail: user.email,
                message: `订单金额 ¥${orderTotal.toLocaleString()} 超出当前可用授信 ¥${creditReviewSummary.availableAmount.toLocaleString()}（缺口 ¥${creditReviewSummary.shortfall.toLocaleString()}），等待人工授信审核与接单。`,
                metadata: JSON.stringify({
                  paymentMethod: orderPaymentMethod,
                  ...creditReviewSummary,
                  accountStatus: creditEval.summary.status,
                }),
              }] : []),
            ],
          },
        }, ...(dualPreview ? {
          include: {
            orderItems: { orderBy: { position: 'asc' }, select: { id: true, position: true } },
          },
        } : {}) });
        await reserveOrderInventory(tx, created.id, session.user.id as string, '询价转订单预占库存', { catalogLinesOnly: true });
        if (txDualPreview && pointsUserId) {
          const lineIdToOrderItemId = new Map(
            (created as typeof created & { orderItems: Array<{ id: string; position: number }> }).orderItems.map(
              (oi) => [`L${oi.position}`, oi.id],
            ),
          );
          const committed = await commitOrderDualWalletAllocation(tx, {
            orderId: created.id,
            userId: pointsUserId,
            groupId: txDualPreview.groupId,
            allocation: txDualPreview.allocation,
            lineIdToOrderItemId,
          });
          if (!committed.ok) throw new Error(`POINTS_APPLY:${committed.error}`);
        } else if (settled?.pointsBreakdown) {
          const applied = await applyOrderPointsDeduction(tx, created.id);
          if (!applied.ok) throw new Error(`POINTS_APPLY:${applied.error}`);
        }
        await tx.quoteConfirmation.create({
          data: {
            quoteId: quote.id,
            userId: session.user.id as string,
            email: user.email,
            action: allOrdered ? 'accept' : 'partial_accept',
            details: JSON.stringify({
              orderId,
              items: accepted.map((item) => ({
                quoteItemId: item.quoteItemId,
                quotedQuantity: item.quotedQuantity,
                orderedQuantity: item.quantity,
                quantity: item.quantity,
              })),
            }),
            ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip'),
            userAgent: req.headers.get('user-agent'),
          },
        });
        if (allOrdered) {
          await tx.quote.update({ where: { id: quote.id }, data: { status: 'accepted', acceptedAt: new Date() } });
          await tx.inquiry.update({ where: { id }, data: { status: 'closed' } });
        }
        return { orderId, allOrdered, creditReviewRequired, creditReviewSummary };
      });

      try {
        await prisma.notification.create({
          data: {
            email: 'admin',
            role: 'admin',
            type: creditReviewRequired ? 'order_credit_review_required' : 'order_created',
            title: creditReviewRequired ? '超授信待审订单' : '新询价订单',
            content: creditReviewRequired && creditReviewSummary
              ? `订单 ${orderId}（¥${orderTotal.toLocaleString()}）超出当前可用授信 ¥${creditReviewSummary.availableAmount.toLocaleString()}，需人工核对授信后再确认接单。`
              : `询价订单 ${orderId} 已提交，金额 ¥${orderTotal.toLocaleString()}，等待人工确认接单。`,
            linkUrl: '/admin/orders',
            metadata: JSON.stringify({ orderId, inquiryId: id, creditReviewRequired }),
          },
        });
      } catch (notifyErr) {
        console.error('[confirm-items notification error]', notifyErr);
      }

      if (!isAdmin && invoiceCheck.invoiceTitle && invoiceCheck.invoiceTaxId && pointsUserId) {
        await saveUserInvoiceProfileIfPresent(prisma, {
          userId: pointsUserId,
          invoiceTitle: invoiceCheck.invoiceTitle,
          invoiceTaxId: invoiceCheck.invoiceTaxId,
        });
      }

      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: { orderItems: { orderBy: { position: 'asc' } } },
      });
      return NextResponse.json({
        order: order ? { ...order, items: order.orderItems.map(orderItemView), orderItems: undefined } : null,
        orderId,
        allOrdered,
        creditReviewRequired,
        creditReview: creditReviewSummary,
        ...(dualPreview ? { dualWallet: toCustomerSafeDualWalletSummary(dualPreview.allocation) } : {}),
      });
    } catch (e) {
      const discountError = discountPricingFailure(e);
      if (discountError) return NextResponse.json({ error: discountError, code: 'QUOTE_VERSION_CONFLICT' }, { status: 409 });
      if (e instanceof AmbiguousCheckoutCustomerError) return e.response();
      if (e instanceof DeactivatedCustomerError) return e.response();
      if (e instanceof CustomerUnavailableProductError) {
        return NextResponse.json(
          {
            error: e.isHazardous ? e.customerMessage : `${e.customerMessage}，无法确认报价。`,
            catalogNumber: e.catalogNumber,
            ...(e.isHazardous ? { code: 'HAZARDOUS_PRODUCT_UNAVAILABLE' } : {}),
          },
          { status: 400 },
        );
      }
      if (isVariantStockInsufficientError(e)) {
        return NextResponse.json({ error: VARIANT_STOCK_INSUFFICIENT_MESSAGE, code: VARIANT_STOCK_INSUFFICIENT }, { status: 400 });
      }
      if (e instanceof Error && e.message.startsWith('POINTS_')) {
        const message = e.message.replace(/^POINTS_(PRECHECK|APPLY):/, '');
        return NextResponse.json({ error: message }, { status: 400 });
      }
      if (e instanceof Error && ['INSUFFICIENT_STOCK', 'INSUFFICIENT_AVAILABLE_INVENTORY'].includes(e.message)) {
        return NextResponse.json({ error: '库存不足', code: 'INSUFFICIENT_STOCK' }, { status: 409 });
      }
      if (e instanceof Error && (e as { code?: string }).code === 'KYC_REQUIRED') {
        const kycErr = e as Error & { kycStatus?: string; kycExpired?: boolean; thresholdYuan?: number };
        return NextResponse.json({
          error: kycErr.message,
          code: 'KYC_REQUIRED',
          kycStatus: kycErr.kycStatus ?? 'none',
          kycExpired: Boolean(kycErr.kycExpired),
          thresholdYuan: kycErr.thresholdYuan ?? 1000,
        }, { status: 403 });
      }
      if (e instanceof Error && e.message === 'CREDIT_ACCOUNT_SUSPENDED') {
        return NextResponse.json({
          error: '您的授信账户当前已暂停或处于逾期限制状态，暂不能使用账期方式提交订单。可改选支付宝先付，或联系客服处理。',
          code: 'CREDIT_ACCOUNT_SUSPENDED',
        }, { status: 403 });
      }
      if (e instanceof Error && e.message === 'CREDIT_LIMIT_EXCEEDED') {
        return NextResponse.json({ error: '当前可用授信额度不足，请刷新或联系客服核对额度。', code: 'CREDIT_LIMIT_EXCEEDED' }, { status: 403 });
      }
      if (e instanceof InquiryAcceptRejected) {
        return NextResponse.json({ error: e.message, code: e.code }, { status: 409 });
      }
      if (e instanceof CommerceAccountBlocked) {
        return NextResponse.json({ error: e.message, code: e.code }, { status: 403 });
      }
      if (e instanceof Error && e.message === 'QUOTE_EXPIRED') {
        await settleExpiredQuotes(prisma, [id]);
        return NextResponse.json({ error: '报价已过期，请刷新后重新确认。', code: 'QUOTE_EXPIRED' }, { status: 400 });
      }
      if (e instanceof Error && e.message === 'QUOTE_CONFLICT') {
        if (scopedAttemptId) {
          const winner = await prisma.order.findUnique({ where: { checkoutAttemptId: scopedAttemptId } });
          if (winner && winner.inquiryId === id && winner.organizationId === inquiry.organizationId && winner.ownerScope === inquiry.ownerScope && winner.checkoutRequestFingerprint === fingerprint) {
            return NextResponse.json({ order: winner, orderId: winner.id, replayed: true });
          }
        }
        return NextResponse.json({ error: '报价或剩余数量已变化，请刷新后重新确认', code: 'QUOTE_VERSION_CONFLICT' }, { status: 409 });
      }
      if (isInquiryLinkedOrderConflict(e)) {
        console.error('[confirm-items POST] order number conflict', e);
        return NextResponse.json({ error: ORDER_NUMBER_BUSY_ERROR }, { status: 503 });
      }
      if (isUniqueConstraintError(e) && scopedAttemptId) {
        const winner = await prisma.order.findUnique({ where: { checkoutAttemptId: scopedAttemptId } });
        if (winner) {
          if (winner.inquiryId !== id || winner.organizationId !== inquiry.organizationId || winner.ownerScope !== inquiry.ownerScope || winner.checkoutRequestFingerprint !== fingerprint) return NextResponse.json({ error: '幂等键已用于其他报价确认', code: 'QUOTE_STALE' }, { status: 409 });
          return NextResponse.json({ order: winner, orderId: winner.id, replayed: true });
        }
      }
      console.error('[confirm-items parse error]', e);
      return NextResponse.json({ error: '订单处理失败，请稍后重试' }, { status: 500 });
    }
  } catch (err) {
    console.error('[confirm-items POST] error:', err);
    return NextResponse.json({ error: '订单处理失败，请稍后重试' }, { status: 500 });
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const activeUser = await requireActiveSession();
  if (activeUser instanceof NextResponse) return activeUser;
  if (activeUser.role === 'admin') {
    const admin = await requireAdmin('orders.read');
    if (admin instanceof NextResponse) return admin;
  }
  const session = { user: activeUser };

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id as string },
      select: { id: true, role: true, email: true, emailVerified: true },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const isAdmin = user.role === 'admin';

    const inquiry = await prisma.inquiry.findUnique({
      where: { id },
      include: { quotes: { orderBy: { version: 'desc' }, take: 1 } },
    });
    if (!inquiry) {
      return NextResponse.json({ error: 'Inquiry not found' }, { status: 404 });
    }
    if (!isAdmin) {
      const allowed = inquiry.ownerScope === 'organization'
        ? Boolean(inquiry.organizationId) && await canAccessOrganizationRecord(user.id, inquiry.organizationId as string)
        : inquiry.userId === user.id || verifiedEmailMatches(user, inquiry.email);
      if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const orders = await prisma.order.findMany({
      where: { inquiryId: id },
      orderBy: { createdAt: 'desc' },
      include: { orderItems: { orderBy: { position: 'asc' } } },
    });

    return NextResponse.json({
      orders: orders.map(({ orderItems, ...order }) => ({
        ...order,
        items: orderItems.map(orderItemView),
      })),
      inquiryStatus: inquiry.status,
      quoteStatus: inquiry.quotes[0]?.status ?? null,
    });
  } catch (err) {
    console.error('[confirm-items GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
