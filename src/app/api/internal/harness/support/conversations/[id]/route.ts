import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const conversationIdSchema = z.string().trim().min(1).max(128);

export function HEAD() {
  return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET' } });
}

/** Reads full message transcript for one storefront support conversation. */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.read');
    knocketGetParameters(req, []);
    const rawParams = await context.params;
    const idParsed = conversationIdSchema.safeParse(rawParams?.id);
    if (!idParsed.success) monitorFail(400, 'invalid_support_conversation_id');

    const row = await prisma.supportConversation.findUnique({
      where: { id: idParsed.data },
      include: {
        messages: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!row) monitorFail(404, 'support_conversation_not_found');

    return NextResponse.json(
      {
        ok: true,
        conversation: {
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
        },
        messages: row.messages.map(msg => ({
          id: msg.id,
          conversationId: msg.conversationId,
          senderType: msg.senderType,
          senderLabel: msg.senderLabel,
          content: msg.content,
          suggestHandoff: msg.suggestHandoff,
          externalMessageId: msg.externalMessageId,
          feishuSyncedAt: msg.feishuSyncedAt?.toISOString() ?? null,
          createdAt: msg.createdAt.toISOString(),
        })),
        observedAt: new Date().toISOString(),
      },
      { headers: monitorHeaders },
    );
  } catch (error) {
    return monitorError(error);
  }
}
