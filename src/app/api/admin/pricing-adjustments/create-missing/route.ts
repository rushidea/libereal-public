import { NextResponse } from 'next/server';
import { pricingRoute } from '@/lib/pricing-adjustment-http';

export const POST: (request: Request) => Promise<Response> = async () => {
  return pricingRoute(async () => NextResponse.json({
    code: 'GONE', error: '调价不再新建商品，请导出未匹配货号并前往 /admin/products 导入。',
  }, { status: 410 }));
};
