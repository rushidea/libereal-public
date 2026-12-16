import type { Prisma } from '@prisma/client';
import { isPostDeliveryPaymentMethod } from '@/data/payment-methods';
import { reserveOrderCredit } from '@/lib/customer-credit';
import { requirePhysicalStatus } from '@/lib/fulfillment-legacy';
import { reserveOrderInventory } from '@/lib/inventory';
import { verifyMerchantOrderAcceptance } from '@/lib/order-approval';
import { assertOrderPricingResolved } from '@/lib/order-catalog-repricing';
import { ORDER_STATUS_LABELS } from '@/lib/order-domain';
import { creditOrderPendingRebatePoints } from '@/lib/points-dual-wallet-service';
import { prepareOrderPurchases } from '@/lib/purchase-orders';

/** Commit the same merchant acceptance from either authorized entry point. */
export async function acceptMerchantOrder(tx: Prisma.TransactionClient, input: {
  orderId: string;
  approvalVersion: unknown;
  actor: { id: string; email: string };
  reason: string | null;
}) {
  const { orderId, approvalVersion, actor, reason } = input;
  await assertOrderPricingResolved(tx, orderId);
  await requirePhysicalStatus(tx, orderId, 'pending', 'confirmed');
  const acceptance = await verifyMerchantOrderAcceptance(tx, orderId, approvalVersion);
  await tx.order.update({
    where: { id: orderId, status: 'pending', archivedAt: null },
    data: {
      status: 'confirmed', autoCloseAt: null,
      statusHistory: {
        create: { fromStatus: 'pending', toStatus: 'confirmed', actorId: actor.id, actorEmail: actor.email,
          reason, metadata: acceptance.metadata },
      },
      events: {
        create: { type: 'status_changed', actorId: actor.id, actorEmail: actor.email, message: 'pending -> confirmed',
          metadata: JSON.stringify({ fromStatus: 'pending', toStatus: 'confirmed', reason }) },
      },
    },
  });
  if (isPostDeliveryPaymentMethod(acceptance.order.paymentMethod)) await reserveOrderCredit(tx, orderId, actor.id);
  await reserveOrderInventory(tx, orderId, actor.id);
  await prepareOrderPurchases(tx, orderId, actor);
  if (acceptance.order.rebatePointsPolicyVersion && acceptance.order.customerId && (acceptance.order.rebatePointsEarned ?? 0) > 0) {
    await creditOrderPendingRebatePoints(tx, { orderId, userId: acceptance.order.customerId });
  }
  await tx.notification.create({
    data: {
      email: acceptance.order.email, role: 'customer', type: 'order_status_changed',
      title: '订单状态更新', content: '订单 ' + orderId + ' 状态已更新为：' + ORDER_STATUS_LABELS.confirmed,
      linkUrl: '/account/orders', metadata: JSON.stringify({ orderId, status: 'confirmed' }),
    },
  });
  return acceptance.order;
}
