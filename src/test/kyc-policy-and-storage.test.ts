import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateOrderKycRequirement,
  getKycExpiresAt,
  getKycRenewalMonths,
  isKycApprovalExpired,
  resolveEffectiveKycStatus,
} from '@/lib/kyc';
import {
  deleteKycImageFile,
  processAndStoreKycImage,
  purgeExpiredKycImages,
  readDecryptedKycImage,
} from '@/lib/kyc-storage';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';
import { prisma } from '@/lib/prisma';

describe('evaluateOrderKycRequirement', () => {
  it('allows 1st and 2nd post-delivery orders regardless of amount without KYC', () => {
    expect(evaluateOrderKycRequirement({
      userKycStatus: 'none',
      paymentMethod: 'bank_transfer',
      priorValidOrderCount: 0,
      orderTotalYuan: 50000,
    }).required).toBe(false);

    expect(evaluateOrderKycRequirement({
      userKycStatus: 'none',
      paymentMethod: 'bank_transfer',
      priorValidOrderCount: 1,
      orderTotalYuan: 50000,
    }).required).toBe(false);
  });

  it('requires KYC on the 3rd post-delivery/credit order regardless of amount when not approved', () => {
    for (const method of ['bank_transfer', 'rjmart', 'casmart']) {
      const result = evaluateOrderKycRequirement({
        userKycStatus: 'none',
        paymentMethod: method,
        priorValidOrderCount: 2,
        orderTotalYuan: 10,
      });
      expect(result.required).toBe(true);
      expect(result.reason).toBe('credit_order_threshold');
      expect(result.message).toBe('当前授信超限，请先完成一次身份认证（或改用支付宝支付）。');
      expect(result.message).not.toMatch(/3 单|第 3 单|第三单|¥1,000|1000/);
    }

    const pendingResult = evaluateOrderKycRequirement({
      userKycStatus: 'pending',
      paymentMethod: 'bank_transfer',
      priorValidOrderCount: 2,
      orderTotalYuan: 2500,
    });
    expect(pendingResult.required).toBe(true);
    expect(pendingResult.message).toContain('审核中');
  });

  it('allows Alipay prepay orders and approved users even on 3rd+ orders', () => {
    expect(evaluateOrderKycRequirement({
      userKycStatus: 'none',
      paymentMethod: 'alipay',
      priorValidOrderCount: 5,
      orderTotalYuan: 5000,
    }).required).toBe(false);

    expect(evaluateOrderKycRequirement({
      userKycStatus: 'approved',
      paymentMethod: 'bank_transfer',
      priorValidOrderCount: 5,
      orderTotalYuan: 5000,
    }).required).toBe(false);
  });

  it('enforces internal 24-month renewal for students and 36-month renewal for teachers/staff without exposing period numbers', () => {
    expect(getKycRenewalMonths({ kycDocType: 'student_id', userIdentity: null })).toBe(24);
    expect(getKycRenewalMonths({ kycDocType: 'campus_card', userIdentity: '博士研究生' })).toBe(24);
    expect(getKycRenewalMonths({ kycDocType: 'campus_card', userIdentity: '硕士研究生' })).toBe(24);
    expect(getKycRenewalMonths({ kycDocType: 'campus_card', userIdentity: '学生' })).toBe(24);
    expect(getKycRenewalMonths({ kycDocType: 'faculty_id', userIdentity: '教授' })).toBe(36);
    expect(getKycRenewalMonths({ kycDocType: 'work_badge', userIdentity: '技术员' })).toBe(36);
    expect(getKycRenewalMonths({ kycDocType: 'campus_card', userIdentity: null })).toBe(36);

    // Leap-year clamping: Feb 29 2024 + 24 months -> Feb 28 2026
    const leapVerified = new Date('2024-02-29T00:00:00.000Z');
    expect(getKycExpiresAt(leapVerified, { kycDocType: 'student_id' })?.toISOString()).toBe('2026-02-28T00:00:00.000Z');

    const verifiedAt = new Date('2024-01-15T00:00:00.000Z');
    // Student valid at 23m29d, expired at 24m
    expect(isKycApprovalExpired(verifiedAt, { kycDocType: 'student_id', now: new Date('2026-01-14T23:59:59.000Z') })).toBe(false);
    expect(isKycApprovalExpired(verifiedAt, { kycDocType: 'student_id', now: new Date('2026-01-15T00:00:00.000Z') })).toBe(true);

    const expiredStudent = evaluateOrderKycRequirement({
      userKycStatus: 'approved',
      userKycVerifiedAt: verifiedAt,
      userKycDocType: 'student_id',
      userIdentity: '博士研究生',
      paymentMethod: 'bank_transfer',
      priorValidOrderCount: 2,
      orderTotalYuan: 2000,
      now: new Date('2026-01-15T00:00:00.000Z'),
    });
    expect(expiredStudent.required).toBe(true);
    expect(expiredStudent.expired).toBe(true);
    expect(expiredStudent.kycStatus).toBe('none');
    expect(expiredStudent.message).toContain('到期');
    expect(expiredStudent.message).not.toMatch(/24|36|¥1,000|1000|实拍/);

    // Staff valid at 24m and 35m, expired at 36m
    expect(resolveEffectiveKycStatus({
      kycStatus: 'approved',
      kycVerifiedAt: verifiedAt,
      kycDocType: 'work_badge',
      userIdentity: '研究员',
      now: new Date('2026-12-15T00:00:00.000Z'),
    })).toEqual({ status: 'approved', expired: false });
    expect(resolveEffectiveKycStatus({
      kycStatus: 'approved',
      kycVerifiedAt: verifiedAt,
      kycDocType: 'work_badge',
      userIdentity: '研究员',
      now: new Date('2027-01-15T00:00:00.000Z'),
    })).toEqual({ status: 'none', expired: true });

    // Legacy approved row without kycVerifiedAt remains valid
    expect(resolveEffectiveKycStatus({
      kycStatus: 'approved',
      kycVerifiedAt: null,
      kycDocType: 'work_badge',
    })).toEqual({ status: 'approved', expired: false });
  });
});

describe('KYC watermarked encrypted storage & auto-purge', () => {
  let tempDir = '';

  beforeEach(async () => {
    getTestDb();
    clearAllTables(getTestDb());
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'libereal-kyc-test-'));
    vi.stubEnv('KYC_PRIVATE_STORAGE_DIR', tempDir);
    vi.stubEnv('KYC_ENCRYPTION_KEY', 'synthetic-test-encryption-key-2026');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
    closeTestDb();
  });

  it('applies watermark, stores AES-256-GCM ciphertext on disk, decrypts back to valid WebP, and purges expired files', async () => {
    const syntheticPng = await sharp({
      create: { width: 640, height: 420, channels: 4, background: { r: 235, g: 245, b: 240, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const stored = await processAndStoreKycImage(syntheticPng, 'kyc_test_001');
    expect(stored.imageMimeType).toBe('image/webp');
    expect(stored.imageRelativePath).toBe('kyc_test_001.webp.enc');

    const diskPath = path.join(tempDir, stored.imageRelativePath);
    const rawOnDisk = await readFile(diskPath);
    // Ciphertext must not start with RIFF/WEBP plaintext header.
    expect(rawOnDisk.subarray(0, 4).toString('ascii')).not.toBe('RIFF');

    const decrypted = await readDecryptedKycImage(stored.imageRelativePath);
    expect(decrypted).not.toBeNull();
    const meta = await sharp(decrypted!).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(640);
    expect(meta.height).toBe(420);

    seedUser(getTestDb(), { id: 'usr_kyc_purge', email: 'purge@example.test', name: '测试用户' });
    await prisma.kycSubmission.create({
      data: {
        id: 'kyc_test_001',
        userId: 'usr_kyc_purge',
        docType: 'student_id',
        status: 'approved',
        captureSource: 'live_camera',
        consentAcceptedAt: new Date('2026-12-01T00:00:00.000Z'),
        consentVersion: '2026-12-24.1',
        imageRelativePath: stored.imageRelativePath,
        imageMimeType: stored.imageMimeType,
        imageSha256: stored.imageSha256,
        imageDeleteAfterAt: new Date('2026-12-10T00:00:00.000Z'),
      },
    });

    const purged = await purgeExpiredKycImages(prisma, new Date('2026-12-11T00:00:00.000Z'));
    expect(purged).toBe(1);

    await expect(stat(diskPath)).rejects.toThrow();
    const updated = await prisma.kycSubmission.findUnique({ where: { id: 'kyc_test_001' } });
    expect(updated?.imageRelativePath).toBeNull();
    expect(updated?.imageDeletedAt).not.toBeNull();

    await deleteKycImageFile(stored.imageRelativePath);
  });
});
