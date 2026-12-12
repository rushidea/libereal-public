import { NextRequest, NextResponse } from 'next/server';
import { foundationEnabled, promotionError, STOREFRONT_PRODUCT_SQL, withPromotionRepository } from '@/lib/promotion-repository';
import { getEphemeralStore } from '@/lib/ephemeral-store';

/** 公开接口只返回活动参数及商品身份，不返回数据库价格或客户资料。 */
export async function POST(req: NextRequest) {
  if (!foundationEnabled()) return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } });
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const requests = await getEphemeralStore().increment(`promotion-bindings:${ip}:${Math.floor(Date.now() / 60000)}`, 60000);
    if (requests > 120) return NextResponse.json({ error: '请求较频繁，请稍后重试' }, { status: 429 });
    let body: unknown;
    try { body = await req.json(); } catch { return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 }); }
    if (!Array.isArray(body) || body.length > 200) return NextResponse.json({ error: '商品列表无效' }, { status: 400 });
    const data = withPromotionRepository((repository, db) => db.transaction(() => {
      const resolved = body.map((raw: unknown, index: number) => {
        if (!raw || typeof raw !== 'object') throw new Error('INVALID_PROMOTION_PRODUCT');
        const item = raw as Record<string, unknown>;
        const productId = typeof item.productId === 'string' ? item.productId : '';
        const catalog = typeof item.catalogNumber === 'string' ? item.catalogNumber : '';
        const brand = typeof item.brand === 'string' ? item.brand : '';
        const variantId = typeof item.variantId === 'string' ? item.variantId : null;
        const unresolved = { id: String(index), productId: '', variantId: null };
        if (variantId) {
          const variant = db.prepare(`SELECT v.id, v.productId, p.catalogNumber FROM ProductVariant v JOIN Product p ON p.id=v.productId
            WHERE v.id=? AND v.isActive=1 AND ${STOREFRONT_PRODUCT_SQL}`).get(variantId) as { id: string; productId: string; catalogNumber: string } | undefined;
          if (!variant) {
            if (!db.prepare('SELECT 1 FROM ProductVariant WHERE id = ?').get(variantId)) throw new Error('INVALID_PROMOTION_VARIANT');
            return unresolved;
          }
          if (productId && productId !== variant.productId && productId !== variant.catalogNumber) throw new Error('INVALID_PROMOTION_VARIANT');
          return { id: String(index), productId: variant.productId, variantId: variant.id };
        }
        const matches = db.prepare(`SELECT p.id FROM Product p WHERE ${STOREFRONT_PRODUCT_SQL}
          AND (p.id = @productId OR (p.catalogNumber = @catalog AND p.brand = @brand
            AND NOT EXISTS (SELECT 1 FROM Product known WHERE known.id = @productId))) LIMIT 2`)
          .all({ productId, catalog: catalog || productId, brand }) as Array<{ id: string }>;
        return matches.length === 1 ? { id: String(index), productId: matches[0].id, variantId: null } : unresolved;
      });
      return { resolved, campaigns: repository.activeForProducts(resolved.map((item) => item.productId).filter(Boolean)) };
    })());
    return NextResponse.json({ enabled: true, ...data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const failure = promotionError(error);
    if (failure.status >= 500) console.error('[promotion bindings]', error);
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
