import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  consumeStorefrontSupportRateLimit,
  enqueueAndWait,
  notifySupportBridgeEvent,
  resolveRelayRegion,
  type SupportRelayContext,
} from '@/lib/harness-tools/knocket-relay';
import { MonitorFailure } from '@/lib/harness-tools/monitor-request';
import { prisma } from '@/lib/prisma';
import {
  acquireSupportSessionLock,
  checkSupportContentSpam,
  checkSupportSessionCooldown,
  consumeSupportMessageLimits,
  extractSupportClientIp,
  releaseSupportSessionLock,
  resolveSupportHumanVerification,
} from '@/lib/support-anti-abuse';
import {
  getOrCreateActiveSupportConversation,
  hasSelfOrderLookupIntent,
  isNativeSupportWidgetEnabled,
  isSameOriginSupportRequest,
  loadAuthenticatedSelfOrdersSummary,
  MAX_SUPPORT_CONTENT_CHARS,
  MAX_SUPPORT_MESSAGES_PER_CONVERSATION,
  parseBoundedSupportJson,
  readSignedInVisitorContext,
  resolveSupportVisitorSession,
  sanitizeSupportContent,
  sanitizeSupportPath,
  sanitizeViewingProduct,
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
  turnstileToken: z.string().max(4096).nullish(),
  website: z.string().max(200).nullish(),
});

/** Accepts same-origin visitor messages with 6-layer anti-abuse protection before routing to AI or live agent. */
export async function POST(req: NextRequest) {
  if (!isNativeSupportWidgetEnabled()) {
    return supportJsonError(404, 'SUPPORT_DISABLED', 'Native support widget is disabled.');
  }
  if (!isSameOriginSupportRequest(req, { requireOriginHeader: true })) {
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
    return supportJsonError(400, 'INVALID_MESSAGE', `请输入 1-${MAX_SUPPORT_CONTENT_CHARS} 字以内的咨询内容。`);
  }
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return supportJsonError(400, 'BOT_DETECTED', '请求校验失败。');
  }
  const content = sanitizeSupportContent(parsed.data.content);
  if (!content) {
    return supportJsonError(400, 'INVALID_MESSAGE', '请输入有效的咨询内容。');
  }

  const signedIn = await readSignedInVisitorContext();
  const { visitorTokenHash, setCookieHeader, existingConversation: existingConv } = await resolveSupportVisitorSession(req, signedIn);

  const verification = await resolveSupportHumanVerification({
    req,
    visitorTokenHash,
    authenticatedUserId: signedIn.userId,
    suppliedToken: parsed.data.turnstileToken,
  });
  if (!verification.ok) {
    const errHeaders = new Headers();
    if (setCookieHeader) errHeaders.set('Set-Cookie', setCookieHeader);
    return supportJsonError(verification.status, verification.code, verification.error, errHeaders);
  }

  const ip = extractSupportClientIp(req);
  if (!acquireSupportSessionLock(visitorTokenHash)) {
    return supportJsonError(429, 'REQUEST_IN_FLIGHT', '上一条问题正在处理中，请稍候片刻。', { 'Retry-After': '3' });
  }

  try {
    const cooldown = checkSupportSessionCooldown(visitorTokenHash);
    if (!cooldown.ok) {
      return supportJsonError(429, 'COOLDOWN_ACTIVE', '发送过快，请稍候几秒再试。', {
        'Retry-After': String(cooldown.retryAfterSec),
      });
    }

    const isAiMode = !existingConv || existingConv.status === 'ai';
    const rateVerdict = consumeSupportMessageLimits(visitorTokenHash, ip, isAiMode);
    if (!rateVerdict.ok) {
      return supportJsonError(rateVerdict.status, rateVerdict.code, rateVerdict.error, {
        'Retry-After': String(rateVerdict.retryAfterSec),
      });
    }

    const spamVerdict = checkSupportContentSpam(visitorTokenHash, ip, content);
    if (!spamVerdict.ok) {
      return supportJsonError(
        spamVerdict.status,
        spamVerdict.code,
        spamVerdict.error,
        spamVerdict.retryAfterSec ? { 'Retry-After': String(spamVerdict.retryAfterSec) } : undefined,
      );
    }

    const conversation = await getOrCreateActiveSupportConversation(visitorTokenHash, {
      viewingProduct: parsed.data.viewingProduct,
      entryPath: parsed.data.entryPath,
    }, signedIn);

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

    const headers = supportSuccessHeaders();
    if (setCookieHeader) headers.append('Set-Cookie', setCookieHeader);
    if (verification.verifiedCookieHeader) headers.append('Set-Cookie', verification.verifiedCookieHeader);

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

    const selfOrders = signedIn.userId && hasSelfOrderLookupIntent(history)
      ? await loadAuthenticatedSelfOrdersSummary(signedIn)
      : [];
    const relayContext: SupportRelayContext = {
      viewingProduct: parsed.data.viewingProduct === undefined
        ? conversation.viewingProduct
        : sanitizeViewingProduct(parsed.data.viewingProduct),
      entryPath: parsed.data.entryPath === undefined
        ? conversation.entryPath
        : sanitizeSupportPath(parsed.data.entryPath),
      signedIn: Boolean(signedIn.userId),
      ...(selfOrders.length > 0 ? { selfOrders } : {}),
    };

    const relayResult = await enqueueAndWait(
      { model: 'libereal-cs-v1', messages: history, context: relayContext },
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
  } finally {
    releaseSupportSessionLock(visitorTokenHash);
  }
}
