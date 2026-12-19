import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  consumeStorefrontSupportRateLimit,
  notifySupportBridgeEvent,
} from '@/lib/harness-tools/knocket-relay';
import { MonitorFailure } from '@/lib/harness-tools/monitor-request';
import { prisma } from '@/lib/prisma';
import {
  consumeSupportHandoffLimits,
  extractSupportClientIp,
  resolveSupportHumanVerification,
} from '@/lib/support-anti-abuse';
import {
  buildSupportSessionCookieHeader,
  getOrCreateActiveSupportConversation,
  hashVisitorToken,
  isNativeSupportWidgetEnabled,
  isSameOriginSupportRequest,
  issueVisitorToken,
  parseBoundedSupportJson,
  readSignedInVisitorContext,
  readVisitorTokenFromRequest,
  sanitizeSupportContent,
  serializeSupportConversation,
  serializeSupportMessage,
  supportJsonError,
  supportSuccessHeaders,
} from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

const handoffSchema = z.strictObject({
  viewingProduct: z.string().max(200).nullish(),
  entryPath: z.string().max(300).nullish(),
  note: z.string().max(200).nullish(),
  turnstileToken: z.string().max(4096).nullish(),
  website: z.string().max(200).nullish(),
});

/** Transitions the visitor conversation to human_requested with anti-abuse & Turnstile checks. */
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

  let rawBody: unknown = {};
  if (req.headers.get('content-type')) {
    try {
      rawBody = await parseBoundedSupportJson(req, 8_192);
    } catch (error) {
      if (error instanceof MonitorFailure) {
        const code = error.status === 413 ? 'BODY_TOO_LARGE'
          : error.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'INVALID_JSON';
        return supportJsonError(error.status, code, 'Invalid request payload.');
      }
      return supportJsonError(400, 'INVALID_JSON', 'Invalid JSON body.');
    }
  }

  const parsed = handoffSchema.safeParse(rawBody);
  if (!parsed.success) {
    return supportJsonError(400, 'INVALID_HANDOFF', 'Invalid handoff request.');
  }
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return supportJsonError(400, 'BOT_DETECTED', '请求校验失败。');
  }

  let token = readVisitorTokenFromRequest(req);
  let setCookieHeader: string | null = null;
  if (!token) {
    token = issueVisitorToken();
    setCookieHeader = buildSupportSessionCookieHeader(token, req);
  }
  const visitorTokenHash = hashVisitorToken(token);
  const signedIn = await readSignedInVisitorContext();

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

  const conversation = await getOrCreateActiveSupportConversation(visitorTokenHash, {
    viewingProduct: parsed.data.viewingProduct,
    entryPath: parsed.data.entryPath,
  });

  const headers = supportSuccessHeaders();
  if (setCookieHeader) headers.append('Set-Cookie', setCookieHeader);
  if (verification.verifiedCookieHeader) headers.append('Set-Cookie', verification.verifiedCookieHeader);

  if (conversation.status === 'human_requested' || conversation.status === 'human_active') {
    notifySupportBridgeEvent();
    return Response.json(
      {
        ok: true,
        conversation: serializeSupportConversation(conversation),
        systemMessage: null,
      },
      { headers },
    );
  }

  const ip = extractSupportClientIp(req);
  if (!consumeSupportHandoffLimits(ip)) {
    return supportJsonError(
      429,
      'HANDOFF_RATE_LIMITED',
      '转人工次数已达上限，请稍后再试或直接发送邮件至 support@libereal.cn。',
      { 'Retry-After': '300' },
    );
  }

  const now = new Date();
  const note = parsed.data.note ? sanitizeSupportContent(parsed.data.note).slice(0, 100) : '';
  const systemText = note
    ? `已为您转接人工客服专员（${note}），专员已收到您的消息并将尽快回复。`
    : '已为您转接人工客服专员，专员已收到您的消息并将尽快回复。';

  const updated = await prisma.supportConversation.update({
    where: { id: conversation.id },
    data: {
      status: 'human_requested',
      handoffRequestedAt: conversation.handoffRequestedAt ?? now,
    },
  });
  const systemMessage = await prisma.supportMessage.create({
    data: {
      conversationId: conversation.id,
      senderType: 'system',
      content: systemText,
      createdAt: now,
    },
  });

  notifySupportBridgeEvent();
  return Response.json(
    {
      ok: true,
      conversation: serializeSupportConversation(updated),
      systemMessage: serializeSupportMessage(systemMessage),
    },
    { headers },
  );
}
