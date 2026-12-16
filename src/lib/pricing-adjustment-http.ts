import { NextResponse } from 'next/server';
import { authorizePricingMutation, PricingMfaRequired, requirePricingAccess, type PricingActor, type PricingAuthorization } from './admin-pricing-step-up';
import { AdjustmentError, type Input } from './pricing-adjustment-contract';

export async function pricingRoute(
  action: (actor: PricingActor) => Promise<unknown>,
  write = false,
) {
  try {
    const actor = await requirePricingAccess(write);
    if (actor instanceof NextResponse) return actor;
    const result = await action(actor);
    if (result instanceof Response) return result;
    return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof PricingMfaRequired) {
      return NextResponse.json({ error: 'Admin MFA required' }, { status: 403 });
    }
    if (error instanceof AdjustmentError) {
      return NextResponse.json({ error: error.message, code: error.code, ...error.details }, { status: error.status });
    }
    console.error('[pricing-adjustments]', error instanceof Error ? error.name : 'unknown error');
    return NextResponse.json({ error: '调价请求处理失败' }, { status: 500 });
  }
}

export async function boundedBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new AdjustmentError('请求内容为空');
  let data = Buffer.alloc(8192);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const next = size + value.byteLength;
      if (next > limit) throw new AdjustmentError('请求内容过大', 413, 'PAYLOAD_TOO_LARGE');
      if (next > data.length) {
        const larger = Buffer.alloc(Math.min(limit, Math.max(data.length * 2, next)));
        data.copy(larger);
        data = larger;
      }
      data.set(value, size);
      size = next;
    }
    return data.subarray(0, size);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function jsonBody(request: Request, limit = 1024 * 1024): Promise<Input> {
  const bytes = await boundedBody(request, limit);
  try {
    const input = JSON.parse(bytes.toString('utf8'));
    if (input && typeof input === 'object' && !Array.isArray(input)) return input;
  } catch { /* Invalid JSON */ }
  throw new AdjustmentError('请求格式无效');
}

export function mutationRoute(
  request: Request, keys: string[],
  mutate: (actor: PricingActor, input: Input, authorization: PricingAuthorization) => Promise<unknown>,
  options?: { allowBatchContinuation: true },
) {
  return pricingRoute(async actor => {
    const body = await jsonBody(request);
    const token = request.headers.get('x-step-up-token') || (typeof body.stepUpToken === 'string' ? body.stepUpToken : '');
    const index = typeof body.chunkIndex === 'string' && /^\d+$/.test(body.chunkIndex)
      ? Number(body.chunkIndex) : body.chunkIndex;
    const continuationId = options?.allowBatchContinuation && body.stepUpToken === undefined && typeof body.batchId === 'string'
      && typeof index === 'number' && Number.isSafeInteger(index) && index > 0 && index <= 1_000_000
      ? body.batchId : undefined;
    const authorization = await authorizePricingMutation(actor, token, continuationId);
    if ('promotion' in body || 'promotionalPrice' in body) throw new AdjustmentError('促销请前往 /admin/promotions');
    const allowed = new Set([...keys, 'stepUpToken', 'reason']);
    if (Object.keys(body).some(key => !allowed.has(key))) throw new AdjustmentError('请先保存修改并重新预览');
    return { result: await mutate(actor, body, authorization) };
  }, true);
}
