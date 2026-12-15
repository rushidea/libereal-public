import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sessionState = {
  data: { user: { role: 'customer', email: 'q@test.com' } } as { user: { role: string; email: string } } | null,
  status: 'authenticated' as 'authenticated' | 'loading',
};

vi.mock('next-auth/react', () => ({
  useSession: () => sessionState,
}));

import OrderPrepaySettlement from '@/components/account/OrderPrepaySettlement';

describe('OrderPrepaySettlement', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionState.data = { user: { role: 'customer', email: 'q@test.com' } };
    sessionState.status = 'authenticated';
  });

  it.each([false, true])('shows points and coupon controls without payment-method radios (dual=%s)', async (dual) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/points/balance')) {
        return new Response(JSON.stringify({ personalPoints: 40, group: null, dualWallet: !dual ? null : { policyVersion: 'test', pointsPerYuan: 100, group: null,
          personal: { cashWalletCents: 111, rebatePoints: 50, pendingRebatePoints: 10, legacyPoints: 40 } } }), { status: 200 });
      }
      if (url.includes('/api/coupons')) {
        return new Response(JSON.stringify([{
          instanceId: 'inst',
          code: 'SAVE10',
          name: '满减券',
          type: 'threshold',
          threshold: 100,
          discount: 10,
        }]), { status: 200 });
      }
      return new Response(JSON.stringify({ total: 250, pointsDiscount: 40 }), { status: 200 });
    }));

    render(
      <OrderPrepaySettlement
        orderId="order-1"
        paymentMethod="alipay"
        personalPoints={0}
        groupPoints={0}
        couponCode=""
        onSettled={() => {}}
      />,
    );

    expect(screen.getByRole('heading', { name: '付款前选择积分和优惠券' })).toBeInTheDocument();
    expect(screen.getByLabelText('个人积分')).toBeInTheDocument();
    if (dual) {
      expect(await screen.findByText(/可用 1.11 蓝分/)).toBeVisible();
      fireEvent.click(screen.getByLabelText('使用蓝色积分和绿色积分'));
      fireEvent.change(screen.getByLabelText('使用蓝色积分'), { target: { value: '1.11' } });
      fireEvent.change(screen.getByLabelText('使用绿色积分'), { target: { value: '25' } });
      const submit = screen.getByRole('button', { name: '确认抵扣并更新应付' });
      await waitFor(() => expect(submit).toBeEnabled());
      fireEvent.click(submit);
      const requests = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/prepay-settlement'));
      const payload = {
        pointsMode: 'dual_wallet',
        requestedCashWalletCents: 111,
        requestedRebatePoints: 25,
        walletSource: 'personal',
        useGroupWallets: false,
        couponCode: '',
      };
      expect(requests.slice(-2).map(([, init]) => JSON.parse(String(init?.body)))).toEqual([payload, payload]);
    }
    expect(screen.getByLabelText('优惠券码')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: '支付宝' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '付款方式' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /满减券/ })).toBeInTheDocument();
    });
  });

  it('stays hidden for an admin session', () => {
    sessionState.data = { user: { role: 'admin', email: 'admin@test.com' } };
    render(
      <OrderPrepaySettlement
        orderId="order-1"
        paymentMethod="alipay"
        personalPoints={0}
        groupPoints={0}
        onSettled={() => {}}
      />,
    );
    expect(screen.queryByTestId('order-prepay-settlement')).not.toBeInTheDocument();
  });

  it('disables Blue Points while allowing Green Points on third-party orders', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/points/balance')) {
        return new Response(JSON.stringify({
          personalPoints: 0,
          group: null,
          dualWallet: {
            policyVersion: 'test',
            pointsPerYuan: 100,
            group: null,
            personal: { cashWalletCents: 1000, rebatePoints: 500, pendingRebatePoints: 0, legacyPoints: 0 },
          },
        }), { status: 200 });
      }
      if (url.includes('/api/coupons')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({ total: 299, pointsDiscount: 1 }), { status: 200 });
    }));

    render(
      <OrderPrepaySettlement
        orderId="order-3p"
        paymentMethod="rjmart"
        personalPoints={0}
        groupPoints={0}
        couponCode=""
        onSettled={() => {}}
      />,
    );

    expect(await screen.findByText(/可用 10.00 蓝分/)).toBeVisible();
    fireEvent.click(screen.getByLabelText('使用蓝色积分和绿色积分'));
    expect(screen.getByLabelText('使用蓝色积分')).toBeDisabled();
    expect(screen.getByLabelText('使用绿色积分')).toBeEnabled();
    expect(screen.getByText('锐竞、喀斯玛暂不支持蓝色积分混合支付')).toBeVisible();
  });
});
