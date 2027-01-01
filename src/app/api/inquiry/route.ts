import { AmbiguousCheckoutCustomerError, assertCustomerNotDeactivated, DeactivatedCustomerError } from '@/lib/checkout-account';
import { NextRequest, NextResponse } from 'next/server';
import { withUniqueInquiryPublicId } from '@/data/inquiry-order-number';
import { rateLimitAsyncWithWindow } from '@/lib/rateLimit';
import { prisma } from '@/lib/prisma';
import { AMBIGUOUS_PRODUCT_CATALOG_NUMBER, CustomerUnavailableProductError, verifyAndPriceItems, type PriceLookupItem } from '@/lib/pricing';
import { assertCatalogLinesAvailable } from '@/lib/product-visibility';
import { reportError } from '@/lib/errorReporting';
import { requireActiveSession } from '@/lib/session';
import { sendAdminOperationalEmail } from '@/lib/mail';
import { toInquiryItemCreates } from '@/lib/commerce-records';
import { assertNoPendingForcedAck } from '@/lib/notification-ack';
import { incompleteRegistrationResponse, isRegistrationFormal } from '@/lib/registration-stage';
import { isFormalMemberUser } from '@/lib/product-pricing';
import { resolveRecordOwnership } from '@/lib/organization-record-access';
import { organizationRbacErrorStatus, OrganizationRbacError } from '@/lib/organization-service';
import { buildCheckoutRequestFingerprint, isUniqueConstraintError, validCheckoutAttemptId } from '@/lib/checkout-idempotency';
import { getTrustedClientIp } from '@/lib/trusted-client-ip';
import { identityForInquiryFromProfile, INQUIRY_IP_LIMIT_PER_WINDOW, INQUIRY_IP_WINDOW_MS, INQUIRY_MAX_ADVISOR_FIELD_LENGTH } from '@/lib/inquiry-validation';
import { identityRequiresAdvisor } from '@/lib/identity-options';

const HIGH_VALUE_INQUIRY_THRESHOLD = Number(process.env.HIGH_VALUE_INQUIRY_THRESHOLD ?? 5000);
const BATCH_INQUIRY_ITEM_THRESHOLD = Number(process.env.BATCH_INQUIRY_ITEM_THRESHOLD ?? 5);

type InquiryBody = {
  name?: string; email?: string; phone?: string; institution?: string;
  department?: string | null; address?: string | null; notes?: string | null;
  items?: PriceLookupItem[]; paymentMethod?: string | null; identity?: string | null;
  advisorName?: string | null; advisorPhone?: string | null; organizationId?: string | null;
  honeypot?: string; checkoutAttemptId?: unknown; [key: string]: unknown;
};

export async function POST(req: NextRequest) {
  const ip = getTrustedClientIp(req);

  const { allowed, resetIn } = await rateLimitAsyncWithWindow(`inquiry:${ip}`, INQUIRY_IP_LIMIT_PER_WINDOW, INQUIRY_IP_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json(
      { error: '请求过于频繁，请稍后再试。', retryAfter: Math.ceil(resetIn / 1000) },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(resetIn / 1000)) } }
    );
  }

  try {
    const activeUser = await requireActiveSession();
    if (activeUser instanceof NextResponse) return activeUser;
    const sessionUserId = activeUser.id;

    const body = await req.json() as InquiryBody;
    const { name, email, phone, institution, department, address, notes, items, paymentMethod, advisorName, advisorPhone, organizationId, honeypot } = body;
    const headerAttemptId = req.headers.get('idempotency-key');
    const bodyAttemptId = body.checkoutAttemptId;
    if (headerAttemptId !== null && bodyAttemptId !== undefined && headerAttemptId !== bodyAttemptId) return NextResponse.json({ error: '幂等键不一致' }, { status: 400 });
    const checkoutAttemptId = bodyAttemptId ?? headerAttemptId ?? undefined;
    if (checkoutAttemptId !== undefined && !validCheckoutAttemptId(checkoutAttemptId)) return NextResponse.json({ error: '幂等键格式无效' }, { status: 400 });
    if (checkoutAttemptId !== undefined && !sessionUserId) return NextResponse.json({ error: '询价幂等重试需要登录' }, { status: 401 });

    // Honeypot check
    if (honeypot) {
      console.log('[Honeypot triggered] IP:', ip);
      return NextResponse.json({ success: true, message: 'Inquiry received' });
    }

    if (!name || !email || !phone || !institution) {
      return NextResponse.json({ error: '缺少必填字段' }, { status: 400 });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: '邮箱格式无效' }, { status: 400 });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: '询价单至少包含一个商品' }, { status: 400 });
    }

    // 身份从账户资料宽松抄入，不因不在可选列表而拦截询价。

    // Commerce restrictions are checked before an existing keyed request can replay.
    let canViewLoginOnly = false;
    if (sessionUserId) {
      const actor = await prisma.user.findUnique({ where: { id: sessionUserId }, select: { role: true, registrationStage: true, isFrozen: true, isBlacklisted: true, isNewUser: true, deactivatedAt: true, approvalStatus: true, creditAccount: { select: { status: true } } } });
      // Do not trust a stale/mocked session identity. The account must still
      // exist and be usable at the point the inquiry is submitted.
      if (!actor || actor.deactivatedAt) {
        return NextResponse.json({ error: '账户当前无法提交采购订单或询价。' }, { status: 403 });
      }
      if (!isRegistrationFormal(actor)) {
        return incompleteRegistrationResponse();
      }
      if (actor.isFrozen || actor.isBlacklisted || actor.approvalStatus === 'rejected' || actor.creditAccount?.status === 'paused' || actor.creditAccount?.status === 'overdue_hold') {
        return NextResponse.json({ error: '账户当前无法提交采购订单或询价。' }, { status: 403 });
      }
      canViewLoginOnly = isFormalMemberUser(actor);
    }

    // Resolve the actor and idempotency key before pricing or any other volatile work.
    let ownership: { organizationId: string | null; ownerScope: 'personal' | 'organization' };
    try {
      ownership = await resolveRecordOwnership(sessionUserId, organizationId, 'organization.inquiries.create');
    } catch (error) {
      if (error instanceof OrganizationRbacError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: organizationRbacErrorStatus(error) });
      }
      throw error;
    }
    const requestFingerprint = checkoutAttemptId
      ? buildCheckoutRequestFingerprint({ operation: 'inquiry', actorId: sessionUserId, organizationId: ownership.organizationId, ownerScope: ownership.ownerScope, request: body })
      : null;
    if (checkoutAttemptId) {
      const existing = await prisma.inquiry.findUnique({ where: { checkoutAttemptId } });
      if (existing) {
        if (existing.userId !== sessionUserId || existing.organizationId !== ownership.organizationId || existing.ownerScope !== ownership.ownerScope || existing.checkoutRequestFingerprint !== requestFingerprint) {
          return NextResponse.json({ error: '幂等键已用于其他请求' }, { status: 409 });
        }
        return NextResponse.json({ success: true, id: existing.id, message: 'Inquiry received', status: existing.status, replayed: true });
      }
    }

    const itemsArray = Array.isArray(items) ? items : [];
    // Server-side price verification: never trust client-submitted prices
    const { verifiedItems, verifiedSubtotal, mismatchedCount } = await verifyAndPriceItems(itemsArray, {
      userId: sessionUserId, allowQuoteRequired: true, requireCatalogAvailability: true,
    });
    if (mismatchedCount > 0) {
      console.warn(`[inquiry POST] ${mismatchedCount} item(s) missing DB price; using client price`);
    }
    const pricedItems = verifiedItems.map((item, index) => {
      const original = itemsArray[index] as unknown as Record<string, unknown> | undefined;
      return {
        ...(original ?? {}),
        productId: item.productId,
        variantId: item.variantId ?? null,
        catalogNumber: item.catalogNumber,
        name: item.name,
        price: item.quoteRequired ? null : item.unitPrice,
        quantity: item.quantity,
        lineTotal: item.quoteRequired ? null : item.lineTotal,
        clientPrice: item.clientPrice,
        priceMismatch: item.priceMismatch,
        pricingSource: item.source,
        pricingSnapshot: item.pricingSnapshot,
        quoteRequired: item.quoteRequired === true,
      };
    });
    const ua = req.headers.get('user-agent') ?? null;

    const requiresVerifiedAccount =
      verifiedSubtotal >= HIGH_VALUE_INQUIRY_THRESHOLD ||
      pricedItems.length >= BATCH_INQUIRY_ITEM_THRESHOLD;

    // Determine initial status and check order limit for new users
    let initialStatus = '待确认';
    let storedIdentity: string | null = null;
    let storedAdvisorName: string | null = null;
    let storedAdvisorPhone: string | null = null;
    if (sessionUserId) {
      const user = await prisma.user.findUnique({
        where: { id: sessionUserId },
        select: { isNewUser: true, phone: true, phoneVerifiedAt: true, approvalStatus: true, isBlacklisted: true, isFrozen: true, deactivatedAt: true, role: true, identity: true, advisorName: true, advisorPhone: true, creditAccount: { select: { status: true } } },
      });
      const forcedAckBlock = await assertNoPendingForcedAck(sessionUserId, user?.role);
      if (forcedAckBlock) return forcedAckBlock;
      if (user?.deactivatedAt) {
        return NextResponse.json({ error: '账户已停用，暂时无法提交订单或询价。' }, { status: 403 });
      }
      if (user?.isFrozen) {
        return NextResponse.json({ error: '账户已冻结，暂时无法提交订单或询价。' }, { status: 403 });
      }
      if (user?.isBlacklisted) {
        return NextResponse.json({ error: '账户限制已生效，暂时无法提交订单或询价。' }, { status: 403 });
      }
      if (user?.approvalStatus === 'rejected') {
        return NextResponse.json({ error: '账户审核未通过，暂时无法提交订单或询价。' }, { status: 403 });
      }
      if (user?.creditAccount?.status === 'paused' || user?.creditAccount?.status === 'overdue_hold') {
        return NextResponse.json({ error: '授信账户当前暂停采购，请联系管理员处理。' }, { status: 403 });
      }
      if (requiresVerifiedAccount && (!user?.phone || !user.phoneVerifiedAt)) {
        return NextResponse.json(
          { error: '高价值或批量询价需使用已验证手机号的注册账户提交。请先到账户设置完成手机号验证。' },
          { status: 403 }
        );
      }
      if (user?.isNewUser) {
        const orderCount = await prisma.inquiry.count({ where: { userId: sessionUserId } });
        if (orderCount >= 3) {
          return NextResponse.json(
            { error: '您的新用户额度已用完（3单），请等待管理员审核开通更多下单权限。' },
            { status: 403 }
          );
        }
        initialStatus = '待人工审核';
      }
      storedIdentity = identityForInquiryFromProfile(user?.identity);
      storedAdvisorName = user?.advisorName?.trim() || null;
      storedAdvisorPhone = user?.advisorPhone?.trim() || null;
    }

    // 学生、博士研究生、硕士研究生若资料里没有导师姓名，询价单必须带上。
    // 请求里的导师姓名和电话只写入这张询价单，不回写账户资料。已有资料导师时保持原值。
    if (identityRequiresAdvisor(storedIdentity)) {
      if (!storedAdvisorName) {
        const submittedName = typeof advisorName === 'string' ? advisorName.trim() : '';
        if (!submittedName) {
          return NextResponse.json({ error: '请填写导师姓名' }, { status: 400 });
        }
        if (submittedName.length > INQUIRY_MAX_ADVISOR_FIELD_LENGTH) {
          return NextResponse.json({ error: '导师信息字段过长' }, { status: 400 });
        }
        storedAdvisorName = submittedName;
      }
      if (!storedAdvisorPhone && typeof advisorPhone === 'string' && advisorPhone.trim()) {
        const submittedPhone = advisorPhone.trim();
        if (submittedPhone.length > INQUIRY_MAX_ADVISOR_FIELD_LENGTH) {
          return NextResponse.json({ error: '导师信息字段过长' }, { status: 400 });
        }
        storedAdvisorPhone = submittedPhone;
      }
    }

    let id = '';
    try {
      id = await withUniqueInquiryPublicId(prisma, async (tx, inquiryId) => {
        await assertCustomerNotDeactivated(tx, sessionUserId);
        await assertCatalogLinesAvailable(tx, verifiedItems, { canViewLoginOnly });
        await tx.inquiry.create({
          data: {
            id: inquiryId,
            name,
            email,
            phone,
            institution,
            department: department || null,
            address: address || null,
            notes: notes || null,
            subtotal: pricedItems.some((item) => item.quoteRequired) ? 0 : verifiedSubtotal,
            paymentMethod: paymentMethod || null,
            identity: storedIdentity,
            advisorName: storedAdvisorName,
            advisorPhone: storedAdvisorPhone,
            status: initialStatus,
            ip,
            userAgent: ua,
            userId: sessionUserId,
            organizationId: ownership.organizationId,
            ownerScope: ownership.ownerScope,
            checkoutAttemptId: checkoutAttemptId ?? null,
            checkoutRequestFingerprint: requestFingerprint,
            hasUnresolvedPricing: pricedItems.some((item) => item.quoteRequired),
            inquiryItems: {
              create: toInquiryItemCreates(pricedItems),
            },
          },
        });
        return inquiryId;
      });
    } catch (error) {
      if (error instanceof AmbiguousCheckoutCustomerError || error instanceof DeactivatedCustomerError) return error.response();
      if (isUniqueConstraintError(error) && checkoutAttemptId) {
        const winner = await prisma.inquiry.findUnique({ where: { checkoutAttemptId } });
        if (winner) {
          if (winner.userId !== sessionUserId || winner.organizationId !== ownership.organizationId || winner.ownerScope !== ownership.ownerScope || winner.checkoutRequestFingerprint !== requestFingerprint) {
            return NextResponse.json({ error: '幂等键已用于其他请求' }, { status: 409 });
          }
          return NextResponse.json({ success: true, id: winner.id, message: 'Inquiry received', status: winner.status, replayed: true });
        }
      }
      throw error;
    }

    await prisma.notification.create({
      data: {
        email: 'admin',
        role: 'admin',
        type: 'inquiry_received',
        title: '新询价单',
        content: `新询价单 ${id}，客户：${name}（${institution || email}）`,
        linkUrl: '/admin/inquiries',
        metadata: JSON.stringify({ inquiryId: id }),
      },
    });

    sendAdminOperationalEmail({
      subject: 'LIBEREAL · 新询价单',
      message: `新询价单 ${id}（${itemsArray.length} 项），请登录管理后台查看详情。`,
      path: '/admin/inquiries',
      trace: {
        eventType: 'admin.inquiry_created',
        targetType: 'Inquiry',
        targetId: id,
        metadata: { itemsCount: itemsArray.length },
      },
    });

    console.log(
      JSON.stringify({
        event: 'inquiry_created',
        id,
        status: initialStatus,
        itemsCount: itemsArray.length,
      }),
    );

    return NextResponse.json({ success: true, id, message: 'Inquiry received', status: initialStatus });
  } catch (err) {
    if (err instanceof CustomerUnavailableProductError) {
      return NextResponse.json(
        {
          error: err.isHazardous ? err.customerMessage : `${err.customerMessage}，无法提交询价。`,
          catalogNumber: err.catalogNumber,
          ...(err.isHazardous ? { code: 'HAZARDOUS_PRODUCT_UNAVAILABLE' } : {}),
        },
        { status: 400 },
      );
    }
    if (err instanceof Error && err.message === AMBIGUOUS_PRODUCT_CATALOG_NUMBER) {
      return NextResponse.json({ error: '部分商品需要确认品牌后再提交询价。' }, { status: 400 });
    }
    if (err instanceof Error && ['PRODUCT_VARIANT_NOT_FOUND', 'PRODUCT_VARIANT_MISMATCH', 'PRODUCT_CATALOG_MISMATCH', 'PRODUCT_BRAND_MISMATCH'].includes(err.message)) {
      return NextResponse.json({ error: '部分商品或规格已变更，请重新选择后再提交询价。' }, { status: 400 });
    }
    reportError(err, { tags: { route: 'inquiry' } });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
