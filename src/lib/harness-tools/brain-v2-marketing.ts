import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { parsePromotionDefinition } from '@/data/promotion-foundation';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';
import { prisma } from '@/lib/prisma';
import { isOpenEndedPromotionEnd } from '@/lib/promotion-dates';
import { dayMilliseconds } from './brain-board-contract';
import { cents, jsonField, ledgerPage, ledgerRecent, ledgerSalesWhere, ledgerTake, readLedgerWechat, rollingLedgerWindow } from './brain-v2-ledger-source';
import { brainV2Privacy } from './brain-v2-redaction';
import { brainV2Pagination } from './brain-v2-route';

const promotionStatus = z.enum(['active', 'scheduled', 'draft', 'paused', 'ended']);
const couponType = z.enum(['threshold', 'unrestricted', 'percentage']);
const approvalStatus = z.enum(['pending', 'approved', 'rejected', 'auto']);

function safePromotionTemplate(ruleDefinition: string | null, fallbackType: string): string {
  if (!ruleDefinition) return fallbackType;
  try {
    const parsed = JSON.parse(ruleDefinition) as unknown;
    try {
      return parsePromotionDefinition(parsed).template;
    } catch {
      return parsed && typeof parsed === 'object' && typeof (parsed as { template?: unknown }).template === 'string'
        ? ((parsed as { template: string }).template.trim() || fallbackType)
        : fallbackType;
    }
  } catch {
    return fallbackType;
  }
}
export const brainV2MarketingQuery = z.strictObject({
  ...brainV2Pagination,
  status: z.enum(['all', ...promotionStatus.options]).default('all'),
  q: z.string().trim().max(120).default(''),
});

function promotionFilters(now: Date): Record<z.infer<typeof promotionStatus>, Prisma.PromotionWhereInput> {
  return {
    active: { status: 'active', startsAt: { lte: now }, endsAt: { gt: now } },
    scheduled: { OR: [{ status: 'scheduled' }, { status: 'active', startsAt: { gt: now } }] },
    draft: { status: 'draft' },
    paused: { status: 'paused' },
    ended: { OR: [{ status: 'ended' }, { status: 'active', startsAt: { lte: now }, endsAt: { lte: now } }] },
  };
}

async function catalogGaps(tx: Prisma.TransactionClient, since: Date, now: Date) {
  const brand = jsonField(Prisma.sql`item.metadata`, '$.brand');
  return tx.$queryRaw<Array<{ skuOrQuery: string; brandName: string; inquiryHits: number }>>`
    SELECT MIN(TRIM(item.catalogNumber)) AS skuOrQuery, COALESCE(brand.name, '') AS brandName,
      CAST(COUNT(DISTINCT item.inquiryId) AS REAL) AS inquiryHits
    FROM InquiryItem item JOIN Inquiry inquiry ON inquiry.id = item.inquiryId
    LEFT JOIN Brand brand ON brand.name = ${brand}
    WHERE (CASE WHEN typeof(inquiry.createdAt) IN ('integer','real') THEN inquiry.createdAt
      ELSE unixepoch(inquiry.createdAt) * 1000 END) BETWEEN ${since.getTime()} AND ${now.getTime()}
      AND length(TRIM(item.catalogNumber)) BETWEEN 1 AND 120
      AND NOT EXISTS (SELECT 1 FROM Product product WHERE product.deletedAt IS NULL
        AND (product.id = item.productId OR lower(trim(product.catalogNumber)) = lower(trim(item.catalogNumber))))
      AND NOT EXISTS (SELECT 1 FROM ProductVariant variant JOIN Product product ON product.id = variant.productId
        WHERE product.deletedAt IS NULL
        AND (variant.id = item.productId OR lower(trim(variant.catalogNumber)) = lower(trim(item.catalogNumber))))
    GROUP BY lower(trim(item.catalogNumber)), brand.name
    ORDER BY inquiryHits DESC, skuOrQuery, brandName LIMIT 25
  `;
}

async function marketingSales(tx: Prisma.TransactionClient, now: Date) {
  const minimumBps = getActivePointsTierPolicy().belowMinMarginFallback.maxMarginInclusive * 10_000;
  const orders = await tx.order.findMany({
    where: ledgerSalesWhere(now),
    select: { id: true, total: true, _count: { select: {
      adjustments: { where: { type: { in: ['coupon', 'promotion', 'promotion_bound'] } } },
      orderItems: { where: { realTimeMarginBps: { lte: minimumBps } } },
    } } },
  });
  const appliedSource = jsonField(Prisma.sql`line.pricingSnapshot`, '$.appliedSource');
  const finalPrice = jsonField(Prisma.sql`line.pricingSnapshot`, '$.finalPrice');
  const orderIds = JSON.stringify(orders.map(row => row.id));
  const sources = orders.length ? await tx.$queryRaw<Array<{ orderId: string; promotionId: string }>>`
    SELECT DISTINCT line.orderId, promotion.id AS promotionId
    FROM json_each(${orderIds}) orders
    JOIN OrderItem line ON line.orderId = orders.value
    JOIN Promotion promotion ON ${appliedSource} = 'promotion:' || promotion.id
    WHERE typeof(${finalPrice}) IN ('integer', 'real') AND round(${finalPrice} * 100) = round(line.unitPrice * 100)
  ` : [];
  const promotionsByOrder = Map.groupBy(sources, row => row.orderId);
  const byPromotion = new Map<string, { orderCount30d: number; salesCents30d: number }>();
  let salesCents30d = 0;
  let promoOrderCount30d = 0;
  let lowMarginOrderCount30d = 0;
  for (const order of orders) {
    const total = cents(order.total);
    const sources = promotionsByOrder.get(order.id) ?? [];
    salesCents30d += total;
    if (sources.length || order._count.adjustments) promoOrderCount30d++;
    if (order._count.orderItems) lowMarginOrderCount30d++;
    for (const { promotionId } of sources) {
      const stats = byPromotion.get(promotionId) ?? { orderCount30d: 0, salesCents30d: 0 };
      stats.orderCount30d++;
      stats.salesCents30d += total;
      byPromotion.set(promotionId, stats);
    }
  }
  return { salesCents30d, promoOrderCount30d, lowMarginOrderCount30d, byPromotion };
}

export async function readBrainV2Marketing(input: z.infer<typeof brainV2MarketingQuery>, now = new Date()) {
  const wechatArticles = await readLedgerWechat();
  return prisma.$transaction(async tx => {
    const page = ledgerTake(input);
    const filters = promotionFilters(now);
    const promotionsWhere = input.status === 'all' ? {} : filters[input.status];
    const approved = { approvalStatus: { in: ['auto', 'approved'] } };
    const validCoupons = { ...approved, validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] };
    const soon = new Date(now.getTime() + 7 * dayMilliseconds);
    const expiring: Prisma.CouponInstanceWhereInput = {
      status: 'active', issueApprovalStatus: { in: ['approved', 'auto'] }, coupon: validCoupons,
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        { OR: [{ expiresAt: { lte: soon } }, { coupon: { validUntil: { lte: soon } } }] },
      ],
    };
    const [activePromotions, scheduledPromotions, draftPromotions, pausedPromotions, endedPromotions,
      pendingCouponApprovals, activeCoupons, expiringCoupons7d, promotions, coupons, discountTemplateCount, brands,
      batches, gaps, pendingPointsRedemptions, pendingResearchGroups, redemptions, sales] = await Promise.all([
      tx.promotion.count({ where: filters.active }),
      tx.promotion.count({ where: filters.scheduled }),
      tx.promotion.count({ where: filters.draft }),
      tx.promotion.count({ where: filters.paused }),
      tx.promotion.count({ where: filters.ended }),
      tx.coupon.count({ where: { approvalStatus: 'pending' } }),
      tx.coupon.count({ where: validCoupons }),
      tx.couponInstance.count({ where: expiring }),
      tx.promotion.findMany({ ...page, where: { AND: [promotionsWhere,
        ...(input.q ? [{ OR: [{ name: { contains: input.q } }, { code: { contains: input.q } }] }] : [])] },
        orderBy: [...ledgerRecent], select: { id: true, name: true, code: true, type: true, value: true, status: true,
          startsAt: true, endsAt: true, ruleDefinition: true, _count: { select: { products: true } } } }),
      tx.coupon.findMany({ ...page, where: input.q ? { name: { contains: input.q } } : {},
        orderBy: [...ledgerRecent], select: { id: true, name: true, type: true, threshold: true, discount: true, approvalStatus: true,
          scopeType: true, usedCount: true, maxUses: true, validFrom: true, validUntil: true, _count: { select: { instances: true } } } }),
      tx.discountTemplate.count(),
      tx.brand.findMany({ where: { isActive: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true } }),
      tx.pricingAdjustmentBatch.findMany({ orderBy: [...ledgerRecent], take: 25,
        select: { id: true, mode: true, status: true, appliedItems: true, rolledBackItems: true, createdAt: true } }),
      catalogGaps(tx, rollingLedgerWindow(now).gte, now),
      tx.pointsRedemption.count({ where: { status: 'pending' } }),
      tx.researchGroup.count({ where: { status: 'pending' } }),
      tx.pointsRedemption.findMany({ where: { status: 'pending' }, orderBy: [...ledgerRecent], take: 25,
        select: { id: true, productName: true, pointsCost: true, createdAt: true,
          user: { select: { institutionName: true, institution: true } } } }),
      marketingSales(tx, now),
    ]);
    const expiringByCoupon = new Map((await tx.couponInstance.groupBy({
      by: ['couponId'], where: { AND: [expiring, { couponId: { in: coupons.map(row => row.id) } }] }, _count: { _all: true },
    })).map(row => [row.couponId, row._count._all]));
    return {
      ...brainV2Privacy('business_sensitive', 'promotion', 'commercial_pricing'),
      summary: { activePromotions, scheduledPromotions, draftPromotions, pausedPromotions, endedPromotions,
        pendingCouponApprovals, activeCoupons, expiringCoupons7d, salesCents30d: sales.salesCents30d,
        promoOrderCount30d: sales.promoOrderCount30d, lowMarginOrderCount30d: sales.lowMarginOrderCount30d,
        pendingPointsRedemptions, pendingResearchGroups },
      promotions: ledgerPage(promotions.map(({ _count, ruleDefinition, status, ...row }) => ({
        ...row, template: safePromotionTemplate(ruleDefinition, row.type),
        status: status === 'active'
          ? row.startsAt > now ? 'scheduled' : row.endsAt <= now ? 'ended' : 'active'
          : (promotionStatus.safeParse(status).data ?? 'draft'),
        isOpenEnded: isOpenEndedPromotionEnd(row.endsAt), skuCount: _count.products,
        ...(sales.byPromotion.get(row.id) ?? { orderCount30d: 0, salesCents30d: 0 }),
      })), input),
      coupons: ledgerPage(coupons.map(({ _count, type, threshold, discount, approvalStatus: approval, ...row }) => ({
        ...row,
        couponType: couponType.safeParse(type).data ?? (threshold > 0 ? 'threshold' : 'unrestricted'),
        approvalStatus: approvalStatus.safeParse(approval).data ?? 'auto',
        minSpendCents: cents(threshold), discountValueCents: cents(discount),
        issuedCount: _count.instances, maxUses: row.maxUses || null, expiringInstances7d: expiringByCoupon.get(row.id) ?? 0,
      })), input),
      pricingHealth: {
        discountTemplateCount,
        brandDefaults: brands.map(({ supplierQuoteRequiredAbove, ...row }) => ({
          ...row, supplierQuoteRequiredAboveCents: supplierQuoteRequiredAbove === null ? null : cents(supplierQuoteRequiredAbove),
        })),
        recentBatches: batches.map(({ mode, appliedItems, rolledBackItems, ...row }) => ({
          ...row, title: mode, affectedCount: Math.max(0, appliedItems - rolledBackItems),
        })),
        catalogGaps30d: gaps,
      },
      pointsAndWechat: {
        pendingRedemptions: redemptions.map(({ user, ...row }) => ({ ...row, institutionName: user.institutionName || user.institution || '' })),
        wechatArticles,
      },
    };
  }, { timeout: 15_000 });
}
