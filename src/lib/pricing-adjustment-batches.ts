import { createHash } from 'node:crypto';
import type { PricingAdjustmentBatch, Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { writeAuditLog } from './audit';
import { enqueueBackgroundTask } from './background-tasks';
import { invalidateProductFilters } from './product-filter-cache';
import { recordProductPriceChanges } from './product-catalog-records';
import { advanceSearchIndexVersion } from './product-search-index-version';
import { redactProductCostPrice } from './product-cost-price';
import {
  batchAuthKey, batchBinding, PricingMfaRequired, type PricingActor, type PricingAuthorization,
} from './admin-pricing-step-up';
import { getEphemeralStore } from './ephemeral-store';
import { FILE_PRICE_FIELDS, type FilePriceField } from './pricing-adjustment-rules';
import {
  AdjustmentError, costDenied, countWarnings, integer, pagination,
  type Change, type Input, type Prices,
} from './pricing-adjustment-contract';
import { loadActivePromotions, adjustmentWarnings } from './pricing-adjustment-risks';
import { requirePlan } from './pricing-adjustment-plans';
import { findPricingQuoteImpact } from './pricing-adjustment-impact';
import { discountPricingFailure } from './pricing';
import { repriceQuotesAfterCatalogChange } from './quote-catalog-repricing';

type Tx = Prisma.TransactionClient;
type Target = Pick<Change, 'productId' | 'variantId' | 'catalogNumber' | 'changedFields' | 'beforePrices' | 'afterPrices'>;

function reasonOf(raw: unknown) {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > 200) throw new AdjustmentError('请填写操作原因（最多 200 字）');
  return raw.trim();
}

const priceSelect = { price: true, costPrice: true, minimumSalePrice: true, originalPrice: true, catalogNumber: true, spec: true };
const productSelect = { name: true, brand: true, category: true, subcategory: true, pricingMode: true };

async function liveRecord(tx: Tx, target: Target) {
  if (target.variantId) {
    const row = await tx.productVariant.findFirst({
      where: { id: target.variantId, productId: target.productId, product: { deletedAt: null } },
      select: { ...priceSelect, product: { select: productSelect } },
    });
    return row && { ...row, ...row.product };
  }
  return tx.product.findFirst({
    where: { id: target.productId, deletedAt: null }, select: { ...priceSelect, ...productSelect },
  });
}

async function writePrices(tx: Tx, target: Target, live: Prices, snapshot: Prices, actorId: string,
  adjustment: { batchId: string; reason: string }) {
  const patch = Object.fromEntries(target.changedFields.map(field => [field, snapshot[field]]));
  if (target.variantId) {
    await tx.productVariant.update({ where: { id: target.variantId }, data: patch });
  } else {
    await tx.product.update({ where: { id: target.productId }, data: patch });
  }
  const previous = { ...live, promotionalPrice: null };
  await recordProductPriceChanges(tx, target.productId, previous, { ...previous, ...patch }, actorId, target.variantId, adjustment);
}

async function notifySearch() {
  invalidateProductFilters();
  try {
    await enqueueBackgroundTask('search.index_update', { source: 'admin-pricing-adjust' }, {
      priority: -5, dedupeKey: `search-index-update:${Math.floor(Date.now() / 60000)}`,
    });
  } catch {
    console.error('[pricing-adjustment] search index enqueue failed');
  }
}

function selectionOf(input: Input) {
  const include = input.selectedItemIds !== undefined;
  if (include && input.excludedItemIds !== undefined) throw new AdjustmentError('不能同时指定选中和排除项');
  const raw = include ? input.selectedItemIds : input.excludedItemIds;
  if (raw !== undefined && (!Array.isArray(raw) || raw.some(id => typeof id !== 'string' || !id))) {
    throw new AdjustmentError('选择项无效');
  }
  const ids = [...new Set<string>(raw as string[] | undefined)].sort();
  const hash = createHash('sha256').update(JSON.stringify([include, ids])).digest('hex');
  return { include, ids, hash, specified: raw !== undefined };
}

async function beginBatch(tx: Tx, actor: PricingActor, planId: string, input: Input, selection: ReturnType<typeof selectionOf>) {
  const plan = await requirePlan(tx, planId, actor);
  const where = { planId, status: 'changed' };
  // Freeze a single selection for every subsequent chunk. Bound SQLite IN parameters.
  if (!selection.include) await tx.pricingAdjustmentPlanItem.updateMany({ where, data: { selected: true } });
  for (let start = 0; start < selection.ids.length; start += 400) {
    const ids = selection.ids.slice(start, start + 400);
    const result = await tx.pricingAdjustmentPlanItem.updateMany({
      where: { ...where, id: { in: ids } }, data: { selected: selection.include },
    });
    if (result.count !== ids.length) throw new AdjustmentError('选择包含其他预览或不可执行的项目');
  }
  const selected = { planId, selected: true };
  const totalItems = await tx.pricingAdjustmentPlanItem.count({ where: selected });
  if (!totalItems) throw new AdjustmentError('没有可执行的价格变更', 409, 'NO_CHANGES');
  const changesCost = !!await tx.pricingAdjustmentPlanItem.findFirst({ where: { ...selected, changesCost: true }, select: { id: true } });
  if (changesCost && !actor.canEditCostPrice) costDenied();
  if (input.confirmRisks !== true && await tx.pricingAdjustmentPlanItem.findFirst({ where: { ...selected, hasWarnings: true }, select: { id: true } })) {
    throw new AdjustmentError('请确认预览中的调价风险', 409, 'RISK_CONFIRMATION_REQUIRED');
  }
  return tx.pricingAdjustmentBatch.create({
    data: {
      planId, mode: plan.mode, status: 'applying', scopeSummary: plan.scopeJson,
      reason: reasonOf(input.reason ?? JSON.parse(plan.scopeJson).reason),
      chunkSize: integer(input.chunkSize, 100, 1, 400), selectionHash: selection.hash,
      totalItems, changesCost, riskSummary: '{}', createdById: actor.id, createdByEmail: actor.email,
    },
  });
}

async function repriceAffectedQuotes(
  tx: Tx,
  rows: Array<{ productId: string; variantId: string | null; catalogNumber: string; brand: string; changedFields: string }>,
  operationKey: string,
  actor: PricingActor,
) {
  const candidates = rows
    .filter(row => (JSON.parse(row.changedFields) as string[]).some(field => field !== 'costPrice'))
    .map(({ productId, variantId, catalogNumber, brand }) => ({ productId, variantId, catalogNumber, brand }));
  if (!candidates.length) return [];
  try {
    const impact = await findPricingQuoteImpact(candidates, tx);
    if (!impact.quoteIds.length) return [];
    const hash = createHash('sha256').update(operationKey).digest('hex');
    return await repriceQuotesAfterCatalogChange(tx, {
      impact,
      changes: candidates,
      approvalHash: hash,
      operationKey: hash,
      actor: { id: actor.id, email: actor.email },
    });
  } catch (error) {
    const message = discountPricingFailure(error);
    if (message) throw new AdjustmentError(message, 409);
    throw error;
  }
}

function receipt(batch: PricingAdjustmentBatch, updatedCount: number, repricedQuotes: Awaited<ReturnType<typeof repriceAffectedQuotes>> = []) {
  return {
    batchId: batch.id, status: batch.status, updatedCount, appliedItems: batch.appliedItems,
    totalItems: batch.totalItems, riskSummary: JSON.parse(batch.riskSummary),
    nextChunkIndex: batch.status === 'applying' ? batch.appliedItems / batch.chunkSize : null,
    ...(repricedQuotes.length ? { repricedQuotes } : {}),
  };
}

// Only a committed, still-applying batch can use this record. A store outage must
// not turn committed prices into a failed receipt or suppress search updates.
async function syncBatchAuthorization(id: string, binding?: string) {
  const key = batchAuthKey(id);
  try {
    const store = getEphemeralStore();
    if (binding) {
      await store.set(key, binding, 15 * 60 * 1000);
      // Another request may have finished or rolled back during a slow store write.
      const current = await prisma.pricingAdjustmentBatch.findUnique({ where: { id }, select: { status: true } });
      if (current?.status === 'applying') return;
    }
    await store.delete(key);
  } catch {
    console.error('[pricing-adjustment] batch authorization update failed');
  }
}

export async function applyPriceAdjustment(actor: PricingActor, input: Input, authorization: PricingAuthorization) {
  const planId = input.planId;
  if (typeof planId !== 'string' || !planId.trim()) throw new AdjustmentError('请先生成调价预览');
  const selection = selectionOf(input);
  const chunkIndex = integer(input.chunkIndex, 0, 0, 1000000);
  const { result, batch } = await prisma.$transaction(async tx => {
    let batch = await tx.pricingAdjustmentBatch.findUnique({ where: { planId } });
    const continuing = typeof authorization === 'object';
    if (continuing && (!batch || batch.id !== input.batchId || batch.createdById !== actor.id ||
        batch.status !== 'applying' || batchBinding(actor, batch) !== authorization.continuation)) {
      throw new PricingMfaRequired();
    }
    if (batch) {
      if (batch.createdById !== actor.id) throw new AdjustmentError('预览不存在', 404);
      if (batch.changesCost && !actor.canEditCostPrice) costDenied();
      if ((selection.specified && selection.hash !== batch.selectionHash) ||
          (input.chunkSize !== undefined && input.chunkSize !== batch.chunkSize) ||
          (input.reason !== undefined && reasonOf(input.reason) !== batch.reason) ||
          !['applying', 'applied'].includes(batch.status)) {
        if (continuing) throw new PricingMfaRequired();
        throw new AdjustmentError('批次条件或状态已改变', 409);
      }
    } else {
      if (input.batchId !== undefined || chunkIndex !== 0) throw new AdjustmentError('请从第一块开始执行', 409);
      batch = await beginBatch(tx, actor, planId, input, selection);
    }
    if (input.batchId !== undefined && input.batchId !== batch.id) throw new AdjustmentError('批次不匹配', 409);
    const offset = batch.chunkSize * chunkIndex;
    if (offset < batch.appliedItems) return { result: receipt(batch, 0), batch };
    if (offset !== batch.appliedItems || batch.status !== 'applying') throw new AdjustmentError('分块顺序无效', 409);
    if (offset) await requirePlan(tx, planId, actor);
    const items = await tx.pricingAdjustmentPlanItem.findMany({
      where: { planId, selected: true }, orderBy: { rowIndex: 'asc' }, skip: offset, take: batch.chunkSize,
    });
    if (items.length !== Math.min(batch.chunkSize, batch.totalItems - offset)) throw new AdjustmentError('预览数据不完整', 409);
    const changes: Change[] = items.map(item => JSON.parse(item.payloadJson));
    const promotions = await loadActivePromotions(tx);
    for (const change of changes) {
      if (adjustmentWarnings(change, promotions).some(warning => !change.warnings.includes(warning))) {
        throw new AdjustmentError('促销范围已变更，请重新预览', 409, 'STALE_PLAN', { sku: change.catalogNumber });
      }
      const live = await liveRecord(tx, change);
      if (!live || live.catalogNumber !== change.catalogNumber || live.brand !== change.brand ||
          live.spec !== change.spec || live.name !== change.productName || live.pricingMode !== change.pricingMode ||
          live.category !== change.category || live.subcategory !== change.subcategory ||
          FILE_PRICE_FIELDS.some(field => (field !== 'costPrice' || change.changedFields.includes(field)) &&
            live[field] !== change.beforePrices[field])) {
        throw new AdjustmentError('商品或价格已变更，请重新预览', 409, 'STALE_PLAN', { sku: change.catalogNumber });
      }
      await writePrices(tx, change, live, change.afterPrices, actor.id, { batchId: batch.id, reason: batch.reason });
      // An unrelated cost edit must survive a public-price change and its rollback.
      change.beforePrices.costPrice = live.costPrice;
      if (!change.changedFields.includes('costPrice')) change.afterPrices.costPrice = live.costPrice;
    }
    await tx.pricingAdjustmentItem.createMany({
      data: changes.map((change, i) => ({
        batchId: batch.id, rowIndex: items[i].rowIndex, status: 'applied',
        productId: change.productId, variantId: change.variantId, catalogNumber: change.catalogNumber,
        productName: change.productName, spec: change.spec, brand: change.brand,
        manuallyResolved: change.manuallyResolved,
        changedFields: JSON.stringify(change.changedFields), warnings: JSON.stringify(change.warnings),
        beforePrices: JSON.stringify(change.beforePrices), afterPrices: JSON.stringify(change.afterPrices),
      })),
    });
    const appliedItems = offset + items.length;
    const updated = await tx.pricingAdjustmentBatch.update({
      where: { id: batch.id, appliedItems: offset, status: 'applying' },
      data: { appliedItems, status: appliedItems === batch.totalItems ? 'applied' : 'applying',
        riskSummary: JSON.stringify(countWarnings(changes, JSON.parse(batch.riskSummary))) },
    });
    const repricedQuotes = updated.status === 'applied'
      ? await repriceAffectedQuotes(
        tx,
        await tx.pricingAdjustmentItem.findMany({
          where: { batchId: batch.id, status: 'applied' },
          select: { productId: true, variantId: true, catalogNumber: true, brand: true, changedFields: true },
        }),
        `pricing-batch:${batch.id}:${appliedItems}`,
        actor,
      )
      : [];
    await advanceSearchIndexVersion(tx);
    const outReceipt = receipt(updated, items.length, repricedQuotes);
    await writeAuditLog({
      actorId: actor.id, actorEmail: actor.email, action: 'pricing.bulk_adjusted',
      resource: 'pricing', targetType: 'PricingAdjustmentBatch', targetId: batch.id,
      reason: batch.reason, after: { ...outReceipt, chunkIndex, planId },
    }, tx);
    return { result: outReceipt, batch: updated };
  }, { timeout: 60000 });
  // Never extend the 15-minute window on a tokenless continuation.
  if (batch.status === 'applied') await syncBatchAuthorization(batch.id);
  else if (authorization === 'verified') await syncBatchAuthorization(batch.id, batchBinding(actor, batch));
  if (result.updatedCount) await notifySearch();
  return result;
}

export async function rollbackBatch(actor: PricingActor, id: string, input: Input) {
  const reason = reasonOf(input.reason);
  const onDrift = input.onDrift ?? 'reject';
  if (onDrift !== 'reject' && onDrift !== 'skip_drifted') throw new AdjustmentError('无效的价格冲突处理方式');
  const result = await prisma.$transaction(async tx => {
    const batch = await tx.pricingAdjustmentBatch.findUnique({ where: { id } });
    if (!batch) throw new AdjustmentError('批次不存在', 404);
    if (batch.changesCost && !actor.canEditCostPrice) costDenied();
    if (!batch.appliedItems || !['failed', 'applying', 'applied', 'partially_rolled_back'].includes(batch.status)) throw new AdjustmentError('此批次无法再次回滚', 409);
    const drifted: { sku: string; field: FilePriceField; expectedAfter: number | null; currentLive: number | null }[] = [];
    const restoredItems: Array<{ productId: string; variantId: string | null; catalogNumber: string; brand: string; changedFields: string }> = [];
    let updatedCount = 0;
    let cursor = -1;
    while (true) {
      const items = await tx.pricingAdjustmentItem.findMany({
        where: { batchId: id, status: 'applied', rowIndex: { gt: cursor } }, orderBy: { rowIndex: 'asc' }, take: 200,
      });
      if (!items.length) break;
      const restored: string[] = [];
      for (const item of items) {
        cursor = item.rowIndex;
        const target: Target = {
          ...item, changedFields: JSON.parse(item.changedFields),
          beforePrices: JSON.parse(item.beforePrices), afterPrices: JSON.parse(item.afterPrices),
        };
        const live = await liveRecord(tx, target);
        const conflicts = target.changedFields.filter(field => !live || live[field] !== target.afterPrices[field]);
        if (!live || conflicts.length) {
          for (const field of conflicts) drifted.push({
            sku: item.catalogNumber, field, expectedAfter: target.afterPrices[field], currentLive: live?.[field] ?? null,
          });
          continue;
        }
        if (onDrift === 'reject' && drifted.length) continue;
        await writePrices(tx, target, live, target.beforePrices, actor.id, { batchId: id, reason });
        restored.push(item.id);
        restoredItems.push({
          productId: item.productId, variantId: item.variantId, catalogNumber: item.catalogNumber,
          brand: item.brand, changedFields: item.changedFields,
        });
      }
      if (restored.length) {
        await tx.pricingAdjustmentItem.updateMany({ where: { id: { in: restored } },
          data: { status: 'rolled_back', rolledBackAt: new Date(), rolledBackById: actor.id } });
        updatedCount += restored.length;
      }
    }
    // Throwing here aborts every prior write, including price history, in this transaction.
    if (drifted.length && onDrift === 'reject') {
      throw new AdjustmentError('价格已被修改，整批回滚已取消', 409, 'PRICE_DRIFT_DETECTED', { drifted });
    }
    const rolledBackItems = batch.rolledBackItems + updatedCount;
    const status = rolledBackItems === batch.appliedItems ? 'rolled_back' : 'partially_rolled_back';
    await tx.pricingAdjustmentBatch.update({ where: { id }, data: {
      rolledBackItems, status, rolledBackAt: new Date(), rolledBackById: actor.id, rolledBackReason: reason,
    } });
    const repricedQuotes = updatedCount
      ? await repriceAffectedQuotes(tx, restoredItems, `pricing-rollback:${id}:${rolledBackItems}`, actor)
      : [];
    if (updatedCount) await advanceSearchIndexVersion(tx);
    await writeAuditLog({
      actorId: actor.id, actorEmail: actor.email, action: 'pricing.bulk_rolled_back', resource: 'pricing',
      targetType: 'PricingAdjustmentBatch', targetId: id, reason,
      after: { status, onDrift, rolledBackItems, updatedCount, repricedQuotes, skipped: drifted.map(({ sku, field }) => ({ sku, field })) },
    }, tx);
    return { batchId: id, status, rolledBackItems, updatedCount, drifted, ...(repricedQuotes.length ? { repricedQuotes } : {}) };
  }, { timeout: 120000 });
  await syncBatchAuthorization(id);
  if (result.updatedCount) await notifySearch();
  return result;
}

function batchView(batch: PricingAdjustmentBatch, actor: PricingActor) {
  const { changesCost, ...visible } = batch;
  const hideCost = changesCost && !actor.canReadCostPrice;
  return { ...visible, selectionHash: undefined, scopeSummary: hideCost ? {} : JSON.parse(batch.scopeSummary),
    riskSummary: hideCost ? {} : JSON.parse(batch.riskSummary) };
}

export async function listBatches(actor: PricingActor, input: Input) {
  const { page, pageSize, skip, take } = pagination(input);
  const search = String(input.search ?? '').trim();
  const where: Prisma.PricingAdjustmentBatchWhereInput = {
    ...(input.mode ? { mode: String(input.mode) } : {}), ...(input.status ? { status: String(input.status) } : {}),
    ...(search ? { OR: [
      { id: { contains: search } }, { reason: { contains: search } }, { createdByEmail: { contains: search } },
      { items: { some: { OR: [{ brand: { contains: search } }, { catalogNumber: { contains: search } }] } } },
    ] } : {}),
  };
  const [total, batches] = await prisma.$transaction([
    prisma.pricingAdjustmentBatch.count({ where }),
    prisma.pricingAdjustmentBatch.findMany({ where, skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
  ]);
  return { total, page, pageSize, batches: batches.map(batch => batchView(batch, actor)) };
}

export async function batchDetail(actor: PricingActor, id: string, input: Input) {
  const { page, pageSize, skip, take } = pagination(input);
  const batch = await prisma.pricingAdjustmentBatch.findUnique({
    where: { id }, include: { items: { skip, take, orderBy: { rowIndex: 'asc' } } },
  });
  if (!batch) throw new AdjustmentError('批次不存在', 404);
  const { items, ...header } = batch;
  return {
    batch: batchView(header, actor), total: batch.appliedItems, page, pageSize,
    items: items.map(item => {
      const fields: string[] = JSON.parse(item.changedFields);
      const prices = (raw: string) => actor.canReadCostPrice ? JSON.parse(raw) : redactProductCostPrice(JSON.parse(raw));
      return { ...item, changedFields: fields.filter(field => actor.canReadCostPrice || field !== 'costPrice'),
        beforePrices: prices(item.beforePrices), afterPrices: prices(item.afterPrices),
        warnings: !actor.canReadCostPrice && fields.includes('costPrice') ? [] : JSON.parse(item.warnings) };
    }),
  };
}
