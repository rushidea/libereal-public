import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateOrderKycRequirement } from '@/lib/kyc';
import {
  deleteKycImageFile,
  processAndStoreKycImage,
  purgeExpiredKycImages,
  readDecryptedKycImage,
} from '@/lib/kyc-storage';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';
import { prisma } from '@/lib/prisma';

describe('evaluateOrderKycRequirement', () => {
  it('does not require KYC for post-delivery orders at or below 1000 yuan', () => {
    expect(evaluateOrderKycRequirement({
      userKycStatus: 'none',
      paymentMethod: 'bank_transfer',
      orderTotalYuan: 1000,
    }).required).toBe(false);
  });

  it('requires KYC for post-delivery/credit orders exceeding 1000 yuan when not approved', () => {
    for (const method of ['bank_transfer', 'rjmart', 'casmart']) {
      const result = evaluateOrderKycRequirement({
        userKycStatus: 'none',
        paymentMethod: method,
        orderTotalYuan: 1000.01,
      });
      expect(result.required).toBe(true);
      expect(result.thresholdYuan).toBe(1000);
      expect(result.reason).toBe('credit_order_threshold');
    }

    const pendingResult = evaluateOrderKycRequirement({
      userKycStatus: 'pending',
      paymentMethod: 'bank_transfer',
      orderTotalYuan: 2500,
    });
    expect(pendingResult.required).toBe(true);
    expect(pendingResult.message).toContain('审核中');
  });

  it('allows Alipay prepay orders over 1000 yuan and approved users over 1000 yuan', () => {
    expect(evaluateOrderKycRequirement({
      userKycStatus: 'none',
      paymentMethod: 'alipay',
      orderTotalYuan: 5000,
    }).required).toBe(false);

    expect(evaluateOrderKycRequirement({
      userKycStatus: 'approved',
      paymentMethod: 'bank_transfer',
      orderTotalYuan: 5000,
    }).required).toBe(false);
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
