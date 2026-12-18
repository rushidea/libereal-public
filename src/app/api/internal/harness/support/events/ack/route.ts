import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketPostJson } from '@/lib/harness-tools/knocket-harness-route';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const ackSchema = z.strictObject({
  kind: z.enum(['handoff', 'visitor_message']),
  conversationId: z.string().trim().min(1).max(128),
  messageId: z.string().trim().min(1).max(128).optional(),
  feishuChatId: z.string().trim().min(1).max(128).optional(),
  feishuRootMessageId: z.string().trim().min(1).max(128).optional(),
  feishuThreadId: z.string().trim().min(1).max(128).optional(),
});

/** Acknowledges outbound handoff topic creation or visitor message sync to Feishu. */
export async function POST(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.reply');
    const body = await knocketPostJson(req, 16_384);
    const parsed = ackSchema.safeParse(body);
    if (!parsed.success) monitorFail(400, 'invalid_support_ack');

    const now = new Date();
    const data = parsed.data;
    const conversation = await prisma.supportConversation.findUnique({
      where: { id: data.conversationId },
    });
    if (!conversation) monitorFail(404, 'support_conversation_not_found');

    if (data.kind === 'handoff') {
      if (!data.feishuChatId || !data.feishuRootMessageId) {
        monitorFail(400, 'missing_feishu_topic_ids');
      }
      await prisma.$transaction(async tx => {
        await tx.supportConversation.update({
          where: { id: conversation.id },
          data: {
            feishuChatId: data.feishuChatId,
            feishuRootMessageId: data.feishuRootMessageId,
            feishuThreadId: data.feishuThreadId ?? conversation.feishuThreadId ?? null,
          },
        });
        await tx.supportMessage.updateMany({
          where: {
            conversationId: conversation.id,
            senderType: 'visitor',
            feishuSyncedAt: null,
            createdAt: { lte: conversation.handoffRequestedAt ?? now },
          },
          data: { feishuSyncedAt: now },
        });
      });
    } else {
      if (!data.messageId) monitorFail(400, 'missing_support_message_id');
      const result = await prisma.supportMessage.updateMany({
        where: { id: data.messageId, conversationId: conversation.id },
        data: { feishuSyncedAt: now },
      });
      if (result.count === 0) monitorFail(404, 'support_message_not_found');
    }

    return NextResponse.json(
      { ok: true, ackedAt: now.toISOString(), observedAt: now.toISOString() },
      { headers: monitorHeaders },
    );
  } catch (error) {
    return monitorError(error);
  }
}
