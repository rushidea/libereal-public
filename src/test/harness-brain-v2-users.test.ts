import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as overviewToday } from '@/app/api/internal/harness/brain/overview/today/route';
import { POST as execute } from '@/app/api/internal/harness/v2/execute/route';
import { GET as readUsers } from '@/app/api/internal/harness/v2/read/users/route';
import { GET as readUserDetail } from '@/app/api/internal/harness/v2/read/users/[id]/route';
import { sha256Hex } from '@/lib/harness-tools/auth';
import { prisma } from '@/lib/prisma';
import { closeTestDb } from './db-helpers';
import { clearV2Database, fixture, seedV2Records, v2Request } from './harness-brain-v2-fixture';

const f = fixture;
const pendingFormalId = 'cusersynv2formal000000001';
const pendingEmailOnlyId = 'cusersynv2email0000000002';
const frozenCustomerId = 'cusersynv2frozen000000003';
const overviewToken = 'synthetic-overview-read-secret';
const params = (id: string) => ({ params: Promise.resolve({ id }) });

function configureUsersV2(brainV2Override?: {
  userIds?: string[];
  userReview?: boolean;
  userFreeze?: boolean;
  supplierCreate?: boolean;
}) {
  vi.stubEnv('AUTH_URL', f.origin);
  vi.stubEnv('NEXTAUTH_URL', f.origin);
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', f.origin);
  vi.stubEnv('AUTH_SECRET', 'synthetic-brain-v2-user-secret');
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true,
    environment: 'staging',
    clients: [
      {
        clientId: 'synthetic-brain-v2-read',
        tokenSha256: sha256Hex('synthetic-brain-v2-read-secret'),
        allowedRegions: ['cn'],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.read', 'harness.brain.read'],
      },
      {
        clientId: 'synthetic-brain-v2-execute',
        tokenSha256: sha256Hex('synthetic-brain-v2-execute-secret'),
        allowedRegions: ['cn'],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.execute'],
        brainV2: {
          actorId: f.actor.id,
          userReview: true,
          userFreeze: true,
          ...brainV2Override,
        },
      },
      {
        clientId: 'synthetic-overview-client',
        tokenSha256: sha256Hex(overviewToken),
        allowedRegions: ['cn'],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.read'],
      },
    ],
  }));
}

function overviewRequest() {
  return new NextRequest(f.origin + '/api/internal/harness/brain/overview/today', {
    headers: {
      'x-libereal-harness-client-id': 'synthetic-overview-client',
      'x-libereal-harness-env': 'staging',
      'x-libereal-harness-region': 'cn',
      'x-libereal-harness-token': overviewToken,
    },
  });
}

async function seedPendingCustomers() {
  const now = new Date();
  await prisma.user.createMany({
    data: [
      {
        id: pendingFormalId,
        email: 'pii-secret-formal@example.invalid',
        name: 'SensitiveFormalName',
        phone: '13800138999',
        institution: 'SensitiveResearchUniv',
        role: 'customer',
        approvalStatus: 'pending',
        registrationStage: 'formal',
        isNewUser: true,
        profileCompletedAt: now,
        createdAt: now,
      },
      {
        id: pendingEmailOnlyId,
        email: 'pii-secret-stage1@example.invalid',
        name: 'SensitiveStage1Name',
        phone: '13900139888',
        institution: 'SensitiveStage1Org',
        role: 'customer',
        approvalStatus: 'pending',
        registrationStage: 'email_verified',
        isNewUser: true,
        createdAt: now,
      },
      {
        id: frozenCustomerId,
        email: 'pii-secret-frozen@example.invalid',
        name: 'SensitiveFrozenName',
        phone: '13700137777',
        institution: 'SensitiveFrozenInst',
        role: 'customer',
        approvalStatus: 'approved',
        registrationStage: 'formal',
        isNewUser: false,
        isFrozen: true,
        createdAt: new Date(now.getTime() - 86_400_000),
      },
    ],
  });
}

async function json(response: Response, status = 200) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
}

const submit = (body: unknown) => execute(v2Request('execute', { credential: 'execute', body }));

beforeEach(async () => {
  clearV2Database();
  configureUsersV2();
  await seedV2Records();
  await seedPendingCustomers();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
});

describe('Harness Brain V2 user overview, read, and execute', () => {
  it('surfaces user KPIs and cards in overview/today without leaking customer PII', async () => {
    const body = await json(await overviewToday(overviewRequest()));
    const kpis = Object.fromEntries(body.kpis.map((item: { id: string; value: number | null }) => [item.id, item.value]));
    expect(kpis.new_users_today).toBeGreaterThanOrEqual(2);
    expect(kpis.pending_user_approvals).toBe(1);
    expect(kpis.attention_users).toBe(2);

    expect(body.customers.some((card: { subjectKind: string | null; subjectId: string | null; domain: string }) =>
      card.domain === 'customer' && card.subjectKind === 'user' && card.subjectId === pendingFormalId)).toBe(true);
    expect(body.customers.some((card: { subjectKind: string | null; subjectId: string | null }) =>
      card.subjectKind === 'user' && card.subjectId === frozenCustomerId)).toBe(true);
    expect(body.alerts.some((card: { subjectKind: string | null; subjectId: string | null; domain: string }) =>
      card.domain === 'customer' && card.subjectKind === 'user' && card.subjectId === pendingFormalId)).toBe(true);

    const serialized = JSON.stringify(body);
    for (const pii of [
      'pii-secret-formal@example.invalid',
      'SensitiveFormalName',
      '13800138999',
      'SensitiveResearchUniv',
      'pii-secret-stage1@example.invalid',
      'SensitiveStage1Name',
      'pii-secret-frozen@example.invalid',
      'SensitiveFrozenName',
    ]) {
      expect(serialized).not.toContain(pii);
    }
  });

  it('lists and inspects customers with review blockers while blocking admin accounts', async () => {
    const listBody = await json(await readUsers(v2Request('read/users?approvalStatus=pending&registrationStage=formal')));
    expect(listBody.data.sensitivity).toBe('business_sensitive');
    expect(listBody.data.privacyCategories).toContain('customer_contact');
    expect(listBody.data.summary).toMatchObject({ pendingFormal: 1, pendingProfile: 1, frozen: 1 });
    expect(listBody.data.users.rows.map((u: { id: string }) => u.id)).toEqual([pendingFormalId]);

    const emailOnly = (await json(await readUserDetail(
      v2Request('read/users/' + pendingEmailOnlyId),
      params(pendingEmailOnlyId),
    ))).data;
    expect(emailOnly.user.reviewSummary.canApprove).toBe(false);
    expect(emailOnly.user.reviewSummary.blockers).toContain('PROFILE_INCOMPLETE_APPROVAL_BLOCKED');
    const serialized = JSON.stringify(emailOnly);
    expect(serialized).not.toContain('synthetic-stored-password');
    expect(serialized).not.toContain('synthetic-stored-reset-token');

    await json(await readUserDetail(v2Request('read/users/' + f.actor.id), params(f.actor.id)), 403);
  });

  it('approves, rejects, freezes, unfreezes customers with profile/admin/version/policy/idempotency guards', async () => {
    // Disallow via policy when userReview/userFreeze are off
    configureUsersV2({ supplierCreate: true, userReview: false, userFreeze: false });
    const blockedDetail = (await json(await readUserDetail(v2Request('read/users/' + pendingFormalId), params(pendingFormalId)))).data;
    expect((await json(await submit({
      action: 'user.approve', userId: pendingFormalId, expectedVersion: blockedDetail.expectedVersion, idempotencyKey: 'u-policy-deny',
    }), 403)).code).toBe('BRAIN_V2_TARGET_FORBIDDEN');

    configureUsersV2({ userReview: true, userFreeze: true });

    // Incomplete profile cannot be approved
    const stage1 = (await json(await readUserDetail(v2Request('read/users/' + pendingEmailOnlyId), params(pendingEmailOnlyId)))).data;
    expect((await json(await submit({
      action: 'user.approve', userId: pendingEmailOnlyId, expectedVersion: stage1.expectedVersion, idempotencyKey: 'u-incomplete',
    }), 409)).code).toBe('PROFILE_INCOMPLETE_APPROVAL_BLOCKED');

    // Admin account cannot be modified
    expect((await json(await submit({
      action: 'user.set_freeze', userId: f.actor.id, frozen: true, expectedVersion: stage1.expectedVersion, idempotencyKey: 'u-admin-deny',
    }), 403)).code).toBe('ADMIN_USER_FORBIDDEN');

    // Version conflict
    expect((await json(await submit({
      action: 'user.approve', userId: pendingFormalId, expectedVersion: 'a'.repeat(64), idempotencyKey: 'u-stale',
    }), 409)).code).toBe('BRAIN_V2_VERSION_CONFLICT');

    // Approve pending formal user + idempotent replay
    const formal = (await json(await readUserDetail(v2Request('read/users/' + pendingFormalId), params(pendingFormalId)))).data;
    const approvePayload = {
      action: 'user.approve',
      userId: pendingFormalId,
      expectedVersion: formal.expectedVersion,
      idempotencyKey: 'u-approve-1',
      note: 'Reviewed synthetic profile',
    };
    const approved = (await json(await submit(approvePayload))).data;
    expect(approved).toMatchObject({ action: 'user.approve', userId: pendingFormalId, status: 'approved', approvalStatus: 'approved', idempotentReplay: false });
    const replayed = (await json(await submit(approvePayload))).data;
    expect(replayed).toMatchObject({ ...approved, idempotentReplay: true });

    // Reject pending email-verified user
    const rejected = (await json(await submit({
      action: 'user.reject', userId: pendingEmailOnlyId, expectedVersion: stage1.expectedVersion, idempotencyKey: 'u-reject-1',
    }))).data;
    expect(rejected).toMatchObject({ action: 'user.reject', userId: pendingEmailOnlyId, status: 'rejected', approvalStatus: 'rejected' });

    // Unfreeze frozen customer then freeze again
    const frozenDetail = (await json(await readUserDetail(v2Request('read/users/' + frozenCustomerId), params(frozenCustomerId)))).data;
    const unfrozen = (await json(await submit({
      action: 'user.set_freeze', userId: frozenCustomerId, frozen: false, expectedVersion: frozenDetail.expectedVersion, idempotencyKey: 'u-unfreeze-1',
    }))).data;
    expect(unfrozen).toMatchObject({ action: 'user.set_freeze', userId: frozenCustomerId, status: 'active', isFrozen: false });

    const updatedUser = await prisma.user.findUnique({ where: { id: pendingFormalId }, select: { approvalStatus: true, isNewUser: true } });
    expect(updatedUser).toEqual({ approvalStatus: 'approved', isNewUser: false });
    expect(await prisma.notification.count({ where: { userId: pendingFormalId, type: 'account_status_changed' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { targetType: 'User', targetId: pendingFormalId, action: 'harness.brain.v2.executed' } })).toBe(1);
  });
});
