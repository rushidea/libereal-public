import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DOCUMENT_CODE_ALPHABET,
  DOCUMENT_CODE_LENGTH,
  DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS,
  formatInquiryLinkedOrderDocumentId,
  generateInquiryDocumentId,
  orderNumberSharesInquiry as sharesInquiryRoot,
  randomDocumentCode,
  type DocumentCodeToken,
} from '@/data/document-number';
import { isOrderIdUniqueConflict, isUniqueConstraintError } from '@/data/order-number';

/**
 * 公开询价号与订单号共用的无混淆字符表（32 字符，去掉 I、O、0、1）。
 */
export const PUBLIC_NUMBER_ALPHABET = DOCUMENT_CODE_ALPHABET;

/** 嵌在公开询价号里的随机短码长度。 */
export const INQUIRY_PUBLIC_CODE_LENGTH = DOCUMENT_CODE_LENGTH;

/** 询价号主键冲突时，事务内换新短码的次数（含第一次）。 */
export const INQUIRY_PUBLIC_ID_ATTEMPTS = DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS;

/** 询价订单号冲突时，事务内重新分配的次数（含第一次）。 */
export const INQUIRY_ORDER_NUMBER_ATTEMPTS = DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS;

export type PublicToken = DocumentCodeToken;

function constraintTargets(error: { meta?: { target?: unknown } }): string[] {
  const target = error.meta?.target;
  if (Array.isArray(target)) return target.map((item) => String(item));
  if (typeof target === 'string' && target.trim()) return [target];
  return [];
}

function errorMessage(error: { message?: string }): string {
  if (typeof error.message === 'string') return error.message;
  return error instanceof Error ? error.message : '';
}

function isCheckoutAttemptConflict(error: { meta?: { target?: unknown }; message?: string }): boolean {
  const targets = constraintTargets(error);
  const message = errorMessage(error);
  return targets.some((target) => /checkoutAttemptId|checkout_attempt/i.test(target))
    || /checkoutAttemptId|checkout_attempt/i.test(message);
}

/** 询价主键撞号。幂等键 checkoutAttemptId 的唯一冲突返回 false，交给创建接口重放。 */
export function isInquiryPublicIdConflict(error: unknown): boolean {
  if (!isUniqueConstraintError(error)) return false;
  if (isCheckoutAttemptConflict(error)) return false;
  const targets = constraintTargets(error);
  if (targets.some((target) => target === 'id' || target.endsWith('.id') || target === 'PRIMARY')) return true;
  return /Unique constraint failed on the fields: \(`id`\)/.test(errorMessage(error));
}

/**
 * 询价订单号撞号：订单主键，或同一询价内的序号映射。
 * 幂等键冲突返回 false。
 */
export function isInquiryLinkedOrderConflict(error: unknown): boolean {
  if (isOrderIdUniqueConflict(error)) return true;
  if (!isUniqueConstraintError(error) || isCheckoutAttemptConflict(error)) return false;
  const targets = constraintTargets(error);
  const message = errorMessage(error);
  return targets.some((target) => /inquiryOrderSeq|inquiry_order_seq/i.test(target))
    || /inquiryOrderSeq|inquiry_order_seq/i.test(message);
}

export function inquiryPublicIdConflict(): Error & { code: 'P2002'; meta: { target: string[] } } {
  const error = new Error('Unique constraint failed on the fields: (`id`)') as Error & { code: 'P2002'; meta: { target: string[] } };
  error.code = 'P2002';
  error.meta = { target: ['id'] };
  return error;
}

/** 生成指定长度的公开短码。调用方要在事务里用唯一约束接住碰撞。 */
export function randomPublicToken(length: number): string {
  return randomDocumentCode(length);
}

/** 新询价的公开编号：`INQ-YYYYMMDD-XXXX`。旧单号不改写。 */
export function generateInquiryPublicId(
  token: PublicToken = randomPublicToken,
  now: Date = new Date(),
): string {
  return generateInquiryDocumentId(now, token);
}

/** 判断订单号是否与询价单号共享同一业务案号根（兼容新旧规则）。 */
export function orderNumberSharesInquiry(inquiryId: string, orderId: string): boolean {
  return sharesInquiryRoot(inquiryId, orderId);
}

type InquiryOrderClient = Pick<Prisma.TransactionClient, 'order'> | Pick<PrismaClient, 'order'>;

/**
 * 在调用方事务内为询价确认转单生成订单号：
 * - 新询价 `INQ-YYYYMMDD-XXXX` → `ORD-YYYYMMDD-XXXX-N`
 * - 旧询价 `INQ-XXXXXXXX` → `ORD-XXXXXXXX-N`
 * - 其他历史询价（如 `id_<uuid>`）→ `ORD-YYYYMMDD-XXXX-N`
 * `N` 同步写入 `inquiryOrderSeq`。已有订单（含没有序号的旧订单）会计入下一次序号。
 */
export async function allocateInquiryLinkedOrderNumber(
  db: InquiryOrderClient,
  inquiryId: string,
  token: PublicToken = randomPublicToken,
  now: Date = new Date(),
): Promise<{ orderId: string; inquiryOrderSeq: number }> {
  const rows = await db.order.findMany({
    where: { inquiryId },
    select: { inquiryOrderSeq: true },
  });
  const maxSeq = rows.reduce((max, row) => Math.max(max, row.inquiryOrderSeq ?? 0), 0);
  const inquiryOrderSeq = Math.max(maxSeq + 1, rows.length + 1);
  const orderId = formatInquiryLinkedOrderDocumentId(inquiryId, inquiryOrderSeq, now, token);
  return { orderId, inquiryOrderSeq };
}

/**
 * 在交互事务内分配询价公开编号并建单。主键撞号时整笔回滚后换一个短码。
 * 幂等键冲突和其他业务错误原样抛出。
 */
export async function withUniqueInquiryPublicId<TResult>(
  db: Pick<PrismaClient, '$transaction'>,
  run: (tx: Prisma.TransactionClient, inquiryId: string) => Promise<TResult>,
  token: PublicToken = randomPublicToken,
  now: Date = new Date(),
): Promise<TResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt < INQUIRY_PUBLIC_ID_ATTEMPTS; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const inquiryId = generateInquiryPublicId(token, now);
        const clash = await tx.inquiry.findUnique({ where: { id: inquiryId }, select: { id: true } });
        if (clash) throw inquiryPublicIdConflict();
        return run(tx, inquiryId);
      });
    } catch (error) {
      lastError = error;
      if (!isInquiryPublicIdConflict(error) || attempt === INQUIRY_PUBLIC_ID_ATTEMPTS - 1) {
        throw error;
      }
    }
  }
  throw lastError;
}

/**
 * 在交互事务内分配询价关联订单号并执行建单。
 * 订单主键或询价内序号撞号时整笔回滚后重新分配。幂等键冲突不重试。
 */
export async function withAllocatedInquiryOrderNumber<TResult>(
  db: Pick<PrismaClient, '$transaction'>,
  inquiryId: string,
  run: (tx: Prisma.TransactionClient, orderId: string, inquiryOrderSeq: number) => Promise<TResult>,
  token: PublicToken = randomPublicToken,
  now: Date = new Date(),
): Promise<TResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt < INQUIRY_ORDER_NUMBER_ATTEMPTS; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const allocated = await allocateInquiryLinkedOrderNumber(tx, inquiryId, token, now);
        const taken = await tx.order.findUnique({ where: { id: allocated.orderId }, select: { id: true } });
        if (taken) throw inquiryPublicIdConflict();
        return run(tx, allocated.orderId, allocated.inquiryOrderSeq);
      });
    } catch (error) {
      lastError = error;
      if (!isInquiryLinkedOrderConflict(error) || attempt === INQUIRY_ORDER_NUMBER_ATTEMPTS - 1) {
        throw error;
      }
    }
  }
  throw lastError;
}
