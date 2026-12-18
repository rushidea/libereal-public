import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  consumeStorefrontSupportRateLimit,
  notifySupportBridgeEvent,
} from '@/lib/harness-tools/knocket-relay';
import { MonitorFailure } from '@/lib/harness-tools/monitor-request';
import { prisma } from '@/lib/prisma';
import { consumeSupportResetLimits, extractSupportClientIp } from '@/lib/support-anti-abuse';
import {
  buildSupportSessionCookieHeader,
  findActiveSupportConversation,
  hashVisitorToken,
  isNativeSupportWidgetEnabled,
  isSameOriginSupportRequest,
  issueVisitorToken,
  parseBoundedSupportJson,
  readVisitorTokenFromRequest,
  serializeSupportConversation,
  serializeSupportMessage,
  supportJsonError,
  supportSuccessHeaders,
} from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

const resetSchema = z.strictObject({
  action: z.enum(['new', 'resume_ai']),
});

/** Allows a visitor to start a fresh conversation or switch back to AI mode. */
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
  if (!consumeSupportResetLimits(extractSupportClientIp(req))) {
    return supportJsonError(429, 'RESET_RATE_LIMITED', '新建对话过于频繁，请稍后再试。', { 'Retry-After': '120' });
  }

  let rawBody: unknown;
  try {
    rawBody = await parseBoundedSupportJson(req, 4_096);
  } catch (error) {
    if (error instanceof MonitorFailure) {
      const code = error.status === 413 ? 'BODY_TOO_LARGE'
        : error.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'INVALID_JSON';
      return supportJsonError(error.status, code, 'Invalid request payload.');
    }
    return supportJsonError(400, 'INVALID_JSON', 'Invalid JSON body.');
  }

  const parsed = resetSchema.safeParse(rawBody);
  if (!parsed.success) {
    return supportJsonError(400, 'INVALID_RESET_ACTION', 'Invalid reset action.');
  }

  let token = readVisitorTokenFromRequest(req);
  let setCookieHeader: string | null = null;
  if (!token) {
    token = issueVisitorToken();
    setCookieHeader = buildSupportSessionCookieHeader(token, req);
  }

  const headers = supportSuccessHeaders(setCookieHeader ? { 'Set-Cookie': setCookieHeader } : undefined);
  const existing = await findActiveSupportConversation(hashVisitorToken(token));

  if (!existing) {
    return Response.json(
      { ok: true, conversation: null, messages: [] },
      { headers },
    );
  }

  if (parsed.data.action === 'new') {
    await prisma.supportConversation.update({
      where: { id: existing.id },
      data: { status: 'closed' },
    });
    notifySupportBridgeEvent();
    return Response.json(
      { ok: true, conversation: null, messages: [] },
      { headers },
    );
  }

  if (existing.status === 'ai') {
    return Response.json(
      { ok: true, conversation: serializeSupportConversation(existing), systemMessage: null },
      { headers },
    );
  }

  const now = new Date();
  const updated = await prisma.supportConversation.update({
    where: { id: existing.id },
    data: { status: 'ai' },
  });
  const systemMessage = await prisma.supportMessage.create({
    data: {
      conversationId: existing.id,
      senderType: 'system',
      content: '已恢复智能客服自动解答。',
      createdAt: now,
    },
  });
  return Response.json(
    {
      ok: true,
      conversation: serializeSupportConversation(updated),
      systemMessage: serializeSupportMessage(systemMessage),
    },
    { headers },
  );
}
