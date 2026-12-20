import { describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  allocateOrderNumber,
  highestSameDayOrderId,
  isOrderIdUniqueConflict,
  nextOrderNumber,
  ORDER_NUMBER_ALLOCATION_ATTEMPTS,
  ORDER_NUMBER_BUSY_ERROR,
  orderDateInShanghai,
  withAllocatedOrderNumber,
} from '@/data/order-number';

const shanghaiMidnight = new Date('2026-10-20T16:00:00.000Z');
const beforeShanghaiMidnight = new Date('2026-10-20T15:59:59.999Z');
const beijingEarlyMorning = new Date('2026-10-20T16:30:00.000Z');

function scripted(values: string[]) {
  let index = 0;
  return (length: number) => {
    const value = values[Math.min(index, values.length - 1)] ?? '';
    index += 1;
    if (value.length !== length) throw new Error(`scripted token length ${value.length} != ${length}`);
    return value;
  };
}

function orderIdConflict(): Error & { code: 'P2002'; meta: { target: string[] } } {
  const error = new Error('Unique constraint failed on the fields: (`id`)') as Error & { code: 'P2002'; meta: { target: string[] } };
  error.code = 'P2002';
  error.meta = { target: ['id'] };
  return error;
}

function memoryOrders(ids: string[]) {
  return {
    order: {
      findUnique: async ({ where }: { where: { id: string } }) => (
        ids.includes(where.id) ? { id: where.id } : null
      ),
    },
  } as unknown as Pick<Prisma.TransactionClient, 'order'>;
}

describe('order number', () => {
  it('uses the Shanghai calendar date around UTC midnight', () => {
    expect(orderDateInShanghai(new Date('2026-07-15T16:18:00.000Z'))).toBe('20260716');
    expect(orderDateInShanghai(beforeShanghaiMidnight)).toBe('20261020');
    expect(orderDateInShanghai(shanghaiMidnight)).toBe('20261021');
    expect(orderDateInShanghai(beijingEarlyMorning)).toBe('20261021');
  });

  it('keeps legacy daily sequence helpers working for backward compatibility', () => {
    const date = new Date('2026-07-15T16:18:00.000Z');

    expect(nextOrderNumber(date, null)).toBe('ORD-20260716-001');
    expect(nextOrderNumber(date, 'ORD-20260716-009')).toBe('ORD-20260716-010');
    expect(nextOrderNumber(date, 'ORD-20260716-999')).toBe('ORD-20260716-1000');
    expect(nextOrderNumber(date, 'ORD-20260715-999')).toBe('ORD-20260716-001');
    expect(highestSameDayOrderId(date, ['ORD-20260715-999', 'ORD-20260716-004', 'ORD-20260716-NOTE'])).toBe('ORD-20260716-004');
  });

  it('allocates unified ORD-YYYYMMDD-XXXX direct order numbers in Shanghai time', async () => {
    await expect(allocateOrderNumber(memoryOrders([]), beforeShanghaiMidnight, scripted(['7K3M'])))
      .resolves.toBe('ORD-20261020-7K3M');
    await expect(allocateOrderNumber(memoryOrders([]), shanghaiMidnight, scripted(['9P4X'])))
      .resolves.toBe('ORD-20261021-9P4X');
    await expect(allocateOrderNumber(memoryOrders(['ORD-20261021-9P4X']), beijingEarlyMorning, scripted(['9P4X'])))
      .rejects.toSatisfy(isOrderIdUniqueConflict);
  });

  it('retries an order-id collision inside the transaction and picks a fresh code', async () => {
    const ids = ['ORD-20261021-AAAA'];
    const tx = {
      order: {
        findUnique: async ({ where }: { where: { id: string } }) => (
          ids.includes(where.id) ? { id: where.id } : null
        ),
        create: async ({ data }: { data: { id: string } }) => {
          if (ids.includes(data.id)) throw orderIdConflict();
          ids.push(data.id);
          return { id: data.id };
        },
      },
    };
    const db = {
      $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
    } as unknown as Pick<PrismaClient, '$transaction'>;

    const allocated = await withAllocatedOrderNumber(
      db,
      async (_client, orderId) => {
        await tx.order.create({ data: { id: orderId } });
        return orderId;
      },
      beijingEarlyMorning,
      scripted(['AAAA', 'BBBB']),
    );

    expect(allocated).toBe('ORD-20261021-BBBB');
    expect(ids).toEqual(['ORD-20261021-AAAA', 'ORD-20261021-BBBB']);
  });

  it('does not retry business errors or checkout idempotency conflicts', async () => {
    let calls = 0;
    const db = {
      $transaction: async <T>(fn: (client: Pick<Prisma.TransactionClient, 'order'>) => Promise<T>) => fn(memoryOrders([])),
    } as unknown as Pick<PrismaClient, '$transaction'>;

    await expect(withAllocatedOrderNumber(db, async () => {
      calls += 1;
      throw new Error('QUOTE_STALE');
    }, beijingEarlyMorning)).rejects.toThrow('QUOTE_STALE');
    expect(calls).toBe(1);

    const idempotencyConflict = new Error('Unique constraint failed on the fields: (`checkoutAttemptId`)') as Error & {
      code: 'P2002';
      meta: { target: string[] };
    };
    idempotencyConflict.code = 'P2002';
    idempotencyConflict.meta = { target: ['checkoutAttemptId'] };
    await expect(withAllocatedOrderNumber(db, async () => {
      calls += 1;
      throw idempotencyConflict;
    }, beijingEarlyMorning)).rejects.toBe(idempotencyConflict);
    expect(calls).toBe(2);
    expect(isOrderIdUniqueConflict(idempotencyConflict)).toBe(false);
    expect(isOrderIdUniqueConflict({ code: 'P2002' })).toBe(false);
  });

  it('rethrows the original order-id conflict after the attempt budget without wrapping it', async () => {
    const conflict = orderIdConflict();
    let calls = 0;
    const db = {
      $transaction: async <T>(fn: (client: Pick<Prisma.TransactionClient, 'order'>) => Promise<T>) => fn(memoryOrders([])),
    } as unknown as Pick<PrismaClient, '$transaction'>;

    await expect(withAllocatedOrderNumber(db, async () => {
      calls += 1;
      throw conflict;
    }, beijingEarlyMorning)).rejects.toBe(conflict);
    expect(calls).toBe(ORDER_NUMBER_ALLOCATION_ATTEMPTS);
    expect(ORDER_NUMBER_ALLOCATION_ATTEMPTS).toBe(5);
    expect(ORDER_NUMBER_BUSY_ERROR).toBe('订单提交繁忙，请稍后重试');
    expect(ORDER_NUMBER_BUSY_ERROR).not.toMatch(/P2002|Unique constraint|constraint/);
  });
});
