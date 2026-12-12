import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import type { AdminPermissionKey } from './admin-permissions';
import { requireAdmin, requireAdminStepUp, type SessionUser } from './session';
import { consumeSecurityStepUpGrant } from './security/security-step-up';
import { isMfaAdminRequired } from './security/mfa-config';
import { alignBrandDiscountsPayload } from './discount-brand-align';
import { spend24mByUser, tierWindowStart } from './customer-credit';
import { TIERS } from './discount';
import { ADMIN_USER_DELETE_ERRORS } from '@/data/admin-user-delete';
import { revokeSessionsForUsers } from './security/security-session-service';

export function mutationToken(req: Request, body: { stepUpToken?: unknown }) {
  return (typeof body.stepUpToken === 'string' && body.stepUpToken.trim()) || req.headers.get('x-step-up-token')?.trim() || undefined;
}

export function checkPermission(permission: AdminPermissionKey, token?: string) {
  return token ? requireAdmin(permission, { token, action: 'admin_sensitive' }) : requireAdmin(permission);
}

// Check every required permission against the same grant, then consume it exactly once.
export async function verifyMutation(admin: SessionUser, token?: string, requireRecent = false) {
  if (token) {
    if (!admin.sessionId || !await consumeSecurityStepUpGrant(token, {
      userId: admin.id, sessionId: admin.sessionId, action: 'admin_sensitive',
    })) return NextResponse.json({ error: '安全验证已失效，请重新验证' }, { status: 403 });
  } else if (requireRecent && isMfaAdminRequired()) {
    const result = await requireAdminStepUp(admin);
    if (result instanceof NextResponse) return result;
  }
}

type Tx = Prisma.TransactionClient;

export async function leaderBlock(tx: Tx, ids: string[]) {
  const leader = await tx.organization.findFirst({
    where: { ownerUserId: { in: ids }, status: { in: ['active', 'pending_reapproval'] } },
    select: { id: true },
  });
  if (leader) return NextResponse.json({
    error: ADMIN_USER_DELETE_ERRORS.owner, code: 'ORGANIZATION_LEADER_DEACTIVATION_BLOCKED',
  }, { status: 409 });
}

export function promotionBlocked(account: { isFrozen: boolean; isBlacklisted: boolean; deactivatedAt: Date | null }) {
  if (account.isFrozen || account.isBlacklisted || account.deactivatedAt) {
    return NextResponse.json({ error: '冻结、停用或受限账户不能设为管理员，管理员状态请通过权限管理页面操作' }, { status: 403 });
  }
}

export async function revokeSessions(tx: Tx, ids: string[], now: Date) {
  return revokeSessionsForUsers(tx, ids, now);
}

export async function templateChanges(tx: Tx, id: string | null) {
  if (id === null) return { sourceTemplateId: null, brandDiscounts: null, discountRate: null };
  const template = await tx.discountTemplate.findUnique({
    where: { id }, select: { discountRate: true, brandDiscounts: true },
  });
  if (!template) return null;
  const { serialized } = await alignBrandDiscountsPayload(tx, template.brandDiscounts);
  return { sourceTemplateId: id, discountRate: template.discountRate, brandDiscounts: serialized ?? '{}' };
}

export async function recordManualTier(
  tx: Tx, users: { id: string; tier: string }[], tier: string, actorId: string, now: Date,
) {
  const changed = users.filter(user => user.tier !== tier);
  if (!changed.length) return;
  const ids = changed.map(user => user.id);
  const spend = await spend24mByUser(tx, ids, now);
  await tx.userTierHistory.createMany({ data: changed.map(user => ({
    userId: user.id, fromTier: user.tier, toTier: tier, actorId, reason: 'manual_admin',
    rollingSpend: spend.get(user.id) ?? 0, calculationFrom: tierWindowStart(now), calculationTo: now,
  })) });
  const policy = TIERS.find(item => item.name === tier);
  if (policy) await tx.creditAccount.updateMany({
    where: { userId: { in: ids } }, data: { baseLimit: policy.creditLimit },
  });
}
