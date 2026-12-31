import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/client';

const MAX_KYC_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);

export function hashKycCaptureToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function getPrivateStorageDir(): string {
  return path.resolve(process.env.KYC_PRIVATE_STORAGE_DIR || path.join(process.cwd(), 'data', 'private-kyc'));
}

function deriveEncryptionKey(): Buffer {
  const secret = process.env.KYC_ENCRYPTION_KEY?.trim() || process.env.AUTH_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('KYC_ENCRYPTION_KEY_MISSING');
    }
    return scryptSync('libereal-dev-kyc-key', 'libereal-kyc-v1', 32);
  }
  return scryptSync(secret, 'libereal-kyc-v1', 32);
}

function encryptBuffer(plaintext: Buffer): Buffer {
  const key = deriveEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, ciphertext]);
}

function decryptBuffer(payload: Buffer): Buffer {
  if (payload.length < 28) {
    throw new Error('INVALID_ENCRYPTED_KYC_PAYLOAD');
  }
  const key = deriveEncryptionKey();
  const iv = payload.subarray(0, 12);
  const authTag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function buildWatermarkSvg(width: number, height: number, dateStr: string): Buffer {
  const text = `仅限 LIBEREAL 科研身份核验 · ${dateStr} · 他用无效`;
  const fontSize = Math.max(18, Math.round(Math.min(width, height) / 22));
  const stepX = Math.max(260, Math.round(fontSize * 15));
  const stepY = Math.max(130, Math.round(fontSize * 6));
  const nodes: string[] = [];
  for (let y = -height; y < height * 2; y += stepY) {
    for (let x = -width; x < width * 2; x += stepX) {
      nodes.push(
        `<text x="${x}" y="${y}" font-size="${fontSize}" font-family="sans-serif" font-weight="500" fill="rgba(255,255,255,0.42)" stroke="rgba(15,23,42,0.48)" stroke-width="0.9" transform="rotate(-24 ${x} ${y})">${text}</text>`,
      );
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${nodes.join('')}</svg>`;
  return Buffer.from(svg);
}

function resolveSafeFilePath(imageRelativePath: string): string {
  const base = path.basename(imageRelativePath);
  if (!base || base !== imageRelativePath || base.includes('..') || !/^[a-zA-Z0-9_-]+\.webp\.enc$/.test(base)) {
    throw new Error('INVALID_KYC_FILE_PATH');
  }
  return path.join(getPrivateStorageDir(), base);
}

export async function processAndStoreKycImage(
  rawBuffer: Buffer,
  submissionId: string,
): Promise<{ imageRelativePath: string; imageMimeType: string; imageSha256: string }> {
  if (!rawBuffer.length || rawBuffer.length > MAX_KYC_IMAGE_BYTES) {
    throw new Error('KYC_IMAGE_SIZE_INVALID');
  }

  const normalizedId = submissionId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!normalizedId) {
    throw new Error('KYC_SUBMISSION_ID_INVALID');
  }

  const baseImage = sharp(rawBuffer, { failOn: 'error' }).rotate();
  const metadata = await baseImage.metadata();
  if (!metadata.format || !ALLOWED_FORMATS.has(metadata.format)) {
    throw new Error('KYC_IMAGE_FORMAT_INVALID');
  }
  if (!metadata.width || !metadata.height || metadata.width < 200 || metadata.height < 150) {
    throw new Error('KYC_IMAGE_RESOLUTION_LOW');
  }

  const resizedBuffer = await baseImage
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .toBuffer();
  const resizedMeta = await sharp(resizedBuffer).metadata();
  const width = resizedMeta.width ?? 800;
  const height = resizedMeta.height ?? 600;

  const dateStr = new Date().toISOString().slice(0, 10);
  const watermarkSvg = buildWatermarkSvg(width, height, dateStr);

  // Encoding to WebP without .withMetadata() strips EXIF/camera metadata automatically.
  const watermarkedWebp = await sharp(resizedBuffer)
    .composite([{ input: watermarkSvg, gravity: 'center' }])
    .webp({ quality: 84 })
    .toBuffer();

  const imageSha256 = createHash('sha256').update(watermarkedWebp).digest('hex');
  const encrypted = encryptBuffer(watermarkedWebp);

  const storageDir = getPrivateStorageDir();
  await mkdir(storageDir, { recursive: true, mode: 0o700 });
  const imageRelativePath = `${normalizedId}.webp.enc`;
  const targetPath = resolveSafeFilePath(imageRelativePath);
  await writeFile(targetPath, encrypted, { mode: 0o600 });

  return {
    imageRelativePath,
    imageMimeType: 'image/webp',
    imageSha256,
  };
}

export async function readDecryptedKycImage(imageRelativePath: string): Promise<Buffer | null> {
  const targetPath = resolveSafeFilePath(imageRelativePath);
  try {
    const encrypted = await readFile(targetPath);
    return decryptBuffer(encrypted);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function deleteKycImageFile(imageRelativePath: string | null | undefined): Promise<void> {
  if (!imageRelativePath) return;
  try {
    const targetPath = resolveSafeFilePath(imageRelativePath);
    await unlink(targetPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT' && (error as Error)?.message !== 'INVALID_KYC_FILE_PATH') {
      throw error;
    }
  }
}

export async function purgeExpiredKycImages(prismaClient: PrismaClient, now = new Date()): Promise<number> {
  const expired = await prismaClient.kycSubmission.findMany({
    where: {
      imageRelativePath: { not: null },
      imageDeleteAfterAt: { lte: now },
    },
    select: { id: true, imageRelativePath: true },
    take: 100,
  });

  let purged = 0;
  for (const row of expired) {
    await deleteKycImageFile(row.imageRelativePath);
    await prismaClient.kycSubmission.update({
      where: { id: row.id },
      data: {
        imageRelativePath: null,
        imageDeletedAt: now,
      },
    });
    purged += 1;
  }
  return purged;
}
