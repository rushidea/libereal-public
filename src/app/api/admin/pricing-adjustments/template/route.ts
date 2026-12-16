import { NextResponse } from 'next/server';
import { pricingRoute } from '@/lib/pricing-adjustment-http';
import { readPricingAdjustmentTemplate } from '@/lib/pricing-adjustment-template';

export async function GET() {
  return pricingRoute(async actor => {
    const file = await readPricingAdjustmentTemplate(actor.canEditCostPrice);
    return new NextResponse(new Uint8Array(file.buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="pricing-adjustment-template.xlsx"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}
