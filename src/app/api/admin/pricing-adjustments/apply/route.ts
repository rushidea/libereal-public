import { mutationRoute } from '@/lib/pricing-adjustment-http';
import { applyPriceAdjustment } from '@/lib/pricing-adjustment-batches';

export async function POST(request: Request) {
  return mutationRoute(request, [
    'planId', 'batchId', 'chunkIndex', 'chunkSize', 'selectedItemIds', 'excludedItemIds', 'confirmRisks',
  ], applyPriceAdjustment, { allowBatchContinuation: true });
}
