import { jsonBody, pricingRoute } from '@/lib/pricing-adjustment-http';
import { AdjustmentError } from '@/lib/pricing-adjustment-contract';
import { parseCatalogMatchRequest } from '@/lib/pricing-adjustment-rules';
import { matchCatalogItems } from '@/lib/pricing-adjustment-service';

export async function POST(request: Request) {
  return pricingRoute(async () => {
    const parsed = parseCatalogMatchRequest(await jsonBody(request, 5 * 1024 * 1024));
    if (!parsed.ok) throw new AdjustmentError(parsed.error);
    return { matches: await matchCatalogItems(parsed.brand, parsed.items) };
  });
}
