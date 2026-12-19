import { prisma } from './prisma';
import type { PricingActor } from './admin-pricing-step-up';
import { AdjustmentError, integer, type Input } from './pricing-adjustment-contract';
import { expirePlans, planExpiry, previewScope } from './pricing-adjustment-plans';
import { PREVIEW_UPLOAD_CHUNK_SIZE } from './pricing-adjustment-preview-chunks';
import { previewPriceAdjustment } from './pricing-adjustment-service';
import { MAX_PRICE_ADJUSTMENT_CATALOGS, parsePriceAdjustmentRequest, type PriceAdjustmentRequest } from './pricing-adjustment-rules';

// Compatibility for browsers sending slices. No price changes or previews are
// committed until all source rows have been reconciled across chunk boundaries.
export async function ingestPreviewChunk(actor: PricingActor, body: Input, request: PriceAdjustmentRequest) {
  if (request.scope !== 'catalog') throw new AdjustmentError('分块预览只用于导入货号');
  const chunkCount = integer(body.chunkCount, 0, 1, 1000);
  const chunkIndex = integer(body.chunkIndex, -1, 0, chunkCount - 1);
  if (!chunkCount || chunkIndex < 0) throw new AdjustmentError('分块信息不完整');
  const rowCount = Math.max(request.catalogItems?.length ?? 0, request.catalogNumbers?.length ?? 0);
  if (rowCount > PREVIEW_UPLOAD_CHUNK_SIZE) throw new AdjustmentError('每块最多 400 条');
  const rules = previewScope(request);
  const scopeJson = JSON.stringify({ rules, chunkCount });
  const payloadJson = JSON.stringify({ catalogItems: request.catalogItems, catalogNumbers: request.catalogNumbers });
  const result = await prisma.$transaction(async tx => {
    const now = new Date();
    await expirePlans(tx, now);
    const plan = body.batchId === undefined
      ? await tx.pricingAdjustmentPlan.create({ data: {
        mode: 'upload', scopeJson, summaryJson: '{}', totalRows: 0, createdById: actor.id, expiresAt: planExpiry(),
      } })
      : await tx.pricingAdjustmentPlan.findFirst({
        where: { id: String(body.batchId), createdById: actor.id, mode: 'upload', expiresAt: { gt: now } },
      });
    if (!plan) throw new AdjustmentError('预览批次不存在或已过期，请重新生成', 404);
    if (scopeJson !== plan.scopeJson) throw new AdjustmentError('调价条件不一致，请重新生成', 409);
    const planId = plan.id;
    const previous = await tx.pricingAdjustmentPlanItem.findUnique({ where: { planId_rowIndex: { planId, rowIndex: chunkIndex } } });
    if (previous && previous.payloadJson !== payloadJson) throw new AdjustmentError('上传分块内容已改变', 409);
    if (!previous) {
      const totalRows = plan.totalRows + rowCount;
      const bytes = (JSON.parse(plan.summaryJson).bytes ?? 0) + Buffer.byteLength(payloadJson);
      if (totalRows > MAX_PRICE_ADJUSTMENT_CATALOGS || bytes > 32 * 1024 * 1024) throw new AdjustmentError('预览批次过大', 413);
      await tx.pricingAdjustmentPlanItem.create({ data: { planId, rowIndex: chunkIndex, status: 'upload', payloadJson } });
      await tx.pricingAdjustmentPlan.update({ where: { id: planId }, data: { totalRows, summaryJson: JSON.stringify({ bytes }) } });
    }
    const receivedCount = await tx.pricingAdjustmentPlanItem.count({ where: { planId } });
    if (receivedCount !== chunkCount) return { batchId: planId, receivedCount, chunks: null };
    // Claim finalization before releasing the write lock. Concurrent retries
    // cannot assemble another executable plan from these same source rows.
    await tx.pricingAdjustmentPlan.update({ where: { id: planId, mode: 'upload' }, data: { mode: 'finalizing' } });
    const chunks = await tx.pricingAdjustmentPlanItem.findMany({
      where: { planId }, orderBy: { rowIndex: 'asc' }, select: { payloadJson: true },
    });
    return { batchId: planId, receivedCount, chunks };
  });
  const { batchId, receivedCount, chunks } = result;
  const progress = { batchId, chunkIndex, chunkCount, receivedCount, chunkPreview: null };
  if (!chunks) return { ...progress, complete: false, preview: null };
  const data = chunks.map(row => JSON.parse(row.payloadJson) as Pick<PriceAdjustmentRequest, 'catalogItems' | 'catalogNumbers'>);
  const parsed = parsePriceAdjustmentRequest({
    ...rules, catalogItems: data.flatMap(row => row.catalogItems ?? []),
    catalogNumbers: data.flatMap(row => row.catalogNumbers ?? []),
  });
  if (!parsed.ok || 'target' in parsed.value) {
    throw new AdjustmentError(parsed.ok ? '不支持在分块预览中使用品牌默认折扣' : parsed.error);
  }
  const preview = await previewPriceAdjustment(actor, parsed.value);
  await prisma.pricingAdjustmentPlan.deleteMany({ where: { id: batchId, mode: 'finalizing' } });
  return { ...progress, complete: true, preview };
}
