import { NextResponse } from 'next/server';
import { requireAdminPricingMutation } from '@/lib/admin-pricing-step-up';
import { requireAdmin } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { discountPricingFailure } from '@/lib/pricing';
import { isPriceAdjustmentApprovalHash } from '@/lib/pricing-adjustment-approval';
import {
  PriceAdjustmentApprovalChangedError,
  PriceAdjustmentPlanMissingError,
  applyBrandDefaultDiscount,
  parseBrandDefaultDiscountRequest,
} from '@/lib/pricing-adjustment-brand-discount';
import { mutationRoute } from '@/lib/pricing-adjustment-http';
import { applyPriceAdjustment } from '@/lib/pricing-adjustment-batches';

/** Recover a committed result without replaying the mutation or relying on its preview cache. */
export async function GET(request: Request) {
  const admin = await requireAdmin('pricing.write', { skipStepUp: true });
  if (admin instanceof NextResponse) return admin;
  const approvalHash = new URL(request.url).searchParams.get('approvalHash');
  if (!isPriceAdjustmentApprovalHash(approvalHash)) {
    return NextResponse.json({ error: '调价确认标识无效' }, { status: 400 });
  }
  const headers = { 'Cache-Control': 'private, no-store' };
  const task = await prisma.backgroundTask.findUnique({
    where: { dedupeKey: `pricing-apply:${approvalHash}` },
    select: { type: true, status: true, result: true },
  });
  if (!task) return NextResponse.json({ result: null }, { headers });
  let result: Record<string, unknown> | null = null;
  try { result = JSON.parse(task.result || 'null'); } catch { /* An unreadable result is not permission to retry. */ }
  if (
    task.type !== 'pricing.apply'
    || task.status !== 'succeeded'
    || !result
    || result.approvalHash !== approvalHash
    || !Number.isInteger(result.updatedCount)
    || (result.updatedCount as number) < 0
    || !Array.isArray(result.repricedQuotes)
  ) {
    return NextResponse.json({ error: '未能核清原调价结果，请检查执行记录后再操作' }, { status: 409, headers });
  }
  return NextResponse.json({ result: { ...result, updatedCount: 0, recovered: true } }, { headers });
}

export async function POST(request: Request) {
  const rawBody = await request.clone().json().catch(() => null);
  if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) && 'target' in rawBody) {
    const parsed = parseBrandDefaultDiscountRequest(rawBody);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const token = request.headers.get('x-step-up-token') || parsed.value.stepUpToken;
    const admin = await requireAdminPricingMutation(token);
    if (admin instanceof NextResponse) return admin;
    try {
      const result = await applyBrandDefaultDiscount(parsed.value, { id: admin.id, email: admin.email });
      return NextResponse.json({ result });
    } catch (error) {
      const businessError = discountPricingFailure(error);
      if (businessError) return NextResponse.json({ error: businessError }, { status: 409 });
      if (error instanceof PriceAdjustmentPlanMissingError || error instanceof PriceAdjustmentApprovalChangedError) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      console.error('[admin/pricing-adjustments/apply]', error);
      return NextResponse.json({ error: '执行调价失败' }, { status: 500 });
    }
  }

  return mutationRoute(request, [
    'planId', 'batchId', 'chunkIndex', 'chunkSize', 'selectedItemIds', 'excludedItemIds', 'confirmRisks',
  ], applyPriceAdjustment, { allowBatchContinuation: true });
}
