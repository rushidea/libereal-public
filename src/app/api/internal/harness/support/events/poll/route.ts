import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { waitForSupportBridgeEvent } from '@/lib/harness-tools/knocket-relay';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';
import { buildSupportTranscriptSummary } from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

const pollQuery = z.strictObject({
  waitMs: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(15_000)).default(12_000),
});

async function nextOutboundBridgeEvent() {
  const handoffConv = await prisma.supportConversation.findFirst({
    where: {
      status: 'human_requested',
      feishuRootMessageId: null,
    },
    orderBy: [{ handoffRequestedAt: 'asc' }, { createdAt: 'asc' }],
    include: {
      messages: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (handoffConv) {
    return {
      kind: 'handoff' as const,
      conversationId: handoffConv.id,
      userId: handoffConv.userId,
      visitorName: handoffConv.visitorName,
      visitorEmail: handoffConv.visitorEmail,
      viewingProduct: handoffConv.viewingProduct,
      entryPath: handoffConv.entryPath,
      handoffRequestedAt: (handoffConv.handoffRequestedAt ?? handoffConv.updatedAt).toISOString(),
      transcriptSummary: buildSupportTranscriptSummary(handoffConv.messages),
    };
  }

  const pendingVisitorMsg = await prisma.supportMessage.findFirst({
    where: {
      senderType: 'visitor',
      feishuSyncedAt: null,
      conversation: {
        status: { in: ['human_requested', 'human_active'] },
        feishuRootMessageId: { not: null },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      conversation: {
        select: {
          id: true,
          feishuChatId: true,
          feishuRootMessageId: true,
          feishuThreadId: true,
        },
      },
    },
  });

  if (pendingVisitorMsg && pendingVisitorMsg.conversation.feishuRootMessageId) {
    return {
      kind: 'visitor_message' as const,
      conversationId: pendingVisitorMsg.conversation.id,
      messageId: pendingVisitorMsg.id,
      feishuChatId: pendingVisitorMsg.conversation.feishuChatId,
      feishuRootMessageId: pendingVisitorMsg.conversation.feishuRootMessageId,
      feishuThreadId: pendingVisitorMsg.conversation.feishuThreadId,
      content: pendingVisitorMsg.content,
      createdAt: pendingVisitorMsg.createdAt.toISOString(),
    };
  }

  return null;
}

export function HEAD() {
  return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET' } });
}

/** Long-polls pending storefront handoff / visitor follow-up events for the Feishu bridge. */
export async function GET(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.poll');
    const input = pollQuery.safeParse(knocketGetParameters(req, ['waitMs']));
    if (!input.success) monitorFail(400, 'invalid_knocket_parameters');

    let event = await nextOutboundBridgeEvent();
    if (!event && input.data.waitMs > 0) {
      await waitForSupportBridgeEvent(input.data.waitMs, req.signal);
      if (!req.signal.aborted) {
        event = await nextOutboundBridgeEvent();
      }
    }

    return NextResponse.json(
      { ok: true, event, observedAt: new Date().toISOString() },
      { headers: monitorHeaders },
    );
  } catch (error) {
    return monitorError(error);
  }
}
