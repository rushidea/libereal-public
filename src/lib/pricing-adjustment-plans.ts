import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import type { PricingActor } from './admin-pricing-step-up';
import { redactProductCostPrice } from './product-cost-price';
import { AdjustmentError, costDenied, countWarnings, pagination, type Change, type Input } from './pricing-adjustment-contract';
import { PRICE_ADJUSTMENT_SAMPLE_LIMIT, type CatalogPriceItem, type FilePriceField, type PriceAdjustmentRequest } from './pricing-adjustment-rules';

const labels: Record<FilePriceField, string> = {
  price: '市场价', originalPrice: '目录价', costPrice: '进货价', minimumSalePrice: '最低成交价',
};
export const planExpiry = () => new Date(Date.now() + 3600_000);

// Expiring a half-applied plan must not strand its durable history in
// "applying". Already committed rows remain available for rollback.
export async function expirePlans(tx: Prisma.TransactionClient, now = new Date()) {
  const expired = { expiresAt: { lte: now } };
  const plans = await tx.pricingAdjustmentPlan.findMany({ where: expired, select: { id: true } });
  for (let start = 0; start < plans.length; start += 400) {
    const ids = plans.slice(start, start + 400).map(row => row.id);
    await tx.pricingAdjustmentBatch.updateMany({
      where: { status: 'applying', planId: { in: ids } }, data: { status: 'failed' },
    });
  }
  if (plans.length) await tx.pricingAdjustmentPlan.deleteMany({ where: expired });
}

export async function requirePlan(tx: Prisma.TransactionClient, id: string, actor: PricingActor) {
  const plan = await tx.pricingAdjustmentPlan.findFirst({
    where: { id, createdById: actor.id, mode: { in: ['import', 'rule'] } },
  });
  if (!plan) throw new AdjustmentError('预览不存在，请重新生成', 404, 'PLAN_NOT_FOUND');
  if (plan.expiresAt <= new Date()) throw new AdjustmentError('预览已过期，请重新生成', 409, 'PLAN_EXPIRED');
  return plan;
}

export type OtherRow = {
  status: 'unmatched' | 'review' | 'unchanged' | 'inquiry' | 'missing';
  catalogNumber: string;
  spec?: string;
  brand?: string;
  importedName?: string;
  productName?: string;
  fields?: CatalogPriceItem;
};

export function previewScope(request: PriceAdjustmentRequest) {
  const scope = { ...request };
  delete scope.catalogItems;
  delete scope.catalogNumbers;
  return scope;
}

export async function savePlan(actor: PricingActor, request: PriceAdjustmentRequest,
  changes: Change[], other: OtherRow[], matchedCount: number, metadata: Input, page: Input) {
  const unmatched = other.filter(item => item.status === 'unmatched');
  const reviews = other.filter(item => item.status === 'review');
  const samples = [];
  for (const row of changes) {
    for (const field of row.changedFields) {
      samples.push({
        productId: row.productId, variantId: row.variantId, brand: row.brand,
        catalogNumber: row.catalogNumber, name: row.variantId ? row.productName + ' / ' + row.spec : row.productName,
        currentPrice: row.beforePrices[field], nextPrice: row.afterPrices[field],
        floored: false, fieldLabel: labels[field],
      });
      if (samples.length >= PRICE_ADJUSTMENT_SAMPLE_LIMIT) break;
    }
    if (samples.length >= PRICE_ADJUSTMENT_SAMPLE_LIMIT) break;
  }
  const summary = {
    matchedCount, changeCount: changes.length, changedCount: changes.length, flooredCount: 0,
    skippedInquiryCount: other.filter(item => item.status === 'inquiry').length,
    skippedMissingCount: other.filter(item => item.status === 'missing').length,
    skippedUnchangedCount: other.filter(item => item.status === 'unchanged').length,
    reviewCount: reviews.length, reviewItems: reviews.slice(0, 50).map(({ catalogNumber, spec, importedName, productName }) => ({ catalogNumber, spec, importedName, productName })),
    unmatchedCount: unmatched.length,
    unmatchedCatalogs: unmatched.slice(0, 50).map(item => item.spec ? item.catalogNumber + ' / ' + item.spec : item.catalogNumber),
    riskSummary: countWarnings(changes), samples, ...metadata,
    hasCostPriceChanges: changes.some(change => change.changedFields.includes('costPrice')),
    includesCost: request.priceField === 'costPrice' || request.catalogItems?.some(item => item.costPrice != null),
  };
  const totalRows = changes.length + other.length;
  const plan = await prisma.$transaction(async tx => {
    await expirePlans(tx);
    const plan = await tx.pricingAdjustmentPlan.create({ data: {
      mode: request.mode === 'file' ? 'import' : 'rule', createdById: actor.id, totalRows,
      scopeJson: JSON.stringify({ ...previewScope(request), catalogCount: request.catalogNumbers?.length ?? 0, selectedSheet: metadata.selectedSheet }),
      summaryJson: JSON.stringify(summary), expiresAt: planExpiry(),
    } });
    for (let start = 0; start < totalRows; start += 100) {
      const data = [];
      for (let rowIndex = start; rowIndex < Math.min(start + 100, totalRows); rowIndex++) {
        const change = changes[rowIndex];
        const skipped = other[rowIndex - changes.length];
        data.push({
          planId: plan.id, rowIndex, status: change ? 'changed' : skipped.status,
          hasWarnings: Boolean(change?.warnings.length), changesCost: change?.changedFields.includes('costPrice') ?? false,
          payloadJson: JSON.stringify(change ?? skipped),
        });
      }
      await tx.pricingAdjustmentPlanItem.createMany({ data });
    }
    return plan;
  }, { timeout: 60000 });
  return readPlan(actor, plan.id, page);
}

export async function readPlan(actor: PricingActor, planId: string, input: Input) {
  const plan = await requirePlan(prisma, planId, actor);
  const { includesCost, ...summary } = JSON.parse(plan.summaryJson) as Input;
  if (includesCost && !actor.canReadCostPrice) costDenied();
  const { page, pageSize, skip, take } = pagination(input);
  const filter = input.filter ?? 'all';
  if (!['all', 'unmatched', 'warnings', 'changed', 'review'].includes(String(filter))) throw new AdjustmentError('筛选条件无效');
  const where = { planId, ...(filter === 'warnings' ? { hasWarnings: true } : filter === 'all' ? {} : { status: String(filter) }) };
  const total = filter === 'all' ? plan.totalRows : await prisma.pricingAdjustmentPlanItem.count({ where });
  const rows = await prisma.pricingAdjustmentPlanItem.findMany({ where, orderBy: { rowIndex: 'asc' }, skip, take });
  const items = rows.map(({ id, rowIndex, status, payloadJson }) => {
    const item = JSON.parse(payloadJson);
    if (status === 'changed' && (!actor.canReadCostPrice || !item.changedFields.includes('costPrice'))) {
      item.beforePrices = redactProductCostPrice(item.beforePrices);
      item.afterPrices = redactProductCostPrice(item.afterPrices);
    }
    return { ...item, id, rowIndex, status };
  });
  // A plan can predate the summary flag. Never infer the full plan from one filtered page.
  const hasCostPriceChanges = typeof summary.hasCostPriceChanges === 'boolean'
    ? summary.hasCostPriceChanges
    : !!await prisma.pricingAdjustmentPlanItem.findFirst({
      where: { planId, changesCost: true }, select: { id: true },
    });
  return { ...summary, hasCostPriceChanges, pageHasCostPriceChanges: rows.some(row => row.changesCost),
    planId, mode: plan.mode, expiresAt: plan.expiresAt, page, pageSize, total, totalItems: total, items };
}
