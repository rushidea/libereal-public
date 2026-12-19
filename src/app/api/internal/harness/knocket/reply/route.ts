import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { HARNESS_HEADER_TOKEN } from '@/lib/harness-tools/auth';
import { authorizeKnocketHarness } from '@/lib/harness-tools/knocket-harness-route';
import { completeJob, findUnmatchedPhoneCandidates, peekJobMessages } from '@/lib/harness-tools/knocket-relay';
import { boundedText, MonitorFailure, monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const replySchema = z.strictObject({
  jobId: z.uuid(),
  claimToken: z.string().min(1).max(128),
  replyText: z.string(),
  status: z.enum(['answered', 'escalated', 'blocked', 'fallback']),
  category: z.string().max(120).optional(),
});

async function resolvePublicCatalogNumbers(candidates: readonly string[]): Promise<string[]> {
  if (candidates.length === 0) return [];
  try {
    const [products, variants] = await Promise.all([
      prisma.product?.findMany?.({
        where: { catalogNumber: { in: [...candidates] }, isListed: true, deletedAt: null },
        select: { catalogNumber: true },
        take: candidates.length,
      }) ?? [],
      prisma.productVariant?.findMany?.({
        where: { catalogNumber: { in: [...candidates] }, isActive: true, product: { isListed: true, deletedAt: null } },
        select: { catalogNumber: true },
        take: candidates.length,
      }) ?? [],
    ]);
    return [...new Set([
      ...products.map(row => row.catalogNumber).filter((v): v is string => Boolean(v)),
      ...variants.map(row => row.catalogNumber).filter((v): v is string => Boolean(v)),
    ])];
  } catch {
    return [];
  }
}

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
    const jobMessages = peekJobMessages(clientId, region, jobId, claimToken);
    const phoneCandidates = jobMessages ? findUnmatchedPhoneCandidates(payload.replyText, jobMessages) : [];
    const allowedCatalogNumbers = phoneCandidates.length > 0
      ? await resolvePublicCatalogNumbers(phoneCandidates)
      : [];
    const result = completeJob(
      clientId,
      region,
      jobId,
      claimToken,
      payload,
      [req.headers.get(HARNESS_HEADER_TOKEN)?.trim() ?? ''],
      allowedCatalogNumbers,
    );
    if (result.status !== 200) monitorFail(result.status, result.code);

    return NextResponse.json({
      ok: true, jobId, completedAt: result.completedAt, observedAt: result.completedAt,
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
