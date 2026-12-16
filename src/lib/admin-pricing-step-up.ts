import type { PricingAdjustmentBatch } from '@prisma/client';
import { getEphemeralStore } from './ephemeral-store';
import { getAdminMfaPolicy } from './security/admin-mfa-policy';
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

export class PricingMfaRequired extends Error {}

export type PricingAuthorization = 'not-required' | 'verified' | { continuation: string };

export const batchAuthKey = (id: string) => 'pricing-batch-auth:' + id;

export function batchBinding(actor: PricingActor, batch: PricingAdjustmentBatch) {
  const { planId, selectionHash, chunkSize, reason, changesCost } = batch;
  return JSON.stringify({ userId: actor.id, sessionId: actor.sessionId, planId, selectionHash, chunkSize, reason, changesCost });
}

// Only apply can provide a continuation key. Rollback always needs its own grant.
export async function authorizePricingMutation(
  admin: PricingActor, token: string, continuationId?: string,
): Promise<PricingAuthorization> {
  const mustStepUp = isMfaAdminRequired()
    || isMfaPhase1Enabled()
    || await requiresAdminMfaForPermission('pricing.write');
  if (!mustStepUp) return 'not-required';
  if (!admin.sessionId) throw new PricingMfaRequired();

  if (token) {
    // Atomic consumption also checks current authenticator enrollment.
    if (await consumeSecurityStepUpGrant(token.trim(), {
      userId: admin.id, sessionId: admin.sessionId, action: 'admin_sensitive',
    })) return 'verified';
  } else if (continuationId) {
    const continuation = await getEphemeralStore().get(batchAuthKey(continuationId));
    if (continuation && (await getAdminMfaPolicy(admin.id, admin.email, true)).satisfied) {
      // The transaction must match this against the actual frozen batch before any write.
      return { continuation };
    }
  }
  throw new PricingMfaRequired();
}

export function requireAdminPricingRead(): Promise<PricingActor | NextResponse> {
  return requirePricingAccess(false);
}

export async function requireAdminPricingMutation(token?: string): Promise<PricingActor | NextResponse> {
  const actor = await requirePricingAccess(true);
  if (actor instanceof NextResponse) return actor;
  try {
    await authorizePricingMutation(actor, token?.trim() ?? '');
    return actor;
  } catch (error) {
    if (error instanceof PricingMfaRequired) {
      return NextResponse.json({ error: 'Admin MFA required' }, { status: 403 });
    }
    throw error;
  }
}
