import { NextResponse } from 'next/server';
import { requiresAdminMfaForPermission } from '@/lib/admin-mfa-settings';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { getAdminPermissions, requireAdmin, type SessionUser } from '@/lib/session';
import { isMfaAdminRequired, isMfaPhase1Enabled } from '@/lib/security/mfa-config';
import { consumeSecurityStepUpGrant } from '@/lib/security/security-step-up';

export type PricingActor = SessionUser & {
  canReadCostPrice: boolean;
  canEditCostPrice: boolean;
};

export async function requirePricingAccess(write = false): Promise<PricingActor | NextResponse> {
  const admin = await requireAdmin(undefined, { skipStepUp: true });
  if (admin instanceof NextResponse) return admin;
  const permissions = await getAdminPermissions(admin);
  const canWrite = permissions.includes('pricing.write');
  if (!canWrite && (write || !permissions.includes('pricing.read'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const canReadCostPrice = canReadProductCostPrice(permissions);
  return { ...admin, canReadCostPrice, canEditCostPrice: canWrite && canReadCostPrice };
}

// Called only after checking write permission, against the same authenticated session.
export async function pricingStepUpFailure(admin: PricingActor, stepUpToken?: string) {
  const mustStepUp = isMfaAdminRequired()
    || isMfaPhase1Enabled()
    || await requiresAdminMfaForPermission('pricing.write');
  if (!mustStepUp) return null;

  const token = stepUpToken?.trim() || '';
  if (!token || !admin.sessionId || !(await consumeSecurityStepUpGrant(
    token,
    { userId: admin.id, sessionId: admin.sessionId, action: 'admin_sensitive' },
  ))) {
    return NextResponse.json({ error: 'Admin MFA required' }, { status: 403 });
  }

  return null;
}
