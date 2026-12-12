import { pricingRoute } from '@/lib/pricing-adjustment-http';
import { batchDetail } from '@/lib/pricing-adjustment-batches';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return pricingRoute(async actor => batchDetail(actor, (await context.params).id, Object.fromEntries(new URL(request.url).searchParams)));
}
