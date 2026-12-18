import type { NextRequest } from 'next/server';
import { isRelayWorkerOnline } from '@/lib/harness-tools/knocket-relay';
import { prisma } from '@/lib/prisma';
import {
  hasValidSupportVerifiedCookie,
  isSupportTurnstileEnforced,
} from '@/lib/support-anti-abuse';
import {
  buildSupportSessionCookieHeader,
  findActiveSupportConversation,
  hashVisitorToken,
  isNativeSupportWidgetEnabled,
  issueVisitorToken,
  readSignedInVisitorContext,
  readVisitorTokenFromRequest,
  serializeSupportConversation,
  serializeSupportMessage,
  supportJsonError,
  supportSuccessHeaders,
} from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

/** Loads or initializes the current visitor's support conversation and messages (or incremental updates). */
export async function GET(req: NextRequest) {
  if (!isNativeSupportWidgetEnabled()) {
    return supportJsonError(404, 'SUPPORT_DISABLED', 'Native support widget is disabled.');
  }

  let token = readVisitorTokenFromRequest(req);
  let setCookieHeader: string | null = null;
  if (!token) {
    token = issueVisitorToken();
    setCookieHeader = buildSupportSessionCookieHeader(token, req);
  }

  const tokenHash = hashVisitorToken(token);
  const conversation = await findActiveSupportConversation(tokenHash);
  const afterId = req.nextUrl.searchParams.get('afterId')?.trim() || null;

  let messages: ReturnType<typeof serializeSupportMessage>[] = [];
  if (conversation) {
    if (afterId) {
      const anchor = await prisma.supportMessage.findFirst({
        where: { id: afterId, conversationId: conversation.id },
        select: { id: true, createdAt: true },
      });
      if (anchor) {
        const newer = await prisma.supportMessage.findMany({
          where: {
            conversationId: conversation.id,
            OR: [
              { createdAt: { gt: anchor.createdAt } },
              { createdAt: anchor.createdAt, id: { gt: anchor.id } },
            ],
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 100,
        });
        messages = newer.map(serializeSupportMessage);
      } else {
        const all = await prisma.supportMessage.findMany({
          where: { conversationId: conversation.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 100,
        });
        messages = all.map(serializeSupportMessage);
      }
    } else {
      const all = await prisma.supportMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 100,
      });
      messages = all.map(serializeSupportMessage);
    }
  }

  const signedIn = await readSignedInVisitorContext();
  const humanVerificationRequired = Boolean(
    isSupportTurnstileEnforced()
    && !signedIn.userId
    && !hasValidSupportVerifiedCookie(req, tokenHash),
  );

  const headers = supportSuccessHeaders(setCookieHeader ? { 'Set-Cookie': setCookieHeader } : undefined);
  return Response.json(
    {
      ok: true,
      enabled: true,
      aiOnline: isRelayWorkerOnline(),
      humanVerificationRequired,
      conversation: conversation ? serializeSupportConversation(conversation) : null,
      messages,
    },
    { headers },
  );
}
