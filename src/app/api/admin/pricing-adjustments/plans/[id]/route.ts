import { pricingRoute } from '@/lib/pricing-adjustment-http';
import { readPlan } from '@/lib/pricing-adjustment-plans';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return pricingRoute(async actor => ({
    preview: await readPlan(actor, (await context.params).id, Object.fromEntries(new URL(request.url).searchParams)),
  }));
}
