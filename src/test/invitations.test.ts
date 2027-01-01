// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rateLimitAsync: vi.fn(),
  consumeRegistrationEmailCode: vi.fn(),
  checkPermission: vi.fn(),
  mutationToken: vi.fn(() => 'mock-mfa-token'),
  verifyMutation: vi.fn(),
  getRequiredLegalConsent: vi.fn(),
  validateAcceptedLegalIds: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/rateLimit', () => ({ rateLimitAsync: mocks.rateLimitAsync }));
vi.mock('@/lib/email-verification', () => ({ consumeRegistrationEmailCode: mocks.consumeRegistrationEmailCode }));
vi.mock('@/lib/admin-user-mutations', () => ({
  checkPermission: mocks.checkPermission,
  mutationToken: mocks.mutationToken,
  verifyMutation: mocks.verifyMutation,
}));
vi.mock('@/lib/legal-documents', () => ({
  getRequiredLegalConsent: mocks.getRequiredLegalConsent,
  validateAcceptedLegalIds: mocks.validateAcceptedLegalIds,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  }),
}));

import { GET as listInvitationsGET, POST as createInvitationPOST } from '@/app/api/account/invitations/route';
import { DELETE as revokeInvitationDELETE } from '@/app/api/account/invitations/[id]/route';
import { GET as lookupInvitationGET } from '@/app/api/invitations/[token]/route';
import { POST as registerPOST } from '@/app/api/auth/register/route';
import { POST as submitKycPOST } from '@/app/api/kyc/submit/route';
import { POST as reviewKycPOST } from '@/app/api/admin/users/[id]/kyc/review/route';
import { prisma } from '@/lib/prisma';
import { settleInvitationRewardIfEligible } from '@/lib/invitation-service';

async function makePhotoFile() {
  const buf = await sharp({
    create: { width: 480, height: 320, channels: 4, background: { r: 240, g: 245, b: 242, alpha: 1 } },
  })
    .png()
    .toBuffer();
  return new File([new Uint8Array(buf)], 'card.png', { type: 'image/png' });
}

describe('Member invitation registration & 2,000 green points reward flow', () => {
  let tempDir = '';

  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(async () => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedUser(db, { id: 'usr_inviter', email: 'inviter@lab.edu.cn', name: '李教授' });
    db.prepare('UPDATE User SET registrationStage = ?, approvalStatus = ?, institutionName = ?, institutionType = ?, piLab = ?, rebate_points = 100 WHERE id = ?')
      .run('formal', 'approved', '示例大学', '高校', '李实验室', 'usr_inviter');

    tempDir = await mkdtemp(path.join(os.tmpdir(), 'libereal-invite-test-'));
    vi.stubEnv('KYC_PRIVATE_STORAGE_DIR', tempDir);
    vi.stubEnv('KYC_ENCRYPTION_KEY', 'synthetic-invite-test-key');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '1x0000000000000000000000000000000AA');

    mocks.auth.mockResolvedValue({ user: { id: 'usr_inviter', email: 'inviter@lab.edu.cn', role: 'customer' } });
    mocks.rateLimitAsync.mockResolvedValue({ allowed: true, remaining: 10, resetIn: 60000 });
    mocks.consumeRegistrationEmailCode.mockResolvedValue(true);
    mocks.checkPermission.mockResolvedValue({ id: 'admin_test_id', email: 'admin@test.com', role: 'admin' });
    mocks.verifyMutation.mockResolvedValue(null);
    mocks.getRequiredLegalConsent.mockResolvedValue({ requiredIds: ['terms'], snapshot: [] });
    mocks.validateAcceptedLegalIds.mockReturnValue({ ok: true });
  });

  afterEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects unapproved users from creating invitations and rejects self/existing emails', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'usr_pending', email: 'pending@lab.edu.cn', name: '待审用户' });
    db.prepare('UPDATE User SET approvalStatus = ? WHERE id = ?').run('pending', 'usr_pending');
    mocks.auth.mockResolvedValueOnce({ user: { id: 'usr_pending', email: 'pending@lab.edu.cn', role: 'customer' } });
    const getRes = await listInvitationsGET();
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).eligible).toBe(false);

    mocks.auth.mockResolvedValueOnce({ user: { id: 'usr_pending', email: 'pending@lab.edu.cn', role: 'customer' } });
    const deniedCreate = await createInvitationPOST(new NextRequest('http://localhost/api/account/invitations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteeName: '新同学' }),
    }));
    expect(deniedCreate.status).toBe(403);

    const selfRes = await createInvitationPOST(new NextRequest('http://localhost/api/account/invitations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteeName: '自己', inviteeEmail: 'inviter@lab.edu.cn' }),
    }));
    expect(selfRes.status).toBe(400);

    const existsRes = await createInvitationPOST(new NextRequest('http://localhost/api/account/invitations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteeName: '老用户', inviteeEmail: 'pending@lab.edu.cn' }),
    }));
    expect(existsRes.status).toBe(409);
  });

  it('creates, looks up (masked inviter), claims atomically on register, and rewards both users 2,000 green points idempotently', async () => {
    const createRes = await createInvitationPOST(new NextRequest('http://localhost/api/account/invitations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteeName: '王博士',
        inviteeEmail: 'wang@lab.edu.cn',
        inviteePhone: '13900008888',
        inviteeIdentity: '博士研究生',
        institutionType: '高校',
        institutionName: '示例大学',
        institutionUnit: '生命科学学院',
        piLab: '李实验室',
      }),
    }));
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const token = created.invitation.token as string;
    const invId = created.invitation.id as string;
    expect(token).toBeTruthy();

    // Public lookup masks inviter name and provides prefill
    const lookupRes = await lookupInvitationGET(
      new NextRequest(`http://localhost/api/invitations/${encodeURIComponent(token)}`),
      { params: Promise.resolve({ token }) },
    );
    expect(lookupRes.status).toBe(200);
    const lookupJson = await lookupRes.json();
    expect(lookupJson.valid).toBe(true);
    expect(lookupJson.inviterDisplayName).toBe('李*授');
    expect(lookupJson.prefill).toMatchObject({
      name: '王博士',
      email: 'wang@lab.edu.cn',
      phone: '13900008888',
      identity: '博士研究生',
      institutionName: '示例大学',
    });

    // Stage-1 register claims token atomically
    const prevNodeEnv = process.env.NODE_ENV;
    vi.stubEnv('NODE_ENV', 'test');
    const regRes = await registerPOST(new NextRequest('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '王博士',
        email: 'wang@lab.edu.cn',
        emailCode: '123456',
        password: 'StrongPassword123!',
        inviteToken: token,
        acceptedLegalIds: ['terms'],
      }),
    }));
    vi.stubEnv('NODE_ENV', prevNodeEnv);
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json();
    const inviteeId = regJson.id as string;

    // Token cannot be reused or revoked
    const reuseRes = await lookupInvitationGET(
      new NextRequest(`http://localhost/api/invitations/${encodeURIComponent(token)}`),
      { params: Promise.resolve({ token }) },
    );
    expect(reuseRes.status).toBe(410);

    const revokeRes = await revokeInvitationDELETE(
      new NextRequest(`http://localhost/api/account/invitations/${invId}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: invId }) },
    );
    expect(revokeRes.status).toBe(409);

    // Move invitee to formal (simulating stage-2 completion without KYC)
    const db = getTestDb();
    db.prepare('UPDATE User SET registrationStage = ? WHERE id = ?').run('formal', inviteeId);

    // Invitee submits KYC later
    mocks.auth.mockResolvedValue({ user: { id: inviteeId, email: 'wang@lab.edu.cn', role: 'customer' } });
    const form = new FormData();
    form.append('docType', 'student_id');
    form.append('consentAccepted', 'true');
    form.append('photo', await makePhotoFile());
    const kycRes = await submitKycPOST(new NextRequest('http://localhost/api/kyc/submit', { method: 'POST', body: form }));
    expect(kycRes.status).toBe(201);

    // Admin approves KYC + account together -> triggers 2,000 + 2,000 green points!
    const reviewRes = await reviewKycPOST(
      new NextRequest(`http://localhost/api/admin/users/${inviteeId}/kyc/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', approveAccount: true }),
      }),
      { params: Promise.resolve({ id: inviteeId }) },
    );
    expect(reviewRes.status).toBe(200);
    const reviewJson = await reviewRes.json();
    expect(reviewJson.accountApproved).toBe(true);
    expect(reviewJson.invitationRewarded).toBe(true);
    expect(reviewJson.rewardPoints).toBe(2000);

    // Repeated/concurrent call is strictly idempotent
    const secondCall = await prisma.$transaction((tx) =>
      settleInvitationRewardIfEligible(tx, inviteeId, new Date(), { id: 'admin_test_id', email: 'admin@test.com' }),
    );
    expect(secondCall.rewarded).toBe(false);

    const inviter = db.prepare('SELECT rebate_points FROM User WHERE id = ?').get('usr_inviter') as { rebate_points: number };
    const invitee = db.prepare('SELECT rebate_points FROM User WHERE id = ?').get(inviteeId) as { rebate_points: number };
    expect(inviter.rebate_points).toBe(2100);
    expect(invitee.rebate_points).toBe(2000);

    const logs = db.prepare("SELECT userId, delta, type, wallet_type FROM PointsLog WHERE type = 'invitation_reward'").all() as Array<{
      userId: string;
      delta: number;
      type: string;
      wallet_type: string;
    }>;
    expect(logs).toHaveLength(2);
    expect(logs.every((l) => l.delta === 2000 && l.wallet_type === 'rebate_points')).toBe(true);

    const invRow = db.prepare('SELECT status, rewardedAt FROM UserInvitation WHERE id = ?').get(invId) as { status: string; rewardedAt: string | null };
    expect(invRow.status).toBe('rewarded');
    expect(invRow.rewardedAt).toBeTruthy();

    const rewardNotifs = db.prepare("SELECT email FROM Notification WHERE type = 'points_reward'").all() as Array<{ email: string }>;
    expect(rewardNotifs.map((n) => n.email).sort()).toEqual(['inviter@lab.edu.cn', 'wang@lab.edu.cn']);
  });
});
