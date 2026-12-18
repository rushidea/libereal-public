import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const conversationsQuerySchema = z.strictObject({
  status: z.enum(['all', 'ai', 'human_requested', 'human_active', 'closed']).default('all'),
  q: z.string().trim().max(80).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100)).default(50),
});

export function HEAD() {
  return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET' } });
}

/** Lists storefront support conversations for Harness operator takeover and analytics. */
export async function GET(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.read');
    const parsed = conversationsQuerySchema.safeParse(knocketGetParameters(req, ['status', 'q', 'limit']));
    if (!parsed.success) monitorFail(400, 'invalid_support_query');
    const { status, q, limit } = parsed.data;

    const search = q?.trim();
    const where = {
      ...(status !== 'all' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { viewingProduct: { contains: search } },
              { visitorName: { contains: search } },
              { visitorEmail: { contains: search } },
              { entryPath: { contains: search } },
              { messages: { some: { content: { contains: search } } } },
            ],
          }
        : {}),
    };

    const [grouped, rows] = await Promise.all([
      prisma.supportConversation.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      prisma.supportConversation.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: limit,
        include: {
          _count: { select: { messages: true } },
          messages: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: {
              senderType: true,
              senderLabel: true,
              content: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    const counts = { total: 0, ai: 0, humanRequested: 0, humanActive: 0, closed: 0 };
    for (const row of grouped) {
      const n = row._count._all;
      counts.total += n;
      if (row.status === 'ai') counts.ai += n;
      else if (row.status === 'human_requested') counts.humanRequested += n;
      else if (row.status === 'human_active') counts.humanActive += n;
      else if (row.status === 'closed') counts.closed += n;
    }

    const conversations = rows.map(row => {
      const latest = row.messages[0] ?? null;
      return {
        id: row.id,
        status: row.status,
        viewingProduct: row.viewingProduct,
        entryPath: row.entryPath,
        visitorName: row.visitorName,
        visitorEmail: row.visitorEmail,
        userId: row.userId,
        feishuChatId: row.feishuChatId,
        feishuRootMessageId: row.feishuRootMessageId,
        feishuThreadId: row.feishuThreadId,
        handoffRequestedAt: row.handoffRequestedAt?.toISOString() ?? null,
        humanJoinedAt: row.humanJoinedAt?.toISOString() ?? null,
        lastVisitorMessageAt: row.lastVisitorMessageAt?.toISOString() ?? null,
        lastReplyAt: row.lastReplyAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        messageCount: row._count.messages,
        lastMessage: latest
          ? {
              senderType: latest.senderType,
              senderLabel: latest.senderLabel,
              content: latest.content,
              createdAt: latest.createdAt.toISOString(),
            }
          : null,
      };
    });

    return NextResponse.json(
      { ok: true, counts, conversations, observedAt: new Date().toISOString() },
      { headers: monitorHeaders },
    );
  } catch (error) {
    return monitorError(error);
  }
}
