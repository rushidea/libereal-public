import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { brainV2OrganizationVersion, brainV2ResearchGroupVersion, brainV2UserVersion } from './brain-v2-read';
import { brainV2Privacy } from './brain-v2-redaction';
import { brainV2Pagination } from './brain-v2-route';
import {
  jsonField, ledgerPage, ledgerRecent, ledgerTake, ledgerTaskCategory, ledgerTaskStatuses, ledgerTaskTitles,
  orderInstitution, orderInstitutionSelect,
} from './brain-v2-ledger-source';

export const brainV2OperationsQuery = z.strictObject(brainV2Pagination);

const pendingUser = { role: 'customer', approvalStatus: 'pending', registrationStage: 'formal', deactivatedAt: null };
const pendingGroup = { status: 'pending' };
const logisticsException = { isException: true };
const logisticsExceptionLabels = new Map([
  ['DELIVERY_EXCEPTION', '派送异常'],
  ['DELAYED', '运输延误'],
  ['TRANSIT_DELAY', '运输延误'],
  ['DAMAGED', '包裹破损'],
  ['LOST', '包裹疑似遗失'],
  ['RETURNED', '退回异常'],
  ['ADDRESS_EXCEPTION', '收货地址异常'],
  ['TEMP_EXCEPTION', '冷链温控异常'],
  ['COLD_CHAIN_ALERT', '冷链温控异常'],
]);
const openAfterSale = { NOT: { customerState: 'closed', supplierState: { in: ['resolved', 'no_claim'] } } };

async function taskSubjects(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return new Map<string, { orderId: string | null; inquiryId: string | null }>();
  const field = (path: string) => jsonField(Prisma.sql`task.payload`, path);
  const subjectKind = field('$.subjectKind');
  const rows = await tx.$queryRaw<Array<{ id: string; orderId: string | null; inquiryId: string | null }>>`
    SELECT task.id, orders.id AS orderId, inquiries.id AS inquiryId
    FROM BackgroundTask task
    LEFT JOIN "Order" orders ON orders.id = COALESCE(
      ${field('$.orderId')}, ${field('$.scope.orderId')},
      CASE WHEN ${subjectKind} = 'order' OR ${subjectKind} IS NULL THEN ${field('$.subjectId')} END)
    LEFT JOIN Inquiry inquiries ON inquiries.id = COALESCE(
      ${field('$.inquiryId')}, ${field('$.scope.inquiryId')},
      CASE WHEN ${subjectKind} = 'inquiry' OR ${subjectKind} IS NULL THEN ${field('$.subjectId')} END)
    WHERE task.id IN (${Prisma.join(ids)})
  `;
  return new Map(rows.map(row => [row.id, row]));
}

export function readBrainV2Operations(input: z.infer<typeof brainV2OperationsQuery>) {
  const page = ledgerTake(input);
  return prisma.$transaction(async tx => {
    const [counts, tasks, exceptionCount, exceptions, saleCount, sales, userCount, users, groupCount, groups, orgCount, organizations] = await Promise.all([
      tx.backgroundTask.groupBy({ by: ['status'], where: { status: { in: ledgerTaskStatuses } }, _count: { _all: true } }),
      tx.backgroundTask.findMany({ ...page, where: { status: { in: ledgerTaskStatuses } },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], select: { id: true, type: true, status: true, runAt: true, updatedAt: true } }),
      tx.shipmentTracking.count({ where: logisticsException }),
      tx.shipmentTracking.findMany({ ...page, where: logisticsException, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: { id: true, orderId: true, carrierCode: true, waybillNo: true, exceptionReasonCode: true,
          latestAcceptTime: true, order: { select: orderInstitutionSelect } } }),
      tx.afterSaleCase.count({ where: openAfterSale }),
      tx.afterSaleCase.findMany({ ...page, where: openAfterSale, orderBy: [...ledgerRecent],
        select: { id: true, orderId: true, customerState: true, supplierState: true, relatedCents: true, createdAt: true,
          order: { select: orderInstitutionSelect },
          events: { orderBy: [...ledgerRecent], take: 1, select: { createdAt: true } } } }),
      tx.user.count({ where: pendingUser }),
      tx.user.findMany({ ...page, where: pendingUser, orderBy: [...ledgerRecent],
        select: { id: true, role: true, email: true, name: true, phone: true, identity: true,
          institution: true, department: true, institutionType: true, institutionName: true,
          institutionUnit: true, institutionFacility: true, piLab: true, affiliatedLab: true,
          advisorName: true, advisorPhone: true,
          approvalStatus: true, registrationStage: true, isFrozen: true, isBlacklisted: true, deactivatedAt: true,
          tier: true, discountRate: true, brandDiscounts: true, sourceTemplateId: true,
          createdAt: true, updatedAt: true, researchGroupMembership: { select: { group: { select: { name: true } } } } } }),
      tx.researchGroup.count({ where: pendingGroup }),
      tx.researchGroup.findMany({ ...page, where: pendingGroup, orderBy: [...ledgerRecent],
        select: { id: true, name: true, status: true, locked: true, createdAt: true, updatedAt: true,
          _count: { select: { members: true } },
          members: {
            orderBy: [{ role: 'desc' }, { userId: 'asc' }],
            take: 1,
            select: {
              userId: true,
              user: { select: { email: true, name: true, institution: true, institutionName: true } },
            },
          } } }),
      tx.organization.count({ where: { status: { in: ['pending', 'pending_reapproval'] } } }),
      tx.organization.findMany({ ...page, where: { status: { in: ['pending', 'pending_reapproval'] } }, orderBy: [...ledgerRecent],
        select: { id: true, name: true, pendingName: true, status: true, ownerUserId: true, createdAt: true, updatedAt: true,
          owner: { select: { email: true, name: true } } } }),
    ]);
    const subjects = await taskSubjects(tx, tasks.map(task => task.id));
    return {
      ...brainV2Privacy('business_sensitive', 'procurement', 'fulfillment', 'after_sales', 'customer_institution'),
      summary: {
        actionableTasks: counts.filter(row => ['awaiting_human', 'order_ready', 'failed'].includes(row.status))
          .reduce((sum, row) => sum + row._count._all, 0),
        failedTasks: counts.find(row => row.status === 'failed')?._count._all ?? 0,
        logisticsExceptions: exceptionCount, openAfterSales: saleCount, pendingFormalUsers: userCount,
        pendingResearchGroups: groupCount, pendingOrganizations: orgCount,
      },
      tasks: ledgerPage(tasks.map(task => {
        const category = ledgerTaskCategory(task.type);
        const subject = subjects.get(task.id);
        return {
          ...task, category, title: ledgerTaskTitles[category],
          subjectKind: subject?.orderId ? 'order' : subject?.inquiryId ? 'inquiry' : null,
          subjectId: subject?.orderId ?? subject?.inquiryId ?? null,
          errorSummary: task.status === 'failed' ? '后台任务执行失败，请到管理后台查看详情。' : null,
        };
      }), input),
      logisticsExceptions: ledgerPage(exceptions.map(row => ({
        id: row.id, orderId: row.orderId, orderNumber: row.orderId, carrier: row.carrierCode,
        trackingTail: row.waybillNo.slice(-4),
        exceptionText: logisticsExceptionLabels.get(row.exceptionReasonCode?.trim().toUpperCase() ?? '') ?? '物流轨迹异常',
        latestAcceptTime: row.latestAcceptTime, customerInstitution: orderInstitution(row.order),
      })), input),
      afterSales: ledgerPage(sales.map(row => ({
        id: row.id, orderId: row.orderId, orderNumber: row.orderId, customerStatus: row.customerState,
        supplierClaimStatus: row.supplierState, claimAmountCents: Number(row.relatedCents ?? 0),
        customerInstitution: orderInstitution(row.order), updatedAt: row.events[0]?.createdAt ?? row.createdAt,
      })), input),
      pendingUsers: ledgerPage(users.map(row => ({
        id: row.id, name: row.name ?? '', emailDomain: /@([a-z0-9.-]+)$/i.exec(row.email)?.[1].toLowerCase() ?? '',
        institution: row.institutionName || row.institution || '', researchGroupName: row.researchGroupMembership?.group.name ?? null,
        registrationStage: row.registrationStage, createdAt: row.createdAt, expectedVersion: brainV2UserVersion(row),
      })), input),
      pendingGroups: ledgerPage(groups.map(row => ({
        id: row.id,
        name: row.name,
        status: row.status,
        locked: row.locked,
        institution: row.members[0]?.user.institutionName || row.members[0]?.user.institution || '',
        ownerUserId: row.members[0]?.userId ?? null,
        ownerEmailDomain: /@([a-z0-9.-]+)$/i.exec(row.members[0]?.user.email ?? '')?.[1].toLowerCase() ?? null,
        ownerName: row.members[0]?.user.name ?? null,
        memberCount: row._count.members,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        expectedVersion: brainV2ResearchGroupVersion(row),
      })), input),
      pendingOrganizations: ledgerPage(organizations.map(row => ({
        id: row.id,
        name: row.name,
        pendingName: row.pendingName,
        status: row.status,
        ownerUserId: row.ownerUserId,
        ownerEmailDomain: /@([a-z0-9.-]+)$/i.exec(row.owner?.email ?? '')?.[1].toLowerCase() ?? null,
        ownerName: row.owner?.name ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        expectedVersion: brainV2OrganizationVersion(row),
      })), input),
    };
  }, { timeout: 15_000 });
}
