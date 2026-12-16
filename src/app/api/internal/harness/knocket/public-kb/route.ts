import { type NextRequest, NextResponse } from 'next/server';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { knocketPublicKbQuerySchema, queryPublicCustomerKb } from '@/lib/harness-tools/knocket-public-kb';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';

export const dynamic = 'force-dynamic';

export function GET(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.read');
    const { q, category, limit } = knocketGetParameters(req, ['q', 'category', 'limit']);
    const input = knocketPublicKbQuerySchema.safeParse({
      q, category, limit: limit === undefined ? undefined : /^\d+$/.test(limit) ? Number(limit) : NaN,
    });
    if (!input.success) monitorFail(400, 'invalid_knocket_parameters');

    return NextResponse.json({
      ok: true, ...queryPublicCustomerKb(input.data), observedAt: new Date().toISOString(),
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
