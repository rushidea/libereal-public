import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  consumeStorefrontSupportRateLimit,
  enqueueAndWait,
  notifySupportBridgeEvent,
  resolveRelayRegion,
} from '@/lib/harness-tools/knocket-relay';
import { MonitorFailure } from '@/lib/harness-tools/monitor-request';
import { prisma } from '@/lib/prisma';
import {
  buildSupportSessionCookieHeader,
  getOrCreateActiveSupportConversation,
  hashVisitorToken,
  isNativeSupportWidgetEnabled,
  isSameOriginSupportRequest,
  issueVisitorToken,
  MAX_SUPPORT_CONTENT_CHARS,
  MAX_SUPPORT_MESSAGES_PER_CONVERSATION,
  parseBoundedSupportJson,
  readVisitorTokenFromRequest,
  sanitizeSupportContent,
  serializeSupportConversation,
  serializeSupportMessage,
  SUPPORT_AI_HISTORY_TURNS,
  supportJsonError,
  supportSuccessHeaders,
} from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

const messageInputSchema = z.strictObject({
  content: z.string().trim().min(1).max(MAX_SUPPORT_CONTENT_CHARS),
  viewingProduct: z.string().max(200).nullish(),
  entryPath: z.string().max(300).nullish(),
});

/** Accepts same-origin visitor messages, routes AI mode through Mac Harness, or wakes Feishu human bridge. */
export async function POST(req: NextRequest) {
  if (!isNativeSupportWidgetEnabled()) {
    return supportJsonError(404, 'SUPPORT_DISABLED', 'Native support widget is disabled.');
  }
  if (!isSameOriginSupportRequest(req)) {
    return supportJsonError(403, 'FORBIDDEN_ORIGIN', 'Cross-origin requests are not allowed.');
  }
  if (!consumeStorefrontSupportRateLimit(req)) {
    return supportJsonError(429, 'RATE_LIMITED', '请求过于频繁，请稍后再试。', { 'Retry-After': '60' });
  }

  let rawBody: unknown;
  try {
    rawBody = await parseBoundedSupportJson(req, 16_384);
  } catch (error) {
    if (error instanceof MonitorFailure) {
      const code = error.status === 413 ? 'BODY_TOO_LARGE'
        : error.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'INVALID_JSON';
      return supportJsonError(error.status, code, 'Invalid request payload.');
    }
    return supportJsonError(400, 'INVALID_JSON', 'Invalid JSON body.');
  }

  const parsed = messageInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return supportJsonError(400, 'INVALID_MESSAGE', '请输入 1-2000 字以内的咨询内容。');
  }
  const content = sanitizeSupportContent(parsed.data.content);
  if (!content) {
    return supportJsonError(400, 'INVALID_MESSAGE', '请输入有效的咨询内容。');
  }

  let token = readVisitorTokenFromRequest(req);
  let setCookieHeader: string | null = null;
  if (!token) {
    token = issueVisitorToken();
    setCookieHeader = buildSupportSessionCookieHeader(token, req);
  }

  const conversation = await getOrCreateActiveSupportConversation(hashVisitorToken(token), {
    viewingProduct: parsed.data.viewingProduct,
    entryPath: parsed.data.entryPath,
  });

  const existingCount = await prisma.supportMessage.count({
    where: { conversationId: conversation.id },
  });
  if (existingCount >= MAX_SUPPORT_MESSAGES_PER_CONVERSATION) {
    return supportJsonError(400, 'CONVERSATION_LIMIT_REACHED', '当前会话消息已达上限，请点击右上角菜单开始新对话。');
  }

  const now = new Date();
  const userMessage = await prisma.supportMessage.create({
    data: {
      conversationId: conversation.id,
      senderType: 'visitor',
      content,
      createdAt: now,
    },
  });

  let updatedConversation = await prisma.supportConversation.update({
    where: { id: conversation.id },
    data: { lastVisitorMessageAt: now },
  });

  const headers = supportSuccessHeaders(setCookieHeader ? { 'Set-Cookie': setCookieHeader } : undefined);

  if (updatedConversation.status !== 'ai') {
    notifySupportBridgeEvent();
    return Response.json(
      {
        ok: true,
        conversation: serializeSupportConversation(updatedConversation),
        userMessage: serializeSupportMessage(userMessage),
        replyMessage: null,
        suggestHandoff: false,
      },
      { headers },
    );
  }

  const recentRows = await prisma.supportMessage.findMany({
    where: {
      conversationId: conversation.id,
      senderType: { in: ['visitor', 'ai'] },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: SUPPORT_AI_HISTORY_TURNS,
  });
  const history = recentRows.reverse().map(row => ({
    role: row.senderType === 'visitor' ? ('user' as const) : ('assistant' as const),
    content: row.content,
  }));

  const relayResult = await enqueueAndWait(
    { model: 'libereal-cs-v1', messages: history },
    req.signal,
    resolveRelayRegion(),
  );
  const suggestHandoff = relayResult.status !== 'answered';
  const replyTime = new Date();
  const replyMessage = await prisma.supportMessage.create({
    data: {
      conversationId: conversation.id,
      senderType: 'ai',
      senderLabel: 'LIBEREAL 智能客服',
      content: relayResult.replyText,
      suggestHandoff,
      createdAt: replyTime,
    },
  });
  updatedConversation = await prisma.supportConversation.update({
    where: { id: conversation.id },
    data: { lastReplyAt: replyTime },
  });

  return Response.json(
    {
      ok: true,
      conversation: serializeSupportConversation(updatedConversation),
      userMessage: serializeSupportMessage(userMessage),
      replyMessage: serializeSupportMessage(replyMessage),
      suggestHandoff,
    },
    { headers },
  );
}
