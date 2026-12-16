import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { claimNextJob } from '@/lib/harness-tools/knocket-relay';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';

export const dynamic = 'force-dynamic';

const pollQuery = z.strictObject({
  waitMs: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(15_000)).default(12_000),
});

export function HEAD() {
  return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET' } });
}

export async function GET(req: NextRequest) {
  try {
    const { clientId, region } = authorizeKnocketHarness(req, 'harness.knocket.poll');
    const input = pollQuery.safeParse(knocketGetParameters(req, ['waitMs']));
    if (!input.success) monitorFail(400, 'invalid_knocket_parameters');

    const job = await claimNextJob(clientId, region, input.data.waitMs, req.signal);
    return NextResponse.json({
      ok: true, job, observedAt: new Date().toISOString(),
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
