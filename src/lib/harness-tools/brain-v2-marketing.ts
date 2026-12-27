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
import {
  brainV2CouponInstanceVersion,
  brainV2CouponVersion,
  brainV2PointsRedemptionVersion,
  brainV2PromotionVersion,
  isHighRiskCoupon,
} from './brain-v2-wave3-helpers';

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
  return prisma.$transaction(async tx => {
    const wechatArticles = await readLedgerWechat(tx);
    const page = ledgerTake(input);
    const nowMs = now.getTime();
    const classifyPromotion = (row: { status: string; startsAt: Date; endsAt: Date }): z.infer<typeof promotionStatus> => {
      if (row.status === 'active') {
        if (row.startsAt.getTime() > nowMs) return 'scheduled';
        if (row.endsAt.getTime() <= nowMs) return 'ended';
        return 'active';
      }
      return promotionStatus.safeParse(row.status).data ?? 'draft';
    };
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
    const [allPromoMeta,
      pendingCouponApprovals, activeCoupons, expiringCoupons7d, coupons, discountTemplateCount, brands,
      batches, gaps, pendingPointsRedemptions, pendingResearchGroups, redemptions, inProgressRedemptions, sales] = await Promise.all([
      tx.promotion.findMany({
        orderBy: [...ledgerRecent],
        select: { id: true, name: true, code: true, status: true, startsAt: true, endsAt: true },
      }),
      tx.coupon.count({ where: { approvalStatus: 'pending' } }),
      tx.coupon.count({ where: validCoupons }),
      tx.couponInstance.count({ where: expiring }),
      tx.coupon.findMany({ ...page, where: input.q ? { name: { contains: input.q } } : {},
        orderBy: [...ledgerRecent], select: {
          id: true, name: true, type: true, threshold: true, discount: true, stackable: true,
          requiresApproval: true, approvalStatus: true, description: true,
          scopeType: true, scopeTargets: true, usedCount: true, maxUses: true, validFrom: true, validUntil: true,
          _count: { select: { instances: true } },
        } }),
      tx.discountTemplate.count(),
      tx.brand.findMany({ where: { isActive: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true } }),
      tx.pricingAdjustmentBatch.findMany({ orderBy: [...ledgerRecent], take: 25,
        select: { id: true, mode: true, status: true, appliedItems: true, rolledBackItems: true, createdAt: true } }),
      catalogGaps(tx, rollingLedgerWindow(now).gte, now),
      tx.pointsRedemption.count({ where: { status: 'pending' } }),
      tx.researchGroup.count({ where: { status: 'pending' } }),
      tx.pointsRedemption.findMany({ where: { status: 'pending' }, orderBy: [...ledgerRecent], take: 25,
        select: {
          id: true, userId: true, productId: true, productName: true, pointsCost: true,
          status: true, pointsReturned: true, trackingNumber: true, adminNote: true, createdAt: true,
          user: { select: { institutionName: true, institution: true } },
        } }),
      tx.pointsRedemption.findMany({ where: { status: { in: ['processing', 'shipped'] } }, orderBy: [...ledgerRecent], take: 25,
        select: {
          id: true, userId: true, productId: true, productName: true, pointsCost: true,
          status: true, pointsReturned: true, trackingNumber: true, adminNote: true, createdAt: true,
          user: { select: { institutionName: true, institution: true } },
        } }),
      marketingSales(tx, now),
    ]);
    let activePromotions = 0;
    let scheduledPromotions = 0;
    let draftPromotions = 0;
    let pausedPromotions = 0;
    let endedPromotions = 0;
    const qLower = input.q.toLowerCase();
    const matchedPromoIds: string[] = [];
    for (const meta of allPromoMeta) {
      const effective = classifyPromotion(meta);
      if (effective === 'active') activePromotions++;
      else if (effective === 'scheduled') scheduledPromotions++;
      else if (effective === 'draft') draftPromotions++;
      else if (effective === 'paused') pausedPromotions++;
      else endedPromotions++;
      if (input.status !== 'all' && effective !== input.status) continue;
      if (qLower && !meta.name.toLowerCase().includes(qLower) && !(meta.code ?? '').toLowerCase().includes(qLower)) continue;
      matchedPromoIds.push(meta.id);
    }
    const pagePromoIds = matchedPromoIds.slice(page.skip, page.skip + page.take);
    const promotionRowsUnsorted = pagePromoIds.length
      ? await tx.promotion.findMany({
          where: { id: { in: pagePromoIds } },
          select: {
            id: true, name: true, code: true, type: true, value: true, status: true,
            startsAt: true, endsAt: true, priority: true, exclusive: true, ruleVersion: true, ruleDefinition: true,
            products: { select: { productId: true, variantId: true, groupKey: true }, orderBy: [{ productId: 'asc' }, { variantId: 'asc' }] },
            _count: { select: { products: true } },
          },
        })
      : [];
    const promoRowById = new Map(promotionRowsUnsorted.map(r => [r.id, r]));
    const promotions = pagePromoIds.flatMap(id => {
      const row = promoRowById.get(id);
      return row ? [row] : [];
    });
    const catalogPromoIds = promotions
      .filter(p => typeof p.ruleDefinition === 'string' && p.ruleDefinition.includes('"catalog"'))
      .map(p => p.id);
    const catalogSelectionRows = catalogPromoIds.length
      ? await tx.promotionCatalogSelection.findMany({
          where: { promotionId: { in: catalogPromoIds } },
          select: { promotionId: true, selectorsJson: true },
        })
      : [];
    const selectionByPromo = new Map(catalogSelectionRows.map(r => [r.promotionId, r.selectorsJson]));
    const couponIds = coupons.map(row => row.id);
    const [expiringGroups, pendingCountGroups] = await Promise.all([
      couponIds.length
        ? tx.couponInstance.groupBy({
            by: ['couponId'], where: { AND: [expiring, { couponId: { in: couponIds } }] }, _count: { _all: true },
          })
        : Promise.resolve([]),
      couponIds.length
        ? tx.couponInstance.groupBy({
            by: ['couponId'], where: { couponId: { in: couponIds }, status: 'pending' }, _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);
    const expiringByCoupon = new Map(expiringGroups.map(row => [row.couponId, row._count._all]));
    const pendingCountByCoupon = new Map(pendingCountGroups.map(row => [row.couponId, row._count._all]));
    const couponsWithPending = couponIds.filter(id => (pendingCountByCoupon.get(id) ?? 0) > 0);
    const pendingInstanceBuckets = await Promise.all(
      couponsWithPending.map(async couponId => {
        const rows = await tx.couponInstance.findMany({
          where: { couponId, status: 'pending' },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: 25,
          select: {
            id: true, couponId: true, code: true, userId: true, status: true, issueApprovalStatus: true, expiresAt: true,
          },
        });
        return [couponId, rows.map(inst => ({
          id: inst.id,
          code: inst.code,
          userId: inst.userId,
          status: inst.status,
          issueApprovalStatus: inst.issueApprovalStatus,
          expiresAt: inst.expiresAt,
          expectedVersion: brainV2CouponInstanceVersion(inst),
        }))] as const;
      }),
    );
    const pendingInstancesByCoupon = new Map(pendingInstanceBuckets);
    const formatRedemption = ({ user, userId, ...row }: (typeof redemptions)[number]) => ({
      ...row,
      institutionName: user.institutionName || user.institution || '',
      expectedVersion: brainV2PointsRedemptionVersion({ ...row, userId }),
    });
    return {
      ...brainV2Privacy('business_sensitive', 'promotion', 'commercial_pricing'),
      summary: { activePromotions, scheduledPromotions, draftPromotions, pausedPromotions, endedPromotions,
        pendingCouponApprovals, activeCoupons, expiringCoupons7d, salesCents30d: sales.salesCents30d,
        promoOrderCount30d: sales.promoOrderCount30d, lowMarginOrderCount30d: sales.lowMarginOrderCount30d,
        pendingPointsRedemptions, pendingResearchGroups },
      promotions: ledgerPage(promotions.map(({ _count, ruleDefinition, status, products, ...row }) => {
        const expectedVersion = brainV2PromotionVersion({
          ...row,
          status,
          ruleDefinition,
          products: products.map(p => ({ productId: p.productId, variantId: p.variantId ?? null, groupKey: p.groupKey })),
          catalogSelections: selectionByPromo.get(row.id) ?? null,
        });
        let parsedDef: Record<string, unknown> | null = null;
        if (ruleDefinition) {
          try {
            const p = JSON.parse(ruleDefinition) as unknown;
            if (p && typeof p === 'object' && !Array.isArray(p)) parsedDef = p as Record<string, unknown>;
          } catch {
            parsedDef = null;
          }
        }
        return {
          ...row,
          rawStatus: status,
          template: safePromotionTemplate(ruleDefinition, row.type),
          ruleDefinition: parsedDef,
          products: products.slice(0, 50).map(p => ({ productId: p.productId, variantId: p.variantId ?? null, groupKey: p.groupKey })),
          productsHasMore: products.length > 50,
          status: status === 'active'
            ? row.startsAt > now ? 'scheduled' : row.endsAt <= now ? 'ended' : 'active'
            : (promotionStatus.safeParse(status).data ?? 'draft'),
          isOpenEnded: isOpenEndedPromotionEnd(row.endsAt),
          skuCount: _count.products,
          expectedVersion,
          availableActions: [
            { action: 'marketing.upsert_promotion_draft', enabled: status !== 'active' && status !== 'ended', expectedVersion },
            { action: 'marketing.set_promotion_status', enabled: status !== 'ended', expectedVersion },
          ],
          ...(sales.byPromotion.get(row.id) ?? { orderCount30d: 0, salesCents30d: 0 }),
        };
      }), input),
      coupons: ledgerPage(coupons.map(({ _count, type, threshold, discount, approvalStatus: approval, stackable, scopeTargets, ...row }) => {
        const expectedVersion = brainV2CouponVersion({
          ...row,
          type,
          threshold,
          discount,
          stackable,
          approvalStatus: approval,
          scopeTargets,
        });
        const pendingInstances = pendingInstancesByCoupon.get(row.id) ?? [];
        const pendingInstanceCount = pendingCountByCoupon.get(row.id) ?? 0;
        const highRisk = isHighRiskCoupon({ type, requiresApproval: row.requiresApproval, threshold, stackable });
        return {
          ...row,
          couponType: couponType.safeParse(type).data ?? (threshold > 0 ? 'threshold' : 'unrestricted'),
          approvalStatus: approvalStatus.safeParse(approval).data ?? 'auto',
          minSpendCents: cents(threshold),
          discountValueCents: cents(discount),
          issuedCount: _count.instances,
          maxUses: row.maxUses || null,
          expiringInstances7d: expiringByCoupon.get(row.id) ?? 0,
          pendingInstances,
          pendingInstanceCount,
          pendingInstancesHasMore: pendingInstanceCount > pendingInstances.length,
          expectedVersion,
          availableActions: [
            {
              action: highRisk ? 'marketing.approve_coupon' : 'marketing.review_standard_coupon',
              enabled: approval === 'pending' || pendingInstanceCount > 0,
              ...(highRisk ? { riskTier: 3 } : {}),
              expectedVersion,
            },
          ],
        };
      }), input),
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
        pendingRedemptions: redemptions.map(formatRedemption),
        inProgressRedemptions: inProgressRedemptions.map(formatRedemption),
        wechatArticles,
      },
    };
  }, { timeout: 15_000 });
}
