import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  checkNotifySign: vi.fn(),
  topupFindUnique: vi.fn(),
  topupUpdateMany: vi.fn(),
  userUpdate: vi.fn(),
  pointsLogCreate: vi.fn(),
  groupUpdate: vi.fn(),
  groupLogCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/alipay', () => ({
  getAlipaySdk: () => ({
    config: { appId: '9021000000000000', sellerId: '2088000000000000' },
    sdk: { checkNotifySign: mocks.checkNotifySign },
  }),
  alipayAmountToCents: (value: number) => Math.round(value * 100),
  parseAlipayAmountCents: (value: string) => Math.round(Number(value) * 100),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    pointsTopup: { findUnique: mocks.topupFindUnique },
    $transaction: mocks.transaction,
  },
}));

import { POST } from '@/app/api/payments/alipay/notify/route';

function request() {
  const body = new URLSearchParams({
    app_id: '9021000000000000',
    seller_id: '2088000000000000',
    out_trade_no: 'PTTEST001',
    total_amount: '10.00',
    trade_status: 'TRADE_SUCCESS',
    trade_no: '202608100001',
    sign: 'signed-value',
  });
  return new Request('https://libereal.cn/api/payments/alipay/notify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

describe('Alipay points top-up notify idempotency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkNotifySign.mockReturnValue(true);
    mocks.topupFindUnique.mockResolvedValue({ id: 'topup-1', amount: 10, status: 'pending', targetType: 'group', groupId: 'group-1', points: 10, userId: 'user-1' });
    mocks.topupUpdateMany.mockResolvedValue({ count: 1 });
    mocks.userUpdate.mockResolvedValue({ cashWalletCents: 1000 });
    mocks.pointsLogCreate.mockResolvedValue({});
    mocks.groupUpdate.mockResolvedValue({ cashWalletCents: 1000 });
    mocks.groupLogCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
      pointsTopup: { updateMany: mocks.topupUpdateMany },
      user: { update: mocks.userUpdate },
      pointsLog: { create: mocks.pointsLogCreate },
      researchGroup: { update: mocks.groupUpdate },
      groupPointsLog: { create: mocks.groupLogCreate },
    }));
  });

  it('credits the group cash wallet only after atomically claiming the top-up', async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.topupUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'topup-1', status: { not: 'paid' } } }));
    expect(mocks.groupUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'group-1' },
      data: { cashWalletCents: { increment: 1000 } },
    }));
    expect(mocks.groupLogCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        groupId: 'group-1',
        delta: 1000,
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: 'topup-1',
      }),
    }));
  });

  it('credits the personal cash wallet with walletType=cash_wallet and expiresAt=null', async () => {
    mocks.topupFindUnique.mockResolvedValue({
      id: 'topup-personal-1',
      amount: 10,
      status: 'pending',
      targetType: 'personal',
      groupId: null,
      points: 10,
      userId: 'user-1',
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'user-1' },
      data: { cashWalletCents: { increment: 1000 } },
    }));
    expect(mocks.pointsLogCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'user-1',
        delta: 1000,
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: 'topup-personal-1',
      }),
    }));
  });

  it('skips credit when another notification has claimed the top-up', async () => {
    mocks.topupUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.groupUpdate).not.toHaveBeenCalled();
    expect(mocks.groupLogCreate).not.toHaveBeenCalled();
  });
});
