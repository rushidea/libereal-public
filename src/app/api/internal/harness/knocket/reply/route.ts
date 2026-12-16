import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { HARNESS_HEADER_TOKEN } from '@/lib/harness-tools/auth';
import { authorizeKnocketHarness } from '@/lib/harness-tools/knocket-harness-route';
import { completeJob } from '@/lib/harness-tools/knocket-relay';
import { boundedText, MonitorFailure, monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';

export const dynamic = 'force-dynamic';

const replySchema = z.strictObject({
  jobId: z.uuid(),
  claimToken: z.string().min(1).max(128),
  replyText: z.string(),
  status: z.enum(['answered', 'escalated', 'blocked', 'fallback']),
  category: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { clientId, region } = authorizeKnocketHarness(req, 'harness.knocket.reply');
    if (req.nextUrl.search) monitorFail(400, 'invalid_knocket_parameters');
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      monitorFail(415, 'knocket_unsupported_media_type');
    }

    let body: unknown;
    try {
      body = JSON.parse(await boundedText(req, 32_768));
    } catch (error) {
      if (error instanceof MonitorFailure) throw error;
      monitorFail(400, 'invalid_knocket_request');
    }
    const input = replySchema.safeParse(body);
    if (!input.success) monitorFail(400, 'invalid_knocket_request');
    const { jobId, claimToken, ...payload } = input.data;
    const result = completeJob(clientId, region, jobId, claimToken, payload, [req.headers.get(HARNESS_HEADER_TOKEN)?.trim() ?? '']);
    if (result.status !== 200) monitorFail(result.status, result.code);

    return NextResponse.json({
      ok: true, jobId, completedAt: result.completedAt, observedAt: result.completedAt,
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
