import { type NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketPostJson } from '@/lib/harness-tools/knocket-harness-route';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';
import { sanitizeSupportContent } from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

const humanReplySchema = z.strictObject({
  conversationId: z.string().trim().min(1).max(128).optional(),
  feishuRootMessageId: z.string().trim().min(1).max(128).optional(),
  feishuThreadId: z.string().trim().min(1).max(128).optional(),
  externalMessageId: z.string().trim().min(1).max(160),
  content: z.string().max(4000).optional(),
  senderLabel: z.string().max(80).optional(),
  command: z.enum(['reply', 'takeover', 'resume_ai', 'close']).default('reply'),
}).refine(
  v => Boolean(v.conversationId || v.feishuRootMessageId || v.feishuThreadId),
  { message: 'Conversation or Feishu thread identifier required.' },
);

async function resolveTargetConversation(input: z.output<typeof humanReplySchema>) {
  if (input.conversationId) {
    return prisma.supportConversation.findUnique({ where: { id: input.conversationId } });
  }
  const ors = [
    ...(input.feishuThreadId ? [{ feishuThreadId: input.feishuThreadId }] : []),
    ...(input.feishuRootMessageId ? [{ feishuRootMessageId: input.feishuRootMessageId }] : []),
  ];
  return prisma.supportConversation.findFirst({
    where: { OR: ors },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
  });
}

/** Receives human agent replies or control commands (/ai, /close) from the Feishu bridge idempotently. */
export async function POST(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.reply');
    const body = await knocketPostJson(req, 32_768);
    const parsed = humanReplySchema.safeParse(body);
    if (!parsed.success) monitorFail(400, 'invalid_support_human_reply');

    const input = parsed.data;
    const existingDuplicate = await prisma.supportMessage.findUnique({
      where: { externalMessageId: input.externalMessageId },
      select: { id: true, conversationId: true },
    });
    if (existingDuplicate) {
      return NextResponse.json(
        {
          ok: true,
          duplicate: true,
          conversationId: existingDuplicate.conversationId,
          messageId: existingDuplicate.id,
          observedAt: new Date().toISOString(),
        },
        { headers: monitorHeaders },
      );
    }

    const conversation = await resolveTargetConversation(input);
    if (!conversation) monitorFail(404, 'support_conversation_not_found');

    const now = new Date();
    const cleanLabel = input.senderLabel ? sanitizeSupportContent(input.senderLabel).slice(0, 60) : '';
    let messageContent = '';
    let senderType: 'human' | 'system' = 'human';
    let senderLabel: string | null = cleanLabel || '人工客服专员';
    let nextStatus = conversation.status;

    if (input.command === 'takeover') {
      senderType = 'system';
      senderLabel = null;
      messageContent = cleanLabel
        ? `${cleanLabel}已接入本次会话。`
        : '人工客服专员已接入本次会话。';
      nextStatus = 'human_active';
    } else if (input.command === 'resume_ai') {
      senderType = 'system';
      senderLabel = null;
      messageContent = '人工专员已结束本次人工接待，已恢复智能客服。';
      nextStatus = 'ai';
    } else if (input.command === 'close') {
      senderType = 'system';
      senderLabel = null;
      messageContent = '人工专员已结束本次会话。';
      nextStatus = 'closed';
    } else {
      messageContent = sanitizeSupportContent(input.content ?? '');
      if (!messageContent) monitorFail(400, 'empty_support_human_reply');
      nextStatus = 'human_active';
    }

    try {
      const created = await prisma.$transaction(async tx => {
        const msg = await tx.supportMessage.create({
          data: {
            conversationId: conversation.id,
            senderType,
            senderLabel,
            content: messageContent,
            externalMessageId: input.externalMessageId,
            feishuSyncedAt: now,
            createdAt: now,
          },
        });
        await tx.supportConversation.update({
          where: { id: conversation.id },
          data: {
            status: nextStatus,
            feishuThreadId: input.feishuThreadId ?? conversation.feishuThreadId ?? null,
            humanJoinedAt:
              input.command === 'reply' || input.command === 'takeover'
                ? (conversation.humanJoinedAt ?? now)
                : conversation.humanJoinedAt,
            lastReplyAt: input.command === 'reply' ? now : conversation.lastReplyAt,
          },
        });
        return msg;
      });

      return NextResponse.json(
        {
          ok: true,
          duplicate: false,
          conversationId: conversation.id,
          status: nextStatus,
          messageId: created.id,
          observedAt: now.toISOString(),
        },
        { headers: monitorHeaders },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return NextResponse.json(
          {
            ok: true,
            duplicate: true,
            conversationId: conversation.id,
            observedAt: now.toISOString(),
          },
          { headers: monitorHeaders },
        );
      }
      throw error;
    }
  } catch (error) {
    return monitorError(error);
  }
}
