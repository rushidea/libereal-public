import { describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  INQUIRY_ORDER_NUMBER_ATTEMPTS,
  INQUIRY_PUBLIC_ID_ATTEMPTS,
  PUBLIC_NUMBER_ALPHABET,
  allocateInquiryLinkedOrderNumber,
  generateInquiryPublicId,
  inquiryPublicIdConflict,
  isInquiryLinkedOrderConflict,
  isInquiryPublicIdConflict,
  orderNumberSharesInquiry,
  randomPublicToken,
  withAllocatedInquiryOrderNumber,
  withUniqueInquiryPublicId,
} from '@/data/inquiry-order-number';

const fixedNow = new Date('2026-12-20T16:30:00.000Z'); // 2026-12-21 Asia/Shanghai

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

function memoryOrders(rows: Array<{ inquiryId: string; inquiryOrderSeq: number | null }>) {
  return {
    order: {
      findMany: async ({ where }: { where: { inquiryId: string } }) => rows
        .filter((row) => row.inquiryId === where.inquiryId)
        .map((row) => ({ inquiryOrderSeq: row.inquiryOrderSeq })),
    },
  } as unknown as Pick<Prisma.TransactionClient, 'order'>;
}

describe('inquiry and linked order numbers', () => {
  it('builds a unified INQ-YYYYMMDD-XXXX inquiry id from the unguessable alphabet', () => {
    const id = generateInquiryPublicId(scripted(['7K3M']), fixedNow);
    expect(id).toBe('INQ-20261221-7K3M');
    expect(PUBLIC_NUMBER_ALPHABET).toHaveLength(32);
    expect(PUBLIC_NUMBER_ALPHABET.includes('I')).toBe(false);
    expect(PUBLIC_NUMBER_ALPHABET.includes('O')).toBe(false);
    expect(PUBLIC_NUMBER_ALPHABET.includes('0')).toBe(false);
    expect(PUBLIC_NUMBER_ALPHABET.includes('1')).toBe(false);
    const samples = new Set(Array.from({ length: 20 }, () => randomPublicToken(4)));
    expect(samples.size).toBeGreaterThanOrEqual(19);
    for (const sample of samples) {
      expect(sample).toMatch(new RegExp(`^[${PUBLIC_NUMBER_ALPHABET}]{4}$`));
    }
  });

  it('rejects a token outside the public alphabet', () => {
    expect(() => generateInquiryPublicId(scripted(['0000']), fixedNow)).toThrow('INVALID_INQUIRY_CODE');
  });

  it('derives ORD-<caseRoot>-<seq> from new, legacy random, and legacy UUID inquiries', async () => {
    const unifiedInq = 'INQ-20261221-7K3M';
    const batch1 = await allocateInquiryLinkedOrderNumber(memoryOrders([]), unifiedInq, randomPublicToken, fixedNow);
    expect(batch1).toEqual({ orderId: 'ORD-20261221-7K3M-1', inquiryOrderSeq: 1 });
    expect(orderNumberSharesInquiry(unifiedInq, batch1.orderId)).toBe(true);

    const batch2 = await allocateInquiryLinkedOrderNumber(
      memoryOrders([{ inquiryId: unifiedInq, inquiryOrderSeq: 1 }]),
      unifiedInq,
      randomPublicToken,
      fixedNow,
    );
    expect(batch2).toEqual({ orderId: 'ORD-20261221-7K3M-2', inquiryOrderSeq: 2 });
    expect(orderNumberSharesInquiry(unifiedInq, batch2.orderId)).toBe(true);

    // Legacy 8-char random inquiry converts to ORD-7K3M9Q2P-1
    const legacyRandom = 'INQ-7K3M9Q2P';
    const fromLegacyRandom = await allocateInquiryLinkedOrderNumber(memoryOrders([]), legacyRandom, randomPublicToken, fixedNow);
    expect(fromLegacyRandom).toEqual({ orderId: 'ORD-7K3M9Q2P-1', inquiryOrderSeq: 1 });
    expect(orderNumberSharesInquiry(legacyRandom, fromLegacyRandom.orderId)).toBe(true);
    expect(orderNumberSharesInquiry(legacyRandom, 'INQ-7K3M9Q2P-K7MP')).toBe(true);

    // Legacy UUID inquiry gets a fresh unified ORD-YYYYMMDD-XXXX-N
    const legacyId = 'id_68011acc-6134-4f0a-9c2b-111111111111';
    const first = await allocateInquiryLinkedOrderNumber(memoryOrders([]), legacyId, scripted(['K7MP']), fixedNow);
    expect(first).toEqual({ orderId: 'ORD-20261221-K7MP-1', inquiryOrderSeq: 1 });
    expect(orderNumberSharesInquiry(legacyId, `${legacyId}-K7MP`)).toBe(true);
    expect(orderNumberSharesInquiry(legacyId, 'ORD-20261021-001')).toBe(false);

    const second = await allocateInquiryLinkedOrderNumber(
      memoryOrders([{ inquiryId: legacyId, inquiryOrderSeq: null }]),
      legacyId,
      scripted(['R8NQ']),
      fixedNow,
    );
    expect(second).toEqual({ orderId: 'ORD-20261221-R8NQ-2', inquiryOrderSeq: 2 });

    const third = await allocateInquiryLinkedOrderNumber(
      memoryOrders([
        { inquiryId: legacyId, inquiryOrderSeq: 4 },
        { inquiryId: 'other', inquiryOrderSeq: 9 },
      ]),
      legacyId,
      scripted(['W3HX']),
      fixedNow,
    );
    expect(third).toEqual({ orderId: 'ORD-20261221-W3HX-5', inquiryOrderSeq: 5 });
  });

  it('does not treat a checkout idempotency conflict as a number conflict', () => {
    const checkout = new Error('Unique constraint failed on the fields: (`checkoutAttemptId`)') as Error & {
      code: 'P2002';
      meta: { target: string[] };
    };
    checkout.code = 'P2002';
    checkout.meta = { target: ['checkoutAttemptId'] };
    expect(isInquiryPublicIdConflict(checkout)).toBe(false);
    expect(isInquiryLinkedOrderConflict(checkout)).toBe(false);
    expect(isInquiryPublicIdConflict(inquiryPublicIdConflict())).toBe(true);
    expect(isInquiryLinkedOrderConflict(orderIdConflict())).toBe(true);

    const sequence = new Error('Unique constraint failed on the fields: (`inquiryId`,`inquiry_order_seq`)') as Error & {
      code: 'P2002';
      meta: { target: string[] };
    };
    sequence.code = 'P2002';
    sequence.meta = { target: ['Order_inquiryId_inquiryOrderSeq_key'] };
    expect(isInquiryLinkedOrderConflict(sequence)).toBe(true);
    expect(isInquiryPublicIdConflict(sequence)).toBe(false);
  });

  it('retries an inquiry id collision inside the transaction and then keeps the new id', async () => {
    const ids = new Set(['INQ-20261221-AAAA']);
    let reads = 0;
    const tx = {
      inquiry: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          reads += 1;
          return ids.has(where.id) ? { id: where.id } : null;
        },
      },
    };
    const db = {
      $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
    } as unknown as Pick<PrismaClient, '$transaction'>;

    const created = await withUniqueInquiryPublicId(
      db,
      async (_client, inquiryId) => {
        ids.add(inquiryId);
        return inquiryId;
      },
      scripted(['AAAA', 'BBBB']),
      fixedNow,
    );

    expect(created).toBe('INQ-20261221-BBBB');
    expect(reads).toBe(2);
    expect(INQUIRY_PUBLIC_ID_ATTEMPTS).toBe(5);
  });

  it('retries an order-number collision without retrying a business error', async () => {
    const rows: Array<{ id: string; inquiryId: string; inquiryOrderSeq: number }> = [];
    let attempts = 0;
    const legacyId = 'id_68011acc-6134-4f0a-9c2b-111111111111';
    const tx = {
      order: {
        findMany: async () => rows.map((row) => ({ inquiryOrderSeq: row.inquiryOrderSeq })),
        findUnique: async ({ where }: { where: { id: string } }) => rows.find((row) => row.id === where.id) ?? null,
        create: async ({ data }: { data: { id: string; inquiryOrderSeq: number } }) => {
          if (rows.some((row) => row.id === data.id)) throw orderIdConflict();
          rows.push({ id: data.id, inquiryId: legacyId, inquiryOrderSeq: data.inquiryOrderSeq });
          return data;
        },
      },
    };
    const db = {
      $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => {
        const snapshot = rows.slice();
        try {
          return await fn(tx);
        } catch (error) {
          rows.splice(0, rows.length, ...snapshot);
          throw error;
        }
      },
    } as unknown as Pick<PrismaClient, '$transaction'>;
    const token = scripted(['AAAA', 'BBBB']);

    const allocate = () => withAllocatedInquiryOrderNumber(
      db,
      legacyId,
      async (_client, orderId, inquiryOrderSeq) => {
        attempts += 1;
        await tx.order.create({ data: { id: orderId, inquiryOrderSeq } });
        if (attempts === 1) {
          await tx.order.create({ data: { id: orderId, inquiryOrderSeq } });
        }
        return { orderId, inquiryOrderSeq };
      },
      token,
      fixedNow,
    );

    await expect(allocate()).resolves.toEqual({ orderId: 'ORD-20261221-BBBB-1', inquiryOrderSeq: 1 });
    expect(rows.map((row) => row.id)).toEqual(['ORD-20261221-BBBB-1']);

    await expect(withAllocatedInquiryOrderNumber(db, 'INQ-20261221-CCCC', async () => {
      throw new Error('QUOTE_STALE');
    }, scripted(['CCCC']), fixedNow)).rejects.toThrow('QUOTE_STALE');
    expect(INQUIRY_ORDER_NUMBER_ATTEMPTS).toBe(5);
  });
});
