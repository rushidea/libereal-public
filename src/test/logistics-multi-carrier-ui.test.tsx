import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SfExceptionQueue from '@/components/admin/fulfillment/SfExceptionQueue';
import OrderLogisticsCard from '@/components/customer/OrderLogisticsCard';

const toast = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('@/context/ToastContext', () => ({ useToast: () => toast }));

describe('Multi-carrier UI behaviors', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    toast.show.mockReset();
  });

  it('renders manual-link carrier without refresh button and provides copy + official query link', () => {
    render(
      <OrderLogisticsCard
        orderId="ord-manual-1"
        initialShipments={[
          {
            id: 'ship-yto-1',
            method: 'logistics',
            status: 'shipped',
            carrier: '圆通速递',
            trackingNumber: 'YT9876543210123',
            shippedAt: '2026-12-18T08:00:00.000Z',
            deliveredAt: null,
            tracking: null,
          },
        ]}
      />,
    );

    expect(screen.getByText(/YT9876543210123/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /复制运单号 YT9876543210123/ })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /官网查件/ });
    expect(link).toHaveAttribute('href', 'https://www.yto.net.cn/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.queryByRole('button', { name: /刷新物流/ })).toBeNull();
  });

  it('filters admin exception queue by carrier and renders carrier badges', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('carrier=JD')) {
        return Response.json({
          counts: { total: 1, carrier_exception: 1, pickup_overdue_24h: 0, transit_stagnant_48h: 0, sync_failed: 0 },
          carrierCounts: { SF: 1, JD: 1 },
          items: [
            {
              id: 'trk-jd-1',
              orderId: 'ord-jd-1',
              shipmentId: 'ship-jd-1',
              fulfillmentParcelId: null,
              direction: 'outbound',
              carrierCode: 'JD',
              carrierLabel: '京东物流',
              waybillNo: 'JDVA1234567890',
              packageLabel: null,
              checkPhoneLast4: null,
              displayStage: 'exception',
              category: 'carrier_exception',
              latestRemark: '京东站点滞留',
              latestAcceptAddress: '南京',
              latestAcceptTime: '2026-12-18T08:00:00.000Z',
              lastSyncAt: '2026-12-18T09:00:00.000Z',
              syncFailCount: 0,
              syncFailReason: null,
              emptyReason: null,
              shippedAt: '2026-12-17T08:00:00.000Z',
            },
          ],
        });
      }
      return Response.json({
        counts: { total: 2, carrier_exception: 2, pickup_overdue_24h: 0, transit_stagnant_48h: 0, sync_failed: 0 },
        carrierCounts: { SF: 1, JD: 1 },
        items: [
          {
            id: 'trk-sf-1',
            orderId: 'ord-sf-1',
            shipmentId: 'ship-sf-1',
            fulfillmentParcelId: null,
            direction: 'outbound',
            carrierCode: 'SF',
            carrierLabel: '顺丰速运',
            waybillNo: 'SF1111111111111',
            packageLabel: null,
            checkPhoneLast4: '1234',
            displayStage: 'exception',
            category: 'carrier_exception',
            latestRemark: '顺丰滞留',
            latestAcceptAddress: '南京',
            latestAcceptTime: '2026-12-18T08:00:00.000Z',
            lastSyncAt: '2026-12-18T09:00:00.000Z',
            syncFailCount: 0,
            syncFailReason: null,
            emptyReason: null,
            shippedAt: '2026-12-17T08:00:00.000Z',
          },
          {
            id: 'trk-jd-1',
            orderId: 'ord-jd-1',
            shipmentId: 'ship-jd-1',
            fulfillmentParcelId: null,
            direction: 'outbound',
            carrierCode: 'JD',
            carrierLabel: '京东物流',
            waybillNo: 'JDVA1234567890',
            packageLabel: null,
            checkPhoneLast4: null,
            displayStage: 'exception',
            category: 'carrier_exception',
            latestRemark: '京东站点滞留',
            latestAcceptAddress: '南京',
            latestAcceptTime: '2026-12-18T08:00:00.000Z',
            lastSyncAt: '2026-12-18T09:00:00.000Z',
            syncFailCount: 0,
            syncFailReason: null,
            emptyReason: null,
            shippedAt: '2026-12-17T08:00:00.000Z',
          },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SfExceptionQueue />);
    expect(await screen.findByText('SF1111111111111')).toBeInTheDocument();
    expect(screen.getByText('JDVA1234567890')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('物流公司筛选'), { target: { value: 'JD' } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/fulfillment/logistics-exceptions?carrier=JD',
        expect.anything(),
      );
    });
    expect(screen.queryByText('SF1111111111111')).toBeNull();
    expect(screen.getByText('JDVA1234567890')).toBeInTheDocument();
  });
});
