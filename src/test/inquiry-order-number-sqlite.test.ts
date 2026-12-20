import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  isInquiryLinkedOrderConflict,
  isInquiryPublicIdConflict,
  withAllocatedInquiryOrderNumber,
  withUniqueInquiryPublicId,
} from '@/data/inquiry-order-number';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const fixedNow = new Date('2026-12-20T16:30:00.000Z'); // 2026-12-21 Asia/Shanghai

function inquiry(id: string, email: string) {
  return prisma.inquiry.create({
    data: { id, name: '询价人', email, phone: '13800000000', institution: '实验室' },
  });
}

describe('inquiry linked numbers on SQLite', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => { clearAllTables(getTestDb()); });

  it('replaces a colliding inquiry id inside the create transaction', async () => {
    await inquiry('INQ-20261221-AAAA', 'a@test.com');
    const codes = ['AAAA', 'AAAA', 'BBBB'];
    let index = 0;

    const created = await withUniqueInquiryPublicId(
      prisma,
      async (tx, inquiryId) => {
        await tx.inquiry.create({
          data: { id: inquiryId, name: '新询价', email: 'b@test.com', phone: '13800000000', institution: '实验室' },
        });
        return inquiryId;
      },
      () => codes[index++] ?? 'CCCC',
      fixedNow,
    );

    expect(created).toBe('INQ-20261221-BBBB');
    const rows = await prisma.inquiry.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
    expect(rows.map((row) => row.id)).toEqual(['INQ-20261221-AAAA', 'INQ-20261221-BBBB']);
  });

  it('allocates sequential ORD-<caseRoot>-N orders for a unified inquiry', async () => {
    await inquiry('INQ-20261221-7K3M', 'buyer@test.com');
    const first = await withAllocatedInquiryOrderNumber(
      prisma,
      'INQ-20261221-7K3M',
      async (tx, orderId, inquiryOrderSeq) => {
        await tx.order.create({
          data: { id: orderId, inquiryId: 'INQ-20261221-7K3M', inquiryOrderSeq, email: 'buyer@test.com', subtotal: 10, total: 10 },
        });
        return { orderId, inquiryOrderSeq };
      },
      undefined,
      fixedNow,
    );
    const second = await withAllocatedInquiryOrderNumber(
      prisma,
      'INQ-20261221-7K3M',
      async (tx, orderId, inquiryOrderSeq) => {
        await tx.order.create({
          data: { id: orderId, inquiryId: 'INQ-20261221-7K3M', inquiryOrderSeq, email: 'buyer@test.com', subtotal: 20, total: 20 },
        });
        return { orderId, inquiryOrderSeq };
      },
      undefined,
      fixedNow,
    );
    expect(first).toEqual({ orderId: 'ORD-20261221-7K3M-1', inquiryOrderSeq: 1 });
    expect(second).toEqual({ orderId: 'ORD-20261221-7K3M-2', inquiryOrderSeq: 2 });
  });

  it('treats a real inquiry-order sequence conflict as retryable and leaves checkout conflicts alone', async () => {
    await inquiry('INQ-20261221-CCCC', 'a@test.com');
    await prisma.order.create({
      data: { id: 'ORD-20261221-CCCC-1', inquiryId: 'INQ-20261221-CCCC', inquiryOrderSeq: 1, email: 'a@test.com', subtotal: 1, total: 1 },
    });
    const duplicateSeq = prisma.order.create({
      data: { id: 'ORD-20261221-CCCC-2', inquiryId: 'INQ-20261221-CCCC', inquiryOrderSeq: 1, email: 'a@test.com', subtotal: 1, total: 1 },
    });
    await expect(duplicateSeq).rejects.toSatisfy(isInquiryLinkedOrderConflict);
    await expect(duplicateSeq).rejects.toSatisfy((error: unknown) => !isInquiryPublicIdConflict(error));

    await prisma.order.create({
      data: { id: 'ORD-FIRST', email: 'a@test.com', subtotal: 1, total: 1, checkoutAttemptId: 'attempt-1' },
    });
    const checkout = prisma.order.create({
      data: { id: 'ORD-OTHER', email: 'b@test.com', subtotal: 1, total: 1, checkoutAttemptId: 'attempt-1' },
    });
    await expect(checkout).rejects.toSatisfy((error: unknown) => !isInquiryLinkedOrderConflict(error) && !isInquiryPublicIdConflict(error));
  });

  it('rolls back a collided order number and allocates a new case root for a legacy UUID inquiry', async () => {
    const legacyId = 'id_68011acc-6134-4f0a-9c2b-111111111111';
    await inquiry(legacyId, 'buyer@test.com');
    const suffixes = ['DDDD', 'EEEE'];
    let index = 0;
    let attempts = 0;

    const created = await withAllocatedInquiryOrderNumber(
      prisma,
      legacyId,
      async (tx, orderId, inquiryOrderSeq) => {
        attempts += 1;
        await tx.order.create({
          data: {
            id: orderId,
            inquiryId: legacyId,
            inquiryOrderSeq,
            email: 'buyer@test.com',
            subtotal: 10,
            total: 10,
          },
        });
        if (attempts === 1) {
          await tx.order.create({
            data: { id: orderId, email: 'buyer@test.com', subtotal: 10, total: 10 },
          });
        }
        return { orderId, inquiryOrderSeq };
      },
      () => suffixes[index++] ?? 'FFFF',
      fixedNow,
    );

    expect(attempts).toBe(2);
    expect(created).toEqual({
      orderId: 'ORD-20261221-EEEE-1',
      inquiryOrderSeq: 1,
    });
    const stored = await prisma.order.findMany({ select: { id: true, inquiryOrderSeq: true } });
    expect(stored).toEqual([{ id: created.orderId, inquiryOrderSeq: 1 }]);
  });
});
