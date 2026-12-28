import { receivableCashAmounts, receivableView } from '@/lib/receivable-balance';
import { assertCustomerNotDeactivated, AmbiguousCheckoutCustomerError, checkoutCustomer, DeactivatedCustomerError } from '@/lib/checkout-account';
import { normalizeEmail } from '@/lib/auth-helpers';
import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { AMBIGUOUS_PRODUCT_CATALOG_NUMBER, CustomerUnavailableProductError, verifyAndPriceItems, type PriceLookupItem } from '@/lib/pricing';
import { assertBrandDiscountPricesCurrent, discountPricingFailure } from '@/lib/pricing';
import { toOrderItemCreates } from '@/lib/commerce-records';
import {
  assertVariantCheckoutStock,
  isVariantStockInsufficientError,
  reserveOrderInventory,
  VARIANT_STOCK_INSUFFICIENT,
  VARIANT_STOCK_INSUFFICIENT_MESSAGE,
} from '@/lib/inventory';
import { authorizeAdminOrderMutation, consumeAdminOrderStepUp, extractStepUpToken } from '@/lib/admin-order-step-up';
import { requireAdmin } from '@/lib/session';
import { writeAuditLog } from '@/lib/audit';
import { adminOrderResolvedLineError, parseAdminOrderCreateCharges } from '@/lib/admin-order-create';
import { reviewCommerceLinesWithCatalog } from '@/lib/commerce-line-catalog';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { summarizeCustomerCredit } from '@/lib/customer-credit';
import { resolveBatchUsersBluePointsCredit } from '@/lib/blue-points-credit';
import type { OrderCreditReviewBadge } from '@/lib/credit-summary';
import { orderAutoCloseAt } from '@/lib/order-auto-close';
import { computeStagnationCategory } from '@/lib/sf-express/status-dictionary';
import type { SfDisplayStage } from '@/lib/sf-express/types';
import { initialOrderStatus } from '@/lib/order-domain';
import { isOrderIdUniqueConflict, ORDER_NUMBER_BUSY_ERROR, withAllocatedOrderNumber } from '@/data/order-number';
import { getAlipayPaymentSummary } from '@/data/alipay-payment';
import { buildDualWalletPreviewLines } from '@/lib/points-dual-wallet-checkout';
import { commitOrderDualWalletAllocation, previewDualWalletCheckout } from '@/lib/points-dual-wallet-service';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';
import type { AdminOrderLogisticsSummary } from '@/components/admin/orders/order-types';
import {
  adminOrderStatusCounts,
  buildAdminActiveOrderCountWhere,
  buildAdminActiveOrderWhere,
  parseAdminOrderListQuery,
  pendingUnpaidAlipayWhere,
} from '@/data/admin-order-list-query';

const orderListSelect = {
  id: true,
  inquiryId: true,
  inquiryOrderSeq: true,
  email: true,
  customerId: true,
  subtotal: true,
  adjustmentTotal: true,
  total: true,
  status: true,
  paymentMethod: true,
  paidAt: true,
  createdAt: true,
  addressSnapshot: { select: { name: true, phone: true, institution: true } },
  paymentAttempts: {
    where: { provider: 'alipay' },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { status: true, outTradeNo: true, tradeNo: true, notifiedAt: true, paidAt: true },
  },
  shipments: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, method: true, status: true, carrier: true, trackingNumber: true, shippedAt: true, deliveredAt: true,
      tracking: {
        select: {
          displayStage: true, isFinalStatus: true, isException: true, syncFailCount: true,
          latestAcceptTime: true, shippedAt: true, createdAt: true,
        },
      },
    },
  },
  fulfillmentParcels: {
    orderBy: { dispatchedAt: 'desc' },
    select: {
      id: true, shipmentId: true, route: true, status: true, carrier: true, trackingNumber: true, dispatchedAt: true,
      tracking: {
        select: {
          displayStage: true, isFinalStatus: true, isException: true, syncFailCount: true,
          latestAcceptTime: true, shippedAt: true, createdAt: true,
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;

type OrderListTrackingRow = {
  displayStage: string;
  isFinalStatus: boolean;
  isException: boolean;
  syncFailCount: number;
  latestAcceptTime: Date | null;
  shippedAt: Date | null;
  createdAt: Date;
} | null;

type OrderListShipmentRow = {
  id: string;
  method: string;
  status: string;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  tracking?: OrderListTrackingRow;
};

type OrderListParcelRow = {
  id: string;
  shipmentId: string | null;
  route: string;
  status: string;
  carrier: string | null;
  trackingNumber: string | null;
  dispatchedAt: Date;
  tracking?: OrderListTrackingRow;
};

function buildOrderLogisticsSummary(
  shipments: readonly OrderListShipmentRow[] | undefined,
  parcels: readonly OrderListParcelRow[] | undefined,
): AdminOrderLogisticsSummary {
  const safeShipments = Array.isArray(shipments) ? shipments : [];
  const safeParcels = Array.isArray(parcels) ? parcels : [];
  const shipmentById = new Map(safeShipments.map((s) => [s.id, s]));
  const linkedShipmentIds = new Set(
    safeParcels.map((p) => p.shipmentId).filter((id): id is string => Boolean(id)),
  );
  const unlinkedShipments = safeShipments.filter((s) => !linkedShipmentIds.has(s.id));
  const topParcel = safeParcels[0] ?? null;
  const topShipment = unlinkedShipments[0] ?? null;
  const topParcelTs = topParcel?.dispatchedAt ? new Date(topParcel.dispatchedAt).getTime() : 0;
  const topShipmentTs = topShipment?.shippedAt ? new Date(topShipment.shippedAt).getTime() : 0;
  const useParcel = Boolean(topParcel) && (!topShipment || topParcelTs >= topShipmentTs);
  const linkedShipment = topParcel?.shipmentId ? shipmentById.get(topParcel.shipmentId) : undefined;
  const topTracking = useParcel
    ? (topParcel?.tracking ?? linkedShipment?.tracking ?? null)
    : (topShipment?.tracking ?? null);

  const now = new Date();
  const hasSfAlert = [...safeShipments, ...safeParcels].some(
    (row) => Boolean(row.tracking && computeStagnationCategory(row.tracking, now) !== null),
  );

  return {
    parcelCount: safeParcels.length + unlinkedShipments.length,
    shipmentCount: safeShipments.length,
    latestCarrier: useParcel
      ? (topParcel?.carrier || linkedShipment?.carrier || null)
      : (topShipment?.carrier || null),
    latestTrackingNumber: useParcel
      ? (topParcel?.trackingNumber || linkedShipment?.trackingNumber || null)
      : (topShipment?.trackingNumber || null),
    latestRoute: useParcel ? (topParcel?.route ?? null) : (topShipment?.method ?? null),
    latestStatus: useParcel ? (topParcel?.status ?? null) : (topShipment?.status ?? null),
    latestTrackingStage: (topTracking?.displayStage as SfDisplayStage | undefined) ?? null,
    hasException: safeParcels.some((p) => p.status === 'exception' || p.status === 'shortfall') || hasSfAlert,
  };
}

const receivableSelect = {
  id: true,
  amount: true,
  status: true,
  dueAt: true,
  paidAt: true,
} satisfies Prisma.AccountReceivableSelect;

type AdminOrderAddressSnapshot = {
  sourceAddressId: string | null;
  name: string;
  phone: string;
  address: string;
  institution: string | null;
};

async function resolveAdminOrderAddress(input: {
  addressId: unknown;
  addressName: unknown;
  addressPhone: unknown;
  addressText: unknown;
  addressInstitution: unknown;
  customerId: string | null;
}): Promise<{ snapshot: AdminOrderAddressSnapshot | null } | { error: string }> {
  const addressId = typeof input.addressId === 'string' ? input.addressId.trim() : '';
  if (addressId) {
    if (!input.customerId) {
      return { error: '未找到该客户，无法保存所选地址' };
    }
    const address = await prisma.address.findUnique({ where: { id: addressId } });
    if (!address) return { error: '所选地址不存在，请重新选择' };
    if (address.userId !== input.customerId) return { error: '所选地址不属于该客户，请重新选择' };
    return {
      snapshot: {
        sourceAddressId: address.id,
        name: address.name,
        phone: address.phone,
        address: address.address,
        institution: address.institution,
      },
    };
  }

  const name = typeof input.addressName === 'string' ? input.addressName : '';
  const phone = typeof input.addressPhone === 'string' ? input.addressPhone : '';
  const text = typeof input.addressText === 'string' ? input.addressText : '';
  if (!name && !phone && !text) return { snapshot: null };
  const institution = typeof input.addressInstitution === 'string' ? input.addressInstitution : null;
  return {
    snapshot: {
      sourceAddressId: null,
      name,
      phone,
      address: text,
      institution,
    },
  };
}

export async function GET(req: NextRequest) {
  const denied = await requireAdmin('orders.read');
  if (denied instanceof NextResponse) return denied;

  try {
    const parsed = parseAdminOrderListQuery(new URL(req.url).searchParams);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { query } = parsed;
    const where = buildAdminActiveOrderWhere(query) as Prisma.OrderWhereInput;
    const countWhere = buildAdminActiveOrderCountWhere(query.receivableOpen) as Prisma.OrderWhereInput;
    const select = query.receivableOpen
      ? { ...orderListSelect, receivable: { select: receivableSelect }, cashPostings: { select: receivableCashAmounts } }
      : orderListSelect;

    const [orders, total, statusGroups, pendingAlipayUnpaid, receivableAggregate] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select,
      }),
      prisma.order.count({ where }),
      prisma.order.groupBy({
        by: ['status'],
        where: countWhere,
        _count: { _all: true },
      }),
      prisma.order.count({
        where: {
          AND: [countWhere, pendingUnpaidAlipayWhere() as Prisma.OrderWhereInput],
        },
      }),
      query.receivableOpen
        ? prisma.$queryRaw<Array<{ count: bigint; cents: bigint }>>`WITH balances AS (
            SELECT ROUND(r.amount * 100) - COALESCE((SELECT SUM(c.releasedCents) FROM CustomerCashPosting c WHERE c.orderId=r.orderId),0) AS recorded,
              ROUND(o.total * 100) AS face, COALESCE((SELECT SUM(c.amountCents) FROM CustomerCashPosting c WHERE c.orderId=r.orderId),0) AS received
            FROM AccountReceivable r JOIN "Order" o ON o.id=r.orderId WHERE r.status IN ('open','overdue') AND o.archivedAt IS NULL
          )
          SELECT COUNT(*) AS count, COALESCE(SUM(MAX(0, CASE WHEN face > 0 THEN MIN(recorded, face - received) ELSE recorded END)),0) AS cents FROM balances`
        : Promise.resolve(null),
    ]);

    const pendingPostDelivery = orders.filter(
      (order) => order.status === 'pending' && isPostDeliveryPaymentMethod(order.paymentMethod),
    );
    const pendingIds = pendingPostDelivery.map((order) => order.id);
    const customerIds = [...new Set(pendingPostDelivery.map((order) => order.customerId).filter((cid): cid is string => Boolean(cid)))];
    const pendingEmails = [...new Set(pendingPostDelivery.map((order) => order.email).filter(Boolean))];
    const now = new Date();
    const [flaggedEvents, creditUsers] = pendingIds.length
      ? await Promise.all([
          prisma.orderEvent.findMany({
            where: { orderId: { in: pendingIds }, type: 'credit_review_required' },
            select: { orderId: true },
          }),
          customerIds.length || pendingEmails.length
            ? prisma.user.findMany({
                where: {
                  OR: [
                    ...(customerIds.length ? [{ id: { in: customerIds } }] : []),
                    ...(pendingEmails.length ? [{ email: { in: pendingEmails } }] : []),
                  ],
                },
                select: { id: true, email: true, tier: true, creditAccount: true },
              })
            : Promise.resolve([]),
        ])
      : [[], []];
    const flaggedOrderIds = new Set(flaggedEvents.map((event) => event.orderId));
    const bluePointsByUserId = await resolveBatchUsersBluePointsCredit(prisma, creditUsers.map((u) => u.id), now);
    const creditUserById = new Map(creditUsers.map((u) => [u.id, u]));
    const creditUserByEmail = new Map(creditUsers.map((u) => [u.email.toLowerCase(), u]));

    const enriched = orders.map((order) => {
      const { paymentAttempts, addressSnapshot, customerId, shipments, fulfillmentParcels, ...rest } = order;
      const raw = 'receivable' in rest ? rest.receivable as Prisma.AccountReceivableGetPayload<{ select: typeof receivableSelect }> | null : null;
      const cashPostings = 'cashPostings' in rest
        ? rest.cashPostings as Prisma.CustomerCashPostingGetPayload<{ select: typeof receivableCashAmounts }>[] : [];
      const receivable = raw ? receivableView(raw, { total: order.total, cashPostings }) : null;
      const summary = { ...rest };
      if ('receivable' in summary) delete summary.receivable;
      if ('cashPostings' in summary) delete summary.cashPostings;
      const logisticsSummary = buildOrderLogisticsSummary(shipments, fulfillmentParcels);

      let creditReview: OrderCreditReviewBadge | null = null;
      if (order.status === 'pending' && isPostDeliveryPaymentMethod(order.paymentMethod)) {
        const creditUser = (customerId ? creditUserById.get(customerId) : undefined)
          ?? creditUserByEmail.get(order.email.toLowerCase());
        const flaggedAtSubmission = flaggedOrderIds.has(order.id);
        if (creditUser) {
          const creditSummary = summarizeCustomerCredit(
            creditUser,
            creditUser.creditAccount,
            now,
            bluePointsByUserId.get(creditUser.id),
          );
          const suspended = !['active', 'credit_limited'].includes(creditSummary.status);
          const projectedUsed = Math.round((creditSummary.usedAmount + order.total + Number.EPSILON) * 100) / 100;
          const exceedsLimit = projectedUsed > creditSummary.effectiveLimit;
          const shortfall = exceedsLimit
            ? Math.round((projectedUsed - creditSummary.effectiveLimit + Number.EPSILON) * 100) / 100
            : 0;
          const needsReview = suspended || exceedsLimit;
          if (needsReview || flaggedAtSubmission) {
            creditReview = {
              needsReview,
              flaggedAtSubmission,
              suspended,
              exceedsLimit,
              shortfall,
              availableAmount: creditSummary.availableAmount,
              effectiveLimit: creditSummary.effectiveLimit,
            };
          }
        }
      }

      return {
        ...summary,
        receivable,
        name: addressSnapshot?.name || order.email.split('@')[0],
        institution: addressSnapshot?.institution || null,
        department: null,
        phone: addressSnapshot?.phone || null,
        payment: getAlipayPaymentSummary(order, paymentAttempts[0]),
        creditReview,
        logisticsSummary,
      };
    });

    return NextResponse.json({
      orders: enriched,
      page: query.page,
      pageSize: query.pageSize,
      total,
      statusCounts: adminOrderStatusCounts(
        statusGroups.map((group) => ({ status: group.status, count: group._count._all })),
        pendingAlipayUnpaid,
      ),
      receivableSummary: receivableAggregate
        ? { count: Number(receivableAggregate[0].count), amount: Number(receivableAggregate[0].cents) / 100 }
        : null,
    });
  } catch (err) {
    console.error('[admin/orders GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** 后台下单，代客下单走同一接口。权限：管理员 orders.write（已配置 MFA 时包含 step-up）。费用和单价须为有限、非负、最多两位小数，数量须为正整数；目录价偏差和超量只在响应的 warnings 里提示，不拦截。不代扣客户积分。规格库存不足返回 400，不新增权限。没有规格的商品保持现有逻辑，这里不额外做商品级库存校验。 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: '请求体格式无效' }, { status: 400 });
  }
  const stepUpToken = extractStepUpToken(body);
  const admin = await authorizeAdminOrderMutation('orders.write', stepUpToken);
  if (admin instanceof NextResponse) return admin;

  try {
    const {
      items,
      paymentMethod,
      addressId,
      addressName,
      addressPhone,
      addressText,
      addressInstitution,
      customerId,
      customerEmail,
      shippingFee,
      platformFee,
      transferFee,
    } = body;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'items must be a non-empty array' }, { status: 400 });
    }
    const normalizedCustomerEmail = typeof customerEmail === 'string' ? normalizeEmail(customerEmail) : '';
    const requestedId = typeof customerId === 'string' ? customerId.trim() : '';
    if ((!normalizedCustomerEmail && !requestedId) || (customerId != null && !requestedId)) {
      return NextResponse.json({ error: '请选择客户' }, { status: 400 });
    }
    const normalizedPaymentMethod = normalizeOrderPaymentMethod(paymentMethod);
    if (!normalizedPaymentMethod) {
      return NextResponse.json({ error: '请选择有效的付款方式' }, { status: 400 });
    }
    const charges = parseAdminOrderCreateCharges({ items, shippingFee, platformFee, transferFee });
    if (!charges.ok) {
      return NextResponse.json({ error: charges.error }, { status: 400 });
    }
    const normalizedItems = (items as Array<Record<string, unknown>>).map((item, index) => {
      const line = charges.lines[index];
      const next: Record<string, unknown> = { ...item, quantity: line.quantity };
      delete next.unitPrice;
      if (line.price === undefined) delete next.price;
      else next.price = line.price;
      return next;
    });

    const customer = await checkoutCustomer(prisma, requestedId || null, normalizedCustomerEmail);
    if (customer?.deactivatedAt) throw new DeactivatedCustomerError();
    if (requestedId && (!customer || (normalizedCustomerEmail && normalizeEmail(customer.email) !== normalizedCustomerEmail))) {
      return NextResponse.json({ error: '客户资料已变更，请重新选择' }, { status: 409 });
    }
    const resolvedAddress = await resolveAdminOrderAddress({
      addressId,
      addressName,
      addressPhone,
      addressText,
      addressInstitution,
      customerId: customer?.id ?? null,
    });
    if ('error' in resolvedAddress) {
      return NextResponse.json({ error: resolvedAddress.error }, { status: 400 });
    }

    // Server-side price verification (P0-1)
    const pricedItems: PriceLookupItem[] = normalizedItems.map((item) => ({
      productId: typeof item.productId === 'string' ? item.productId : null,
      catalogNumber: typeof item.catalogNumber === 'string' ? item.catalogNumber : null,
      brand: typeof item.brand === 'string' ? item.brand : null,
      name: typeof item.name === 'string' ? item.name : '',
      // 未传单价时用 NaN，让计价走目录价；不合法的单价已在前面返回 400。
      price: typeof item.price === 'number' ? item.price : Number.NaN,
      quantity: typeof item.quantity === 'number' ? item.quantity : undefined,
      variantId: typeof item.variantId === 'string' ? item.variantId : null,
      spec: typeof item.spec === 'string' ? item.spec : null,
      unit: typeof item.unit === 'string' ? item.unit : null,
    }));
    const manualAdjustments = Object.fromEntries(pricedItems
      .filter((item) => (item.catalogNumber || item.productId) && Number.isFinite(item.price))
      .map((item) => [item.catalogNumber || item.productId, { type: 'fixed_price' as const, value: item.price, reason: '管理员创建订单时指定价格' }]));
    const { verifiedItems, verifiedSubtotal, mismatchedCount } = await verifyAndPriceItems(pricedItems, {
      customerEmail: customer?.email ?? normalizedCustomerEmail,
      manualAdjustments,
      allowManualAdjustment: true,
      allowHazardousProducts: true,
    });
    if (mismatchedCount > 0) {
      console.warn(`[admin/orders POST] ${mismatchedCount} item(s) missing DB price`);
    }
    for (let index = 0; index < verifiedItems.length; index += 1) {
      const item = verifiedItems[index];
      const resolvedError = adminOrderResolvedLineError(index, item.name, item.unitPrice, item.quantity);
      if (resolvedError) return NextResponse.json({ error: resolvedError }, { status: 400 });
    }
    // 合理性警告只提示：不要求 confirmWarnings，也不因目录价偏差或超量拒绝建单。
    const lineReview = await reviewCommerceLinesWithCatalog(verifiedItems.map((item, index) => ({
      index,
      productId: item.productId,
      variantId: item.variantId,
      name: item.name,
      spec: item.spec,
      catalogNumber: item.catalogNumber,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })));
    const warnings = lineReview.warnings;
    const adjustments = [
      ...(charges.shippingFee ? [{ type: 'shipping', label: '运费', amount: charges.shippingFee, createdBy: admin.id }] : []),
      ...(charges.platformFee ? [{ type: 'platform_fee', label: '平台服务费', amount: charges.platformFee, createdBy: admin.id }] : []),
      ...(charges.transferFee ? [{ type: 'transfer_fee', label: '转账手续费', amount: charges.transferFee, createdBy: admin.id }] : []),
    ];
    const adjustmentTotal = adjustments.reduce((sum, item) => sum + item.amount, 0);
    const total = verifiedSubtotal + adjustmentTotal;

    const verifiedProductIds = [...new Set(
      verifiedItems.map((vi) => vi.productId).filter((id): id is string => Boolean(id)),
    )];
    const catalogBrands = verifiedProductIds.length > 0
      ? new Map(
        (await prisma.product.findMany({
          where: { id: { in: verifiedProductIds } },
          select: { id: true, brand: true },
        })).map((product) => [product.id, product.brand.trim() || null]),
      )
      : new Map<string, string | null>();
    const orderItems = verifiedItems.map((vi, index) => ({
      productId: vi.productId || null,
      name: vi.name,
      brand: (vi.productId ? catalogBrands.get(vi.productId) : null) ?? (pricedItems[index]?.brand?.trim() || null),
      catalogNumber: vi.catalogNumber || null,
      price: vi.unitPrice,
      clientPrice: vi.clientPrice,
      quantity: vi.quantity,
      shippedQty: 0,
      leadTime: vi.leadTime ?? null,
      status: 'pending',
      variantId: vi.variantId ?? null,
      metadata: JSON.stringify({
        variantId: vi.variantId ?? null,
        spec: vi.spec ?? null,
        unit: vi.unit ?? null,
        stockSnapshot: {
          available: vi.available ?? null,
          stockQuantity: vi.stockQuantity ?? null,
          leadTime: vi.leadTime ?? null,
        },
      }),
      pricingSnapshot: vi.pricingSnapshot,
    }));

    const orderStatus = initialOrderStatus(normalizedPaymentMethod);
    const stepUpFailure = await consumeAdminOrderStepUp(admin, stepUpToken);
    if (stepUpFailure) return stepUpFailure;

    const order = await withAllocatedOrderNumber(prisma, async (tx, orderId) => {
      await assertBrandDiscountPricesCurrent(tx, verifiedItems, {
        customerEmail: customer?.email ?? normalizedCustomerEmail, manualAdjustments, allowManualAdjustment: true, allowHazardousProducts: true,
      });
      // Recheck the original lookup after pricing. An email-only match can become ambiguous.
      const current = await assertCustomerNotDeactivated(tx, requestedId || null, normalizedCustomerEmail);
      if (current?.id !== customer?.id || current?.email !== customer?.email) {
        throw new Error('ORDER_CUSTOMER_CHANGED');
      }
      await assertVariantCheckoutStock(tx, orderItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        variantId: item.variantId,
        metadata: item.metadata,
      })));
      const warningMetadata = warnings.map((warning) => ({
        code: warning.code,
        message: warning.message,
        index: warning.index ?? null,
      }));
      const created = await tx.order.create({
        data: {
          id: orderId,
          email: customer?.email ?? normalizedCustomerEmail,
          ...(customer ? { customerId: customer.id } : {}),
          createdByAdminId: admin.id,
          subtotal: verifiedSubtotal,
          adjustmentTotal,
          total,
          status: orderStatus,
          autoCloseAt: orderAutoCloseAt(normalizedPaymentMethod),
          paymentMethod: normalizedPaymentMethod,
          ...(resolvedAddress.snapshot ? {
            addressSnapshot: { create: resolvedAddress.snapshot },
          } : {}),
          ...(adjustments.length ? { adjustments: { create: adjustments } } : {}),
          orderItems: {
            create: toOrderItemCreates(orderItems),
          },
          statusHistory: {
            create: {
              toStatus: orderStatus,
              reason: 'admin_order_created',
              actorId: admin.id,
              actorEmail: admin.email,
            },
          },
          events: {
            create: {
              type: 'order_created',
              message: '管理员创建订单',
              actorId: admin.id,
              actorEmail: admin.email,
              metadata: warningMetadata.length ? JSON.stringify({ warnings: warningMetadata }) : null,
            },
          },
        },
        include: {
          orderItems: {
            orderBy: { position: 'asc' },
            select: { id: true, position: true, productId: true, unitPrice: true, quantity: true, metadata: true },
          },
        },
      });
      if (customer?.id) {
        const dualLines = buildDualWalletPreviewLines({
          items: created.orderItems.map((item) => {
            let variantId: string | null = null;
            if (item.metadata) {
              try {
                const parsed = JSON.parse(item.metadata) as { variantId?: unknown };
                if (typeof parsed.variantId === 'string' && parsed.variantId) variantId = parsed.variantId;
              } catch { /* ignore malformed metadata */ }
            }
            return {
              productId: item.productId,
              variantId,
              quantity: item.quantity,
              lineTotal: item.unitPrice * item.quantity,
            };
          }),
          inquiryQuoteConfirmed: true,
        });
        const dualPreview = await previewDualWalletCheckout(tx, {
          userId: customer.id,
          policy: getActivePointsTierPolicy(),
          lines: dualLines,
          requestedRebatePoints: 0,
          requestedCashWalletCents: 0,
          walletSource: 'personal',
          useGroupWallets: false,
        });
        if (dualPreview.ok) {
          const lineIdToOrderItemId = new Map(
            created.orderItems.map((oi) => [`L${oi.position}`, oi.id]),
          );
          await commitOrderDualWalletAllocation(tx, {
            orderId: created.id,
            userId: customer.id,
            groupId: null,
            allocation: dualPreview.allocation,
            lineIdToOrderItemId,
            reason: '管理员创建订单核算返利',
          });
        }
      }
      await writeAuditLog({
        actorId: admin.id,
        actorEmail: admin.email,
        action: 'order.admin_created',
        resource: 'orders',
        targetType: 'Order',
        targetId: created.id,
        after: {
          createdByAdminId: admin.id,
          email: created.email,
          customerId: created.customerId,
          subtotal: created.subtotal,
          adjustmentTotal: created.adjustmentTotal,
          total: created.total,
          paymentMethod: created.paymentMethod,
          shippingFee: charges.shippingFee,
          platformFee: charges.platformFee,
          transferFee: charges.transferFee,
        },
        metadata: warningMetadata.length ? { warnings: warningMetadata } : undefined,
      }, tx);
      await reserveOrderInventory(tx, created.id, admin.id, '后台下单预占库存', { catalogLinesOnly: true });
      return created;
    });

    return NextResponse.json({ order, orderId: order.id, warnings });
  } catch (err) {
    const discountError = discountPricingFailure(err);
    if (discountError) return NextResponse.json({ error: discountError }, { status: 409 });
    if (err instanceof Error && err.message === 'ORDER_CUSTOMER_CHANGED') {
      return NextResponse.json({ error: '客户资料已变更，请重新选择' }, { status: 409 });
    }
    if (err instanceof AmbiguousCheckoutCustomerError) return err.response();
    if (err instanceof DeactivatedCustomerError) return err.response();
    if (err instanceof Error && (err.message === 'INVALID_FALLBACK_PRICE' || err.message === 'INVALID_PRICE_ADJUSTMENT')) {
      return NextResponse.json({ error: '单价必须是有限、非负、最多两位小数的数字' }, { status: 400 });
    }
    if (err instanceof Error && (err.message === 'INVALID_ITEM_QUANTITY' || err.message === 'INVALID_QUANTITY')) {
      return NextResponse.json({ error: '数量必须为正整数' }, { status: 400 });
    }
    if (err instanceof CustomerUnavailableProductError) {
      return NextResponse.json(
        { error: `${err.productName} 已下架，无法创建订单`, catalogNumber: err.catalogNumber },
        { status: 400 },
      );
    }
    if (err instanceof Error && ['INSUFFICIENT_STOCK', 'INSUFFICIENT_AVAILABLE_INVENTORY'].includes(err.message)) {
      return NextResponse.json({ error: '库存不足', code: 'INSUFFICIENT_STOCK' }, { status: 409 });
    }
    if (isVariantStockInsufficientError(err)) {
      return NextResponse.json({ error: VARIANT_STOCK_INSUFFICIENT_MESSAGE, code: VARIANT_STOCK_INSUFFICIENT }, { status: 400 });
    }
    if (err instanceof Error && err.message === AMBIGUOUS_PRODUCT_CATALOG_NUMBER) {
      return NextResponse.json({ error: '部分商品需要确认品牌后再创建订单。' }, { status: 400 });
    }
    if (isOrderIdUniqueConflict(err)) {
      console.error('[admin/orders POST] order number conflict', err);
      return NextResponse.json({ error: ORDER_NUMBER_BUSY_ERROR }, { status: 503 });
    }
    console.error('[admin/orders POST] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
