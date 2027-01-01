// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rateLimitAsync: vi.fn(),
  checkPermission: vi.fn(),
  mutationToken: vi.fn(() => 'mock-mfa-token'),
  verifyMutation: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/rateLimit', () => ({ rateLimitAsync: mocks.rateLimitAsync }));
vi.mock('@/lib/admin-user-mutations', () => ({
  checkPermission: mocks.checkPermission,
  mutationToken: mocks.mutationToken,
  verifyMutation: mocks.verifyMutation,
}));

import { POST as submitPOST } from '@/app/api/kyc/submit/route';
import { GET as statusGET } from '@/app/api/kyc/status/route';
import { POST as sessionPOST } from '@/app/api/kyc/capture-session/route';
import { GET as verifyGET } from '@/app/api/kyc/capture-session/verify/route';
import { POST as mobileUploadPOST } from '@/app/api/kyc/capture-session/upload/route';
import { GET as sessionStatusGET } from '@/app/api/kyc/capture-session/[id]/route';
import { POST as reviewPOST } from '@/app/api/admin/users/[id]/kyc/review/route';

async function makeSyntheticPhotoFile(name = 'kyc.png') {
  const buf = await sharp({
    create: { width: 480, height: 320, channels: 4, background: { r: 240, g: 245, b: 242, alpha: 1 } },
  })
    .png()
    .toBuffer();
  return new File([new Uint8Array(buf)], name, { type: 'image/png' });
}

describe('KYC routes (submit, mobile handoff, admin review)', () => {
  let tempDir = '';

  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(async () => {
    clearAllTables(getTestDb());
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'libereal-kyc-routes-'));
    vi.stubEnv('KYC_PRIVATE_STORAGE_DIR', tempDir);
    vi.stubEnv('KYC_ENCRYPTION_KEY', 'synthetic-route-test-key');

    seedUser(getTestDb(), { id: 'usr_kyc', email: 'kyc@example.test', name: '张研究员' });
    mocks.auth.mockResolvedValue({ user: { id: 'usr_kyc', email: 'kyc@example.test', role: 'customer' } });
    mocks.rateLimitAsync.mockResolvedValue({ allowed: true, remaining: 5, resetIn: 60000 });
    mocks.checkPermission.mockResolvedValue({ id: 'adm_1', email: 'admin@example.test', role: 'admin' });
    mocks.verifyMutation.mockResolvedValue(null);
  });

  afterEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects KYC submission without separate consent', async () => {
    const form = new FormData();
    form.append('docType', 'student_id');
    form.append('consentAccepted', 'false');
    form.append('photo', await makeSyntheticPhotoFile());

    const res = await submitPOST(new NextRequest('http://localhost/api/kyc/submit', { method: 'POST', body: form }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/勾选并同意/);
  });

  it('stores live camera submission, updates status to pending, and allows admin approval with 7-day purge date', async () => {
    const form = new FormData();
    form.append('docType', 'work_badge');
    form.append('consentAccepted', 'true');
    form.append('triggerContext', 'checkout_credit');
    form.append('photo', await makeSyntheticPhotoFile());

    const res = await submitPOST(new NextRequest('http://localhost/api/kyc/submit', { method: 'POST', body: form }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.kycStatus).toBe('pending');

    const statusRes = await statusGET();
    const statusJson = await statusRes.json();
    expect(statusJson.kycStatus).toBe('pending');
    expect(statusJson.kycDocType).toBe('work_badge');

    const reviewRes = await reviewPOST(
      new NextRequest('http://localhost/api/admin/users/usr_kyc/kyc/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      }),
      { params: Promise.resolve({ id: 'usr_kyc' }) },
    );
    expect(reviewRes.status).toBe(200);
    const reviewJson = await reviewRes.json();
    expect(reviewJson.kycStatus).toBe('approved');
    expect(reviewJson.imageDeleteAfterAt).toBeTruthy();

    const userRow = getTestDb().prepare('SELECT kycStatus FROM User WHERE id = ?').get('usr_kyc') as { kycStatus: string };
    expect(userRow.kycStatus).toBe('approved');
  });

  it('supports PC to mobile QR handoff session creation, verification, upload, and polling', async () => {
    const createRes = await sessionPOST(
      new NextRequest('http://localhost:3099/api/kyc/capture-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docType: 'faculty_id', triggerContext: 'checkout_credit' }),
      }),
    );
    expect(createRes.status).toBe(200);
    const createJson = await createRes.json();
    expect(createJson.qrDataUrl).toMatch(/^data:image\/png;base64,/);

    const token = new URL(createJson.mobilePath, 'http://localhost:3099').searchParams.get('token')!;
    const verifyRes = await verifyGET(
      new NextRequest(`http://localhost:3099/api/kyc/capture-session/verify?token=${encodeURIComponent(token)}`),
    );
    expect(verifyRes.status).toBe(200);
    expect((await verifyRes.json()).userDisplayName).toBe('张**员');

    const form = new FormData();
    form.append('token', token);
    form.append('docType', 'faculty_id');
    form.append('consentAccepted', 'true');
    form.append('photo', await makeSyntheticPhotoFile());

    const uploadRes = await mobileUploadPOST(
      new NextRequest('http://localhost:3099/api/kyc/capture-session/upload', { method: 'POST', body: form }),
    );
    expect(uploadRes.status).toBe(201);

    const pollRes = await sessionStatusGET(
      new NextRequest(`http://localhost:3099/api/kyc/capture-session/${createJson.sessionId}`),
      { params: Promise.resolve({ id: createJson.sessionId }) },
    );
    expect(pollRes.status).toBe(200);
    const pollJson = await pollRes.json();
    expect(pollJson.status).toBe('uploaded');
    expect(pollJson.kycStatus).toBe('pending');
  });

  it('expires approved students after 24 months and keeps teachers approved without leaking renewalMonths or expiresAt', async () => {
    const verified25MonthsAgo = new Date();
    verified25MonthsAgo.setUTCMonth(verified25MonthsAgo.getUTCMonth() - 25);

    getTestDb().prepare('UPDATE User SET kycStatus = ?, kycDocType = ?, kycVerifiedAt = ?, identity = ? WHERE id = ?')
      .run('approved', 'student_id', verified25MonthsAgo.toISOString(), '博士研究生', 'usr_kyc');

    const studentRes = await statusGET();
    const studentJson = await studentRes.json();
    expect(studentJson.kycStatus).toBe('none');
    expect(studentJson.kycExpired).toBe(true);
    expect(studentJson).not.toHaveProperty('renewalMonths');
    expect(studentJson).not.toHaveProperty('expiresAt');

    getTestDb().prepare('UPDATE User SET kycDocType = ?, identity = ? WHERE id = ?')
      .run('faculty_id', '教授', 'usr_kyc');

    const facultyRes = await statusGET();
    const facultyJson = await facultyRes.json();
    expect(facultyJson.kycStatus).toBe('approved');
    expect(facultyJson.kycExpired).toBe(false);
    expect(facultyJson).not.toHaveProperty('renewalMonths');
    expect(facultyJson).not.toHaveProperty('expiresAt');
    expect(facultyJson).not.toHaveProperty('priorValidOrderCount');
    expect(facultyJson).not.toHaveProperty('thresholdYuan');
  });

  it('returns creditOrderRequiresKyc boolean on 3rd order without leaking counts and supports atomic approveAccount', async () => {
    const db = getTestDb();
    db.prepare('UPDATE User SET approvalStatus = ?, isNewUser = 1, registrationStage = ? WHERE id = ?')
      .run('pending', 'formal', 'usr_kyc');

    // Insert 2 active orders (should trigger KYC on 3rd order) and 1 cancelled order (ignored)
    const nowIso = new Date().toISOString();
    const insertOrder = db.prepare(`
      INSERT INTO "Order" (id, customerId, email, status, paymentMethod, total, subtotal, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertOrder.run('ord_1', 'usr_kyc', 'kyc@example.test', 'completed', 'bank_transfer', 50, 50, nowIso, nowIso);
    insertOrder.run('ord_2', 'usr_kyc', 'kyc@example.test', 'pending', 'bank_transfer', 60, 60, nowIso, nowIso);
    insertOrder.run('ord_c', 'usr_kyc', 'kyc@example.test', 'cancelled', 'bank_transfer', 9999, 9999, nowIso, nowIso);

    const statusRes = await statusGET();
    const statusJson = await statusRes.json();
    expect(statusJson.creditOrderRequiresKyc).toBe(true);
    expect(statusJson).not.toHaveProperty('priorValidOrderCount');
    expect(statusJson).not.toHaveProperty('thresholdYuan');

    const form = new FormData();
    form.append('docType', 'work_badge');
    form.append('consentAccepted', 'true');
    form.append('triggerContext', 'register_complete');
    form.append('photo', await makeSyntheticPhotoFile());
    const subRes = await submitPOST(new NextRequest('http://localhost/api/kyc/submit', { method: 'POST', body: form }));
    expect(subRes.status).toBe(201);

    const reviewRes = await reviewPOST(
      new NextRequest('http://localhost/api/admin/users/usr_kyc/kyc/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', approveAccount: true }),
      }),
      { params: Promise.resolve({ id: 'usr_kyc' }) },
    );
    expect(reviewRes.status).toBe(200);
    const reviewJson = await reviewRes.json();
    expect(reviewJson.kycStatus).toBe('approved');
    expect(reviewJson.accountApproved).toBe(true);

    const updated = db.prepare('SELECT kycStatus, approvalStatus, isNewUser FROM User WHERE id = ?').get('usr_kyc') as {
      kycStatus: string;
      approvalStatus: string;
      isNewUser: number;
    };
    expect(updated).toEqual({ kycStatus: 'approved', approvalStatus: 'approved', isNewUser: 0 });
  });
});
