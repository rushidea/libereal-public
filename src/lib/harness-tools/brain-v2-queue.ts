import type { z } from 'zod';
import { openSupplierCases } from '@/lib/after-sale-workspace';
import { financeQueueAttention } from '@/lib/finance-workspace';
import { prisma } from '@/lib/prisma';
import type { MonitorRegion } from './auth';
import { brainEventTypes, readBrainEvents } from './brain-events';
import { brainQueueQuery, readBrainQueue } from './brain-queue';
import { brainId, orderStatus, versioned } from './brain-projection';
import { brainV2Privacy } from './brain-v2-redaction';
import { BrainV2Error } from './brain-v2-route';
import { brainWork } from './brain-work';
import {
  adminPaths,
  BRAIN_V2_STAGE_LABELS,
  V4_PROJECTION_SCHEMA_VERSION,
  v4EventsQuerySchema,
  v4QueueQuerySchema,
  yuanToCents,
} from './brain-v2-v4-contract';
import { HarnessServiceError } from './inquiry-tools-service';

function mapServiceError(error: unknown): never {
  if (error instanceof BrainV2Error) throw error;
  if (error instanceof HarnessServiceError) {
    throw new BrainV2Error(error.status, error.code);
  }
  throw error;
}

export async function readBrainV2Queue(
  input: z.infer<typeof v4QueueQuerySchema>,
  region: MonitorRegion,
  now = new Date(),
) {
  const search = new URLSearchParams();
  search.set('kind', input.kind);
  if (input.stage) search.set('stage', input.stage);
  search.set('limit', String(input.limit));
  if (input.cursor) search.set('cursor', input.cursor);

  let queue: Awaited<ReturnType<typeof readBrainQueue>>;
  try {
    const queueQuery = brainQueueQuery(search, region);
    queue = await readBrainQueue(queueQuery, now);
  } catch (error) {
    mapServiceError(error);
  }

  const orderIds = queue.orders.map(o => o.orderId);
  const inquiryIds = queue.inquiries.map(i => i.inquiryId);
  const shouldLoadSettled = input.includeSettled === '1'
    && input.kind !== 'inquiry'
    && (!input.stage || input.stage === 'completed')
    && !input.cursor;

  const { orderMetaRows, inquiryMetaRows, settledRaw } = await prisma.$transaction(async tx => {
    const [oMeta, iMeta] = await Promise.all([
      orderIds.length
        ? tx.order.findMany({
            where: { id: { in: orderIds } },
            select: {
              id: true,
              total: true,
              archivedAt: true,
              addressSnapshot: { select: { name: true, institution: true } },
              customer: { select: { name: true, institution: true, institutionName: true } },
              organization: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      inquiryIds.length
        ? tx.inquiry.findMany({
            where: { id: { in: inquiryIds } },
            select: {
              id: true,
              name: true,
              institution: true,
              archivedAt: true,
              user: { select: { name: true, institution: true, institutionName: true } },
              organization: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    if (!shouldLoadSettled) {
      return { orderMetaRows: oMeta, inquiryMetaRows: iMeta, settledRaw: [] };
    }

    // Bounded batch scan so open-finance or open-supplier-case orders never starve settledOrders.
    const work = brainWork(now);
    const targetLimit = input.limit;
    const batchSize = Math.min(100, Math.max(targetLimit * 2, 50));
    const maxBatches = 5;
    type SettledCandidateRow = {
      id: string;
      status: string;
      inquiryId: string | null;
      total: number;
      updatedAt: Date;
      archivedAt: Date | null;
      addressSnapshot: { name: string | null; institution: string | null } | null;
      customer: { name: string | null; institution: string | null; institutionName: string | null } | null;
      organization: { name: string } | null;
      _count: { purchaseOrders: number; fulfillmentParcels: number; invoicePlans: number; afterSaleCases: number };
    };
    const collected: SettledCandidateRow[] = [];
    let cursorUpdatedAt: Date | null = null;
    let cursorId: string | null = null;

    for (let batch = 0; batch < maxBatches && collected.length < targetLimit; batch += 1) {
      const candidates: SettledCandidateRow[] = await tx.order.findMany({
        where: {
          AND: [
            {
              OR: [
                { archivedAt: { not: null } },
                {
                  status: { in: ['completed', 'closed', 'cancelled'] },
                  NOT: work.activeOrder,
                },
              ],
            },
            ...(orderIds.length ? [{ id: { notIn: orderIds } }] : []),
            ...(cursorUpdatedAt && cursorId
              ? [{
                  OR: [
                    { updatedAt: { lt: cursorUpdatedAt } },
                    { updatedAt: cursorUpdatedAt, id: { lt: cursorId } },
                  ],
                }]
              : []),
          ],
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: batchSize,
        select: {
          id: true,
          status: true,
          inquiryId: true,
          total: true,
          updatedAt: true,
          archivedAt: true,
          addressSnapshot: { select: { name: true, institution: true } },
          customer: { select: { name: true, institution: true, institutionName: true } },
          organization: { select: { name: true } },
          _count: {
            select: {
              purchaseOrders: true,
              fulfillmentParcels: true,
              invoicePlans: true,
              afterSaleCases: true,
            },
          },
        },
      });
      if (!candidates.length) break;
      const last = candidates[candidates.length - 1]!;
      cursorUpdatedAt = last.updatedAt;
      cursorId = last.id;

      const unarchivedIds = candidates.filter(c => !c.archivedAt).map(c => c.id);
      const [attention, supplierCases] = unarchivedIds.length
        ? await Promise.all([
            financeQueueAttention(tx, now, unarchivedIds),
            openSupplierCases(tx, unarchivedIds, work.stale),
          ])
        : [new Map(), new Map()];

      for (const candidate of candidates) {
        if (candidate.archivedAt || (!attention.has(candidate.id) && !supplierCases.has(candidate.id))) {
          collected.push(candidate);
          if (collected.length >= targetLimit) break;
        }
      }
      if (candidates.length < batchSize) break;
    }

    return { orderMetaRows: oMeta, inquiryMetaRows: iMeta, settledRaw: collected };
  }, { timeout: 15_000 });

  const orderMetaById = new Map(orderMetaRows.map(row => [row.id, row]));
  const inquiryMetaById = new Map(inquiryMetaRows.map(row => [row.id, row]));

  const orders = queue.orders.map(row => {
    const meta = orderMetaById.get(row.orderId);
    const archived = Boolean(meta?.archivedAt);
    const hasOpenWork = !archived && (
      row.stageSummary.order.pending
      || row.stageSummary.purchase.pending
      || row.stageSummary.fulfillment.pending
      || row.stageSummary.finance.pending
      || row.stageSummary.afterSale.pending
      || row.currentStage !== 'completed'
    );
    const base = { ...row } as Omit<typeof row, 'objectVersion'> & { objectVersion?: string };
    delete base.objectVersion;
    return versioned({
      ...base,
      totalCents: yuanToCents(meta?.total ?? 0),
      customerName: meta?.customer?.name ?? meta?.addressSnapshot?.name ?? null,
      institution: meta?.organization?.name ?? meta?.customer?.institutionName ?? meta?.customer?.institution ?? meta?.addressSnapshot?.institution ?? null,
      hasOpenWork,
      archived,
      stageLabel: BRAIN_V2_STAGE_LABELS[row.currentStage],
      adminPath: adminPaths.orderDetail(row.orderId),
    });
  });

  const inquiries = queue.inquiries.map(row => {
    const meta = inquiryMetaById.get(row.inquiryId);
    const archived = Boolean(meta?.archivedAt);
    const hasOpenWork = !archived && (row.stage !== 'converted' || row.attentionFlags.includes('customer_feedback'));
    const base = { ...row } as Omit<typeof row, 'objectVersion'> & { objectVersion?: string };
    delete base.objectVersion;
    return versioned({
      ...base,
      customerName: meta?.user?.name ?? meta?.name ?? null,
      institution: meta?.organization?.name ?? meta?.user?.institutionName ?? meta?.user?.institution ?? meta?.institution ?? null,
      hasOpenWork,
      archived,
      stageLabel: BRAIN_V2_STAGE_LABELS[row.stage],
      adminPath: adminPaths.inquiryDetail(row.inquiryId, archived),
    });
  });

  const settledOrders = settledRaw.map(row => {
    const archived = Boolean(row.archivedAt);
    return versioned({
      orderId: brainId(row.id),
      sourceInquiryId: row.inquiryId ? brainId(row.inquiryId) : null,
      status: orderStatus(row.status),
      currentStage: 'completed' as const,
      stageSummary: {
        order: { count: 1, pending: false },
        purchase: { count: row._count.purchaseOrders, pending: false },
        fulfillment: { count: row._count.fulfillmentParcels, pending: false },
        finance: { count: row._count.invoicePlans, pending: false },
        afterSale: { count: row._count.afterSaleCases, pending: false },
      },
      afterSaleCount: row._count.afterSaleCases,
      updatedAt: row.updatedAt.toISOString(),
      attentionFlags: [] as const,
      summary: `已办结/归档 · 采购单 ${row._count.purchaseOrders} 张，包裹 ${row._count.fulfillmentParcels} 个。`,
      totalCents: yuanToCents(row.total),
      customerName: row.customer?.name ?? row.addressSnapshot?.name ?? null,
      institution: row.organization?.name ?? row.customer?.institutionName ?? row.customer?.institution ?? row.addressSnapshot?.institution ?? null,
      hasOpenWork: false,
      archived,
      stageLabel: archived ? '已归档' : BRAIN_V2_STAGE_LABELS.completed,
      adminPath: adminPaths.orderDetail(row.id),
    });
  });

  return {
    ...brainV2Privacy(
      'business_sensitive',
      'customer_contact',
      'customer_institution',
      'procurement',
      'fulfillment',
      'after_sales',
    ),
    projectionVersion: V4_PROJECTION_SCHEMA_VERSION,
    serverTime: now.toISOString(),
    counts: queue.counts,
    inquiries,
    orders,
    settledOrders,
    nextCursor: queue.nextCursor,
  };
}

export async function readBrainV2Events(
  input: z.infer<typeof v4EventsQuerySchema>,
  scope: { clientId: string; region: MonitorRegion },
  now = new Date(),
) {
  const search = new URLSearchParams();
  if (input.cursor) search.set('cursor', input.cursor);
  if (input.since) search.set('since', input.since);
  search.set('limit', String(input.limit));

  let result: Awaited<ReturnType<typeof readBrainEvents>>;
  try {
    result = await readBrainEvents(search, scope);
  } catch (error) {
    mapServiceError(error);
  }

  return {
    ...brainV2Privacy(
      'business_sensitive',
      'procurement',
      'fulfillment',
      'after_sales',
    ),
    projectionVersion: V4_PROJECTION_SCHEMA_VERSION,
    serverTime: now.toISOString(),
    eventTypesCount: Object.keys(brainEventTypes).length,
    events: result.events.map(ev => ({
      ...ev,
      adminPath: ev.subjectKind === 'order'
        ? adminPaths.orderDetail(ev.subjectId)
        : adminPaths.inquiryDetail(ev.subjectId),
    })),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}
