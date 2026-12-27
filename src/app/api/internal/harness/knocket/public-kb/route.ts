import { type NextRequest, NextResponse } from 'next/server';
import { redactBrainV2 } from '@/lib/harness-tools/brain-v2-redaction';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { knocketPublicKbQuerySchema, queryPublicCustomerKbWithCustom } from '@/lib/harness-tools/knocket-public-kb';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.read');
    const { q, category, limit } = knocketGetParameters(req, ['q', 'category', 'limit']);
    const input = knocketPublicKbQuerySchema.safeParse({
      q, category, limit: limit === undefined ? undefined : /^\d+$/.test(limit) ? Number(limit) : NaN,
    });
    if (!input.success) monitorFail(400, 'invalid_knocket_parameters');

    const result = redactBrainV2(await queryPublicCustomerKbWithCustom(input.data));
    return NextResponse.json({
      ok: true,
      ...(result && typeof result === 'object' && !Array.isArray(result) ? result as Record<string, unknown> : {}),
      observedAt: new Date().toISOString(),
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
