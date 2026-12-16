import { NextResponse } from 'next/server';
import { requireAdminPricingRead } from '@/lib/admin-pricing-step-up';
import { discountPricingFailure } from '@/lib/pricing';
import {
  PriceAdjustmentApprovalChangedError,
  parseBrandDefaultDiscountRequest,
  previewBrandDefaultDiscount,
} from '@/lib/pricing-adjustment-brand-discount';
import { previewRoute } from '@/lib/pricing-adjustment-preview-handler';

export const maxDuration = 300;

export async function POST(request: Request) {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('multipart/form-data')) {
    const rawBody = await request.clone().json().catch(() => null);
    if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) && 'target' in rawBody) {
      const parsed = parseBrandDefaultDiscountRequest(rawBody);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const admin = await requireAdminPricingRead();
      if (admin instanceof NextResponse) return admin;
      try {
        const preview = await previewBrandDefaultDiscount(parsed.value);
        return NextResponse.json({ preview });
      } catch (error) {
        const businessError = discountPricingFailure(error);
        if (businessError) return NextResponse.json({ error: businessError }, { status: 409 });
        if (error instanceof PriceAdjustmentApprovalChangedError) {
          return NextResponse.json({ error: error.message }, { status: 409 });
        }
        if (error instanceof Error && error.message === 'PREVIEW_PLAN_TOO_LARGE') {
          return NextResponse.json({ error: '本次预览范围过大，请拆分表格后再生成预览' }, { status: 409 });
        }
        console.error('[admin/pricing-adjustments/preview]', error);
        return NextResponse.json({ error: '生成调价预览失败' }, { status: 500 });
      }
    }
  }
  return previewRoute(request, false);
}

export async function GET(request: Request) {
  return previewRoute(request, false);
}
