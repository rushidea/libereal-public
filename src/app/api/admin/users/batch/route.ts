import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { parseAdminUserDeleteIds, ADMIN_USER_DELETE_ERRORS } from '@/data/admin-user-delete';
import { prisma } from '@/lib/prisma';
import { TIERS } from '@/lib/discount';
import { isAdminEmail } from '@/lib/auth-helpers';
import { checkPermission, mutationToken, verifyMutation, leaderBlock, revokeSessions, templateChanges, recordManualTier } from '@/lib/admin-user-mutations';
import { settleInvitationRewardIfEligible } from '@/lib/invitation-service';

const messages = {
  approve: '账号审核通过', reject: '账号审核未通过', freeze: '账户已冻结', unfreeze: '账户冻结已解除',
  deactivate: '账户已停用', reactivate: '账户已重新启用', assign_template: '账户价格模板已更新',
  clear_template: '账户价格模板已清除', setTier: '账户等级已调整',
};
type Action = keyof typeof messages;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const token = mutationToken(req, body ?? {});
  if (!body || typeof body.action !== 'string' || !Object.hasOwn(messages, body.action)) {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }
  const action: Action = body.action;
  const parsed = parseAdminUserDeleteIds(body?.userIds ?? body?.ids);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { ids } = parsed;
  const templateId = body.sourceTemplateId ?? body.templateId;
  const reason = body.deactivatedReason ?? body.reason;
  if ((action === 'assign_template' && (typeof templateId !== 'string' || !templateId.trim())) ||
      (action === 'setTier' && !TIERS.some(t => t.name === body.tier)) ||
      (reason != null && typeof reason !== 'string')) {
    return NextResponse.json({ error: '无效参数' }, { status: 400 });
  }
  const permission = ['assign_template', 'clear_template', 'setTier'].includes(action)
    ? 'pricing.write' as const
    : 'customers.write' as const;
  const admin = await checkPermission(permission, token);
  if (admin instanceof NextResponse) return admin;
  const denied = await verifyMutation(admin, token, true);
  if (denied) return denied;
  return prisma.$transaction(async tx => {
    const targets = await tx.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, email: true, role: true, isFrozen: true, points: true, deactivatedAt: true,
        approvalStatus: true, isNewUser: true, registrationStage: true, kycStatus: true, sourceTemplateId: true, tier: true, tierBelowSince: true,
      },
    });
    if (targets.length !== ids.length) return NextResponse.json({ error: ADMIN_USER_DELETE_ERRORS.missing }, { status: 404 });
    if (targets.some(u => u.role === 'admin' || isAdminEmail(u.email))) {
      return NextResponse.json({ error: action === 'deactivate' ? ADMIN_USER_DELETE_ERRORS.admin : '不能批量修改管理员账户' }, { status: 403 });
    }
    if (action === 'approve' && targets.some(u => u.registrationStage === 'email_verified')) {
      return NextResponse.json(
        {
          error: '所选用户中包含尚未完成手机号与机构资料填写的账号，暂不可批量审核通过',
          code: 'PROFILE_INCOMPLETE_APPROVAL_BLOCKED',
        },
        { status: 409 },
      );
    }
    if (action === 'approve' && targets.some(u => u.kycStatus === 'pending')) {
      return NextResponse.json(
        {
          error: '所选用户中包含待审核身份认证照片的账号，请先在详情抽屉核验照片后再通过',
          code: 'KYC_REVIEW_REQUIRED',
        },
        { status: 409 },
      );
    }
    const now = new Date();
    let data: Prisma.UserUpdateManyMutationInput;
    switch (action) {
      case 'approve': case 'reject':
        data = { approvalStatus: action === 'approve' ? 'approved' : 'rejected', isNewUser: false };
        break;
      case 'freeze': case 'unfreeze':
        data = { isFrozen: action === 'freeze' };
        break;
      case 'deactivate': {
        if (ids.includes(admin.id)) return NextResponse.json({ error: ADMIN_USER_DELETE_ERRORS.self }, { status: 403 });
        const blocked = await leaderBlock(tx, ids);
        if (blocked) return blocked;
        data = { deactivatedAt: now, deactivatedReason: reason?.trim() || null };
        break;
      }
      case 'reactivate':
        data = { deactivatedAt: null, deactivatedReason: null };
        break;
      case 'setTier':
        data = { tier: body.tier, tierBelowSince: null };
        await recordManualTier(tx, targets, body.tier, admin.id, now);
        break;
      case 'assign_template': case 'clear_template': {
        const changes = await templateChanges(tx, action === 'assign_template' ? templateId : null);
        if (!changes) return NextResponse.json({ error: '模板不存在' }, { status: 404 });
        data = changes;
        break;
      }
    }
    const changed = targets.filter(u => {
      if (action === 'deactivate') return !u.deactivatedAt;
      if (action === 'reactivate') return !!u.deactivatedAt;
      if (action === 'setTier') return u.tier !== body.tier;
      if (action === 'approve' || action === 'reject') return u.isNewUser || u.approvalStatus !== data.approvalStatus;
      if (action === 'freeze' || action === 'unfreeze') return u.isFrozen !== data.isFrozen;
      return action === 'assign_template' || u.sourceTemplateId !== null;
    });
    if (changed.length) {
      const changedIds = changed.map(u => u.id);
      if (action === 'deactivate') await revokeSessions(tx, changedIds, now);
      await tx.user.updateMany({ where: { id: { in: changedIds } }, data });
      const deactivating = action === 'deactivate';
      await tx.auditLog.createMany({ data: changed.map(target => ({
        actorId: admin.id, actorEmail: admin.email, resource: 'customers', targetType: 'User', targetId: target.id,
        action: deactivating ? 'customer.deactivated' : 'customer.' + action,
        beforeData: JSON.stringify(target),
        afterData: JSON.stringify({ ...target, ...data, discountRate: undefined, brandDiscounts: undefined, hardDeleted: false }),
        reason: reason?.trim() || (deactivating ? '后台停用用户，保留积分流水、授信和订单' : messages[action]),
        metadata: JSON.stringify({ hardDelete: false }),
      })) });
      await tx.notification.createMany({ data: changed.map(u => ({
        userId: u.id, email: u.email, role: 'customer', type: 'account_status_changed',
        title: messages[action], content: messages[action], linkUrl: '/account',
      })) });
      if (action === 'approve') {
        for (const target of changed) {
          await settleInvitationRewardIfEligible(tx, target.id, now, { id: admin.id, email: admin.email });
        }
      }
    }
    return NextResponse.json({ success: true, ...(action === 'deactivate' ? { deactivated: changed.length } : { updated: changed.length }) });
  });
}
