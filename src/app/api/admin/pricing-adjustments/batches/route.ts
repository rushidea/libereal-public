import { pricingRoute } from '@/lib/pricing-adjustment-http';
import { listBatches } from '@/lib/pricing-adjustment-batches';

export async function GET(request: Request) {
  return pricingRoute(actor => listBatches(actor, Object.fromEntries(new URL(request.url).searchParams)));
}
