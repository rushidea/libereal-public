import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireActiveSession, requireAdmin } from '@/lib/session';
import type { Prisma } from '@prisma/client';
import { toInquiryItemCreates } from '@/lib/commerce-records';
import { viewInquiryItems } from '@/lib/inquiry-item-brands';
import { quoteView } from '@/lib/quote-records';
import { applySettledQuoteExpiry, settleExpiredQuotes } from '@/lib/quote-expiry-settle';
import { loadQuoteProductTaxonomy } from '@/lib/quote-item-taxonomy';
import { canAccessOrganizationRecord } from '@/lib/organization-record-access';
import { emailKeyedAccess } from '@/lib/verified-email-access';
import { INQUIRY_STATUS_LABELS, inquiryStatusTransitionError, isInquiryStatus } from '@/lib/inquiry-status';
import { buildFeedbackSummaryMap, emptyFeedbackSummary } from '@/lib/inquiry-feedback';

interface LogItem {
  name: string;
  price: number;
  quantity: number;
  leadTime?: string;
}

interface LogEntry {
  adminId: string;
  adminEmail: string;
  time: string;
  items: LogItem[];
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await requireActiveSession();
  if (user instanceof NextResponse) return user;
  if (user.role === 'admin') {
    const admin = await requireAdmin('inquiries.read');
    if (admin instanceof NextResponse) return admin;
  }

  const inquiry = await prisma.inquiry.findUnique({
    where: { id },
    include: {
      inquiryItems: { orderBy: { position: 'asc' } },
      quotes: { ...(user.role === 'admin' ? {} : { where: { OR: [
        { sentAt: { not: null } }, { status: { in: ['sent', 'accepted', 'expired', 'declined'] } },
      ] } }), orderBy: { version: 'desc' }, take: 1, include: { items: { orderBy: { position: 'asc' } } } },
    },
  });
  if (!inquiry) return NextResponse.json({ error: 'Inquiry not found' }, { status: 404 });
  if (user.role !== 'admin') {
    const allowed = inquiry.ownerScope === 'organization'
      ? Boolean(inquiry.organizationId) && await canAccessOrganizationRecord(user.id, inquiry.organizationId as string)
      : inquiry.userId === user.id || await emailKeyedAccess(user.id, inquiry.email);
  if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const settled = await settleExpiredQuotes(prisma, [inquiry.id]);
  const currentInquiry = applySettledQuoteExpiry(inquiry, settled);
  const { inquiryItems, quotes, userId: creatorUserId, ...publicInquiry } = currentInquiry;
  void creatorUserId;
  const [quoteTaxonomy, feedbackRows] = await Promise.all([
    loadQuoteProductTaxonomy(quotes.flatMap((quote) => quote.items.map((item) => item.productId))),
    prisma.inquiryFeedback.findMany({
      where: { inquiryId: inquiry.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
  ]);
  const feedbackSummary = (user.role === 'admin'
    ? buildFeedbackSummaryMap(feedbackRows, 'admin')
    : buildFeedbackSummaryMap(feedbackRows, 'customer')
  ).get(inquiry.id) ?? emptyFeedbackSummary();
  return NextResponse.json({
    ...publicInquiry,
    items: await viewInquiryItems(inquiryItems),
    activeQuote: quotes[0] ? quoteView(quotes[0], quoteTaxonomy) : null,
    feedbackSummary,
  });
}

/** 更新询价。权限：管理员 inquiries.write，不要求 MFA。
 * status 只能是合法询价状态，且必须符合报价、放弃、接受和过期的流转规则；非法值或非法流转返回 400。 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await requireAdmin('inquiries.write');
  if (user instanceof NextResponse) return user;

  try {
    const body = await req.json();

    const inquiry = await prisma.inquiry.findUnique({ where: { id } });
    if (!inquiry) {
      return NextResponse.json({ error: 'Inquiry not found' }, { status: 404 });
    }

    const updateData: Prisma.InquiryUpdateInput = {};
    const requestedStatus = body.status;
    const statusProvided = requestedStatus !== undefined && requestedStatus !== null && requestedStatus !== '';

    if (statusProvided) {
      const latestQuoteStatus = requestedStatus !== inquiry.status
        ? (await prisma.quote.findFirst({
          where: { inquiryId: id },
          orderBy: { version: 'desc' },
          select: { status: true },
        }))?.status ?? null
        : null;
      const statusError = inquiryStatusTransitionError(inquiry.status, requestedStatus, latestQuoteStatus);
      if (statusError) return NextResponse.json({ error: statusError }, { status: 400 });
      updateData.status = requestedStatus;
    }
    if (body.address !== undefined) updateData.address = body.address;
    if (body.notes !== undefined) updateData.notes = body.notes;
    if (body.paymentMethod !== undefined) updateData.paymentMethod = body.paymentMethod;

    if (body.items !== undefined) {
      const itemsArray = body.items;
      if (!Array.isArray(itemsArray)) {
        return NextResponse.json({ error: 'items must be an array' }, { status: 400 });
      }
      const rawItems = itemsArray as Array<Record<string, unknown>>;
      const creates = toInquiryItemCreates(rawItems);

      const logEntry: LogEntry = {
        adminId: user.id,
        adminEmail: user.email,
        time: new Date().toISOString(),
        items: rawItems.map((i) => ({
          name: (i.name as string) || ((i.product as Record<string, unknown>)?.name as string) || '',
          price: (i.price as number) ?? 0,
          quantity: (i.quantity as number) ?? 1,
          leadTime: (i.actualLeadTime as string) || (i.leadTime as string) || '',
        })),
      };
      const existingLogs: LogEntry[] = inquiry.operationLogs ? JSON.parse(inquiry.operationLogs) : [];
      existingLogs.push(logEntry);
      updateData.operationLogs = JSON.stringify(existingLogs);

      await prisma.$transaction(async (tx) => {
        const existingItems = await tx.inquiryItem.findMany({
          where: { inquiryId: id },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          select: { id: true, position: true },
        });
        const claimedIds = new Set<string>();
        const matchedIds: Array<string | null> = creates.map(() => null);
        const existingById = new Map(existingItems.map((item) => [item.id, item]));
        const existingByPos = new Map(existingItems.map((item) => [item.position, item]));

        rawItems.forEach((raw, idx) => {
          const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
          if (rawId && existingById.has(rawId) && !claimedIds.has(rawId)) {
            matchedIds[idx] = rawId;
            claimedIds.add(rawId);
          }
        });
        rawItems.forEach((raw, idx) => {
          if (matchedIds[idx]) return;
          const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
          if (rawId && !existingById.has(rawId)) return;
          const byPos = existingByPos.get(idx);
          if (byPos && !claimedIds.has(byPos.id)) {
            matchedIds[idx] = byPos.id;
            claimedIds.add(byPos.id);
          }
        });

        const toDeleteIds = existingItems.filter((item) => !claimedIds.has(item.id)).map((item) => item.id);
        if (toDeleteIds.length > 0) {
          await tx.quoteItem.updateMany({ where: { inquiryItemId: { in: toDeleteIds } }, data: { inquiryItemId: null } });
          await tx.inquiryItem.deleteMany({ where: { id: { in: toDeleteIds } } });
        }

        const keptEntries = matchedIds
          .map((matchedId, idx) => ({ matchedId, idx }))
          .filter((entry): entry is { matchedId: string; idx: number } => entry.matchedId !== null);
        for (let offset = 0; offset < keptEntries.length; offset += 1) {
          await tx.inquiryItem.update({
            where: { id: keptEntries[offset].matchedId },
            data: { position: -(offset + 1) },
          });
        }

        for (let idx = 0; idx < creates.length; idx += 1) {
          const payload = creates[idx];
          const matchedId = matchedIds[idx];
          if (matchedId) {
            await tx.inquiryItem.update({
              where: { id: matchedId },
              data: {
                position: payload.position,
                productId: payload.productId ?? null,
                catalogNumber: payload.catalogNumber ?? null,
                name: payload.name,
                unitPrice: payload.unitPrice ?? null,
                clientPrice: payload.clientPrice ?? null,
                quantity: payload.quantity ?? 1,
                lineTotal: payload.lineTotal ?? null,
                leadTime: payload.leadTime ?? null,
                available: payload.available ?? null,
                ordered: payload.ordered ?? false,
                pricingSource: payload.pricingSource ?? null,
                metadata: payload.metadata ?? null,
              },
            });
          } else {
            await tx.inquiryItem.create({
              data: {
                ...payload,
                inquiryId: id,
              },
            });
          }
        }

        await tx.inquiry.update({ where: { id }, data: updateData });
      });
    } else if (Object.keys(updateData).length > 0) {
      await prisma.inquiry.update({ where: { id }, data: updateData });
    }

    if (isInquiryStatus(requestedStatus) && requestedStatus !== inquiry.status) {
      const notifTitle = '询价单状态更新';
      const notifContent = `您的询价单状态已更新为：${INQUIRY_STATUS_LABELS[requestedStatus]}`;
      const notifLink = `/account/inquiries?id=${id}`;

      await prisma.notification.create({
        data: {
          email: inquiry.email,
          role: 'customer',
          type: 'inquiry_status_updated',
          title: notifTitle,
          content: notifContent,
          linkUrl: notifLink,
        },
      });
    }

    if (body.items !== undefined) {
      const items = body.items as Array<Record<string, unknown>>;
      const hasActualLeadTime = items.some((i) => i.actualLeadTime);
      if (hasActualLeadTime) {
        await prisma.notification.create({
          data: {
            email: inquiry.email,
            role: 'customer',
            type: 'inquiry_leadtime_updated',
            title: '货期已更新',
            content: `您的询价单 ${id} 的产品实际货期已更新，请注意查看。`,
            linkUrl: `/account/inquiries/${id}`,
          },
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[inquiry PATCH] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
