import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const MAX_INVOICE_FILE_BYTES = 10 * 1024 * 1024;
export const INVOICE_FILE_EXTENSIONS = ['pdf', 'ofd'] as const;
export type InvoiceFileExt = (typeof INVOICE_FILE_EXTENSIONS)[number];

const SHA256_RE = /^[a-f0-9]{64}$/;
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const PDF_EOF_MARKER = Buffer.from('%%EOF', 'ascii');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_CD_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const DANGEROUS_PDF_RE = /\/(?:JavaScript|Launch)(?![A-Za-z0-9])|\/JS(?=\s|\[|<|\()/i;

export class InvoiceStorageError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
  }
}

export function invoiceStorageDir(): string {
  const configured = process.env.INVOICE_PRIVATE_STORAGE_DIR?.trim();
  return configured || path.join(process.cwd(), 'data', 'private-invoices');
}

function invoiceAesKey(): Buffer {
  const secret = process.env.INVOICE_ENCRYPTION_KEY?.trim()
    || process.env.AUTH_SECRET?.trim()
    || process.env.NEXTAUTH_SECRET?.trim();
  if (!secret) {
    throw new InvoiceStorageError('INVOICE_STORAGE_KEY_UNAVAILABLE', '发票加密密钥未配置', 503);
  }
  return createHmac('sha256', secret).update('libereal/invoice-storage/aes-256-gcm/v1').digest();
}

export function sha256BufferHex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function assertSafeSha256(sha256: string): string {
  const normalized = sha256.trim().toLowerCase();
  if (!SHA256_RE.test(normalized)) {
    throw new InvoiceStorageError('INVALID_INVOICE_DIGEST', '发票摘要格式无效', 400);
  }
  return normalized;
}

export function validateInvoiceFileBuffer(buffer: Buffer, ext: InvoiceFileExt): void {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_INVOICE_FILE_BYTES) {
    throw new InvoiceStorageError('INVALID_INVOICE_FILE_SIZE', '发票文件大小无效或超过 10MB 上限', 400);
  }
  if (ext === 'pdf') {
    if (buffer.length < PDF_MAGIC.length || !buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      throw new InvoiceStorageError('INVALID_PDF_MAGIC', '上传文件不是有效的 PDF 文件', 400);
    }
    if (buffer.lastIndexOf(PDF_EOF_MARKER) < PDF_MAGIC.length) {
      throw new InvoiceStorageError('INVALID_PDF_STRUCTURE', '上传 PDF 文件缺少有效尾部结束标记', 400);
    }
    if (DANGEROUS_PDF_RE.test(buffer.toString('latin1'))) {
      throw new InvoiceStorageError('DANGEROUS_PDF_CONTENT', 'PDF 包含被禁止的脚本或启动动作', 400);
    }
    return;
  }
  if (ext === 'ofd') {
    if (buffer.length < ZIP_MAGIC.length || !buffer.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
      throw new InvoiceStorageError('INVALID_OFD_MAGIC', '上传文件不是有效的 OFD 文件', 400);
    }
    let eocdOffset = -1;
    const minEocdOffset = Math.max(0, buffer.length - (22 + 65535));
    for (let pos = buffer.length - 22; pos >= minEocdOffset; pos--) {
      if (buffer.readUInt32LE(pos) === ZIP_EOCD_SIG) {
        const commentLen = buffer.readUInt16LE(pos + 20);
        if (pos + 22 + commentLen === buffer.length) {
          eocdOffset = pos;
          break;
        }
      }
    }
    if (eocdOffset < 0) {
      throw new InvoiceStorageError('INVALID_OFD_STRUCTURE', '上传文件缺少有效的 OFD 文档结构', 400);
    }
    const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    const cdEnd = cdOffset + cdSize;
    if (totalEntries === 0 || cdSize < 46 || cdEnd > eocdOffset) {
      throw new InvoiceStorageError('INVALID_OFD_STRUCTURE', '上传文件缺少有效的 OFD 目录索引', 400);
    }
    let cursor = cdOffset;
    let parsedEntries = 0;
    let hasOfdRoot = false;
    while (parsedEntries < totalEntries && cursor + 46 <= cdEnd) {
      if (buffer.readUInt32LE(cursor) !== ZIP_CD_SIG) {
        throw new InvoiceStorageError('INVALID_OFD_STRUCTURE', 'OFD 压缩目录结构损坏', 400);
      }
      const flags = buffer.readUInt16LE(cursor + 8);
      const nameLen = buffer.readUInt16LE(cursor + 28);
      const extraLen = buffer.readUInt16LE(cursor + 30);
      const commentLen = buffer.readUInt16LE(cursor + 32);
      const nextCursor = cursor + 46 + nameLen + extraLen + commentLen;
      if (nextCursor > cdEnd) {
        throw new InvoiceStorageError('INVALID_OFD_STRUCTURE', 'OFD 压缩目录项越界', 400);
      }
      const encoding = (flags & 0x0800) !== 0 ? 'utf8' : 'latin1';
      const entryName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString(encoding);
      if (entryName.includes('\\') || entryName.startsWith('/') || entryName.split('/').includes('..')) {
        throw new InvoiceStorageError('INVALID_OFD_STRUCTURE', 'OFD 包含非法文件路径', 400);
      }
      if (/(?:^|\/)ofd\.xml$/i.test(entryName)) {
        hasOfdRoot = true;
      }
      parsedEntries += 1;
      cursor = nextCursor;
    }
    if (!hasOfdRoot || parsedEntries !== totalEntries || cursor !== cdEnd) {
      throw new InvoiceStorageError('INVALID_OFD_STRUCTURE', '上传文件缺少有效的 OFD 文档结构', 400);
    }
    return;
  }
  throw new InvoiceStorageError('INVALID_INVOICE_EXT', '仅支持 PDF 或 OFD 格式电子发票', 400);
}

function encryptedPath(sha256: string, ext: InvoiceFileExt): string {
  const safeHash = assertSafeSha256(sha256);
  if (!INVOICE_FILE_EXTENSIONS.includes(ext)) {
    throw new InvoiceStorageError('INVALID_INVOICE_EXT', '仅支持 PDF 或 OFD 格式电子发票', 400);
  }
  return path.join(invoiceStorageDir(), `${safeHash}.${ext}.enc`);
}

export function saveEncryptedInvoiceFile(input: {
  sha256: string;
  ext: InvoiceFileExt;
  buffer: Buffer;
}): { path: string; sha256: string; ext: InvoiceFileExt } {
  const safeHash = assertSafeSha256(input.sha256);
  validateInvoiceFileBuffer(input.buffer, input.ext);
  const actualHash = sha256BufferHex(input.buffer);
  if (actualHash !== safeHash) {
    throw new InvoiceStorageError('INVOICE_HASH_MISMATCH', '上传发票文件摘要与票据记录不一致', 409);
  }
  const key = invoiceAesKey();
  const dir = invoiceStorageDir();
  const target = encryptedPath(safeHash, input.ext);
  const tempTarget = `${target}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });

    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`${safeHash}:${input.ext}`, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(input.buffer), cipher.final()]);
    const tag = cipher.getAuthTag();
    const sealed = Buffer.concat([iv, tag, ciphertext]);

    writeFileSync(tempTarget, sealed, { mode: 0o600 });
    renameSync(tempTarget, target);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM' || code === 'ENOENT') {
      throw new InvoiceStorageError('INVOICE_STORAGE_UNWRITABLE', '发票加密存储目录不可写', 503);
    }
    throw error;
  }
  return { path: target, sha256: safeHash, ext: input.ext };
}

export function hasEncryptedInvoiceFile(sha256: string): { exists: boolean; ext: InvoiceFileExt | null } {
  const safeHash = sha256.trim().toLowerCase();
  if (!SHA256_RE.test(safeHash)) return { exists: false, ext: null };
  for (const ext of INVOICE_FILE_EXTENSIONS) {
    if (existsSync(encryptedPath(safeHash, ext))) {
      return { exists: true, ext };
    }
  }
  return { exists: false, ext: null };
}

export function readEncryptedInvoiceFile(
  sha256: string,
  ext?: InvoiceFileExt,
): { buffer: Buffer; ext: InvoiceFileExt } | null {
  const safeHash = assertSafeSha256(sha256);
  const candidates: readonly InvoiceFileExt[] = ext ? [ext] : INVOICE_FILE_EXTENSIONS;
  for (const candidateExt of candidates) {
    const target = encryptedPath(safeHash, candidateExt);
    if (!existsSync(target)) continue;
    const payload = readFileSync(target);
    if (payload.length <= 28) {
      throw new InvoiceStorageError('CORRUPTED_INVOICE_FILE', '发票加密文件已损坏', 500);
    }
    const key = invoiceAesKey();
    const iv = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`${safeHash}:${candidateExt}`, 'utf8'));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (sha256BufferHex(plaintext) !== safeHash) {
      throw new InvoiceStorageError('INVOICE_INTEGRITY_FAILED', '发票解密后校验失败', 500);
    }
    return { buffer: plaintext, ext: candidateExt };
  }
  return null;
}
