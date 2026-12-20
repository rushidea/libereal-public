import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS,
  generateDirectOrderDocumentId,
  randomDocumentCode,
  shanghaiDateStamp,
  type DocumentCodeToken,
} from '@/data/document-number';

/** 订单号唯一冲突时，事务内重新分配的次数（含第一次）。 */
export const ORDER_NUMBER_ALLOCATION_ATTEMPTS = DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS;

/** 撞号且重试耗尽时返回给客户端的固定文案，不含数据库或异常详情。 */
export const ORDER_NUMBER_BUSY_ERROR = '订单提交繁忙，请稍后重试';

export function orderDateInShanghai(date: Date): string {
  return shanghaiDateStamp(date);
}

export function orderNumberPrefix(date: Date): string {
  return `ORD-${orderDateInShanghai(date)}-`;
}

export function sequenceOfOrderId(orderId: string, date: Date): number | null {
  const prefix = orderNumberPrefix(date);
  if (!orderId.startsWith(prefix)) return null;
  const suffix = orderId.slice(prefix.length);
  if (!/^\d+$/.test(suffix)) return null;
  const sequence = Number.parseInt(suffix, 10);
  return Number.isFinite(sequence) ? sequence : null;
}

/** 在同一上海日的旧数字流水订单号里取数值最大的序号，忽略其他日期和非数字后缀。 */
export function highestSameDayOrderId(date: Date, orderIds: readonly string[]): string | null {
  let bestId: string | null = null;
  let bestSequence = -1;
  for (const orderId of orderIds) {
    const sequence = sequenceOfOrderId(orderId, date);
    if (sequence === null || sequence < bestSequence) continue;
    bestSequence = sequence;
    bestId = orderId;
  }
  return bestId;
}

export function nextOrderNumber(date: Date, latestOrderId: string | null): string {
  const prefix = orderNumberPrefix(date);
  const latestSequence = latestOrderId?.startsWith(prefix)
    ? Number.parseInt(latestOrderId.slice(prefix.length), 10)
    : 0;
  const sequence = Number.isFinite(latestSequence) ? latestSequence + 1 : 1;

  return `${prefix}${String(sequence).padStart(3, '0')}`;
}

function orderIdUniqueConflict(): Error & { code: 'P2002'; meta: { target: string[] } } {
  const error = new Error('Unique constraint failed on the fields: (`id`)') as Error & { code: 'P2002'; meta: { target: string[] } };
  error.code = 'P2002';
  error.meta = { target: ['id'] };
  return error;
}

type OrderNumberClient = Pick<Prisma.TransactionClient, 'order'> | Pick<PrismaClient, 'order'>;

/**
 * 在调用方事务内生成直购 / 后台代客订单号：`ORD-YYYYMMDD-XXXX`。
 * 返回前查重；若撞号抛 P2002 交由事务外层回滚重试。
 * 询价转订单走 `withAllocatedInquiryOrderNumber`，复用原询价案号根并追加 `-N` 分批序号。
 */
export async function allocateOrderNumber(
  db: OrderNumberClient,
  now: Date = new Date(),
  token: DocumentCodeToken = randomDocumentCode,
): Promise<string> {
  const orderId = generateDirectOrderDocumentId(now, token);
  const clash = await db.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (clash) throw orderIdUniqueConflict();
  return orderId;
}

export function isUniqueConstraintError(error: unknown): error is { code: 'P2002'; meta?: { target?: unknown }; message?: string } {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 'P2002';
}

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

/** 订单主键撞号。幂等键 checkoutAttemptId 的唯一冲突返回 false，交给各接口做重放。 */
export function isOrderIdUniqueConflict(error: unknown): boolean {
  if (!isUniqueConstraintError(error)) return false;
  const targets = constraintTargets(error);
  const message = errorMessage(error);
  if (targets.some((target) => /checkoutAttemptId|checkout_attempt/i.test(target)) || /checkoutAttemptId|checkout_attempt/i.test(message)) {
    return false;
  }
  if (targets.some((target) => target === 'id' || target.endsWith('.id') || target === 'PRIMARY')) return true;
  return /Unique constraint failed on the fields: \(`id`\)/.test(message);
}

/**
 * 在交互事务内分配订单号并执行建单。主键撞号时整笔事务回滚后重新查询最高序号。
 * 其他错误（含幂等键冲突和业务校验）原样抛出，由调用方决定对客户端的文案。
 */
export async function withAllocatedOrderNumber<TResult>(
  db: Pick<PrismaClient, '$transaction'>,
  run: (tx: Prisma.TransactionClient, orderId: string) => Promise<TResult>,
  now: Date = new Date(),
  token: DocumentCodeToken = randomDocumentCode,
): Promise<TResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt < ORDER_NUMBER_ALLOCATION_ATTEMPTS; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const orderId = await allocateOrderNumber(tx, now, token);
        return run(tx, orderId);
      });
    } catch (error) {
      lastError = error;
      if (!isOrderIdUniqueConflict(error) || attempt === ORDER_NUMBER_ALLOCATION_ATTEMPTS - 1) {
        throw error;
      }
    }
  }
  throw lastError;
}
