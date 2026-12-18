import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OrderLogisticsCard from '@/components/customer/OrderLogisticsCard';
import SfExceptionQueue from '@/components/admin/fulfillment/SfExceptionQueue';

const toast = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('@/context/ToastContext', () => ({ useToast: () => toast }));

describe('SF Express UI components', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    toast.show.mockReset();
  });

  it('renders multi-package SF Express tabs, timeline expansion, exception notice, and cooldown message', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/orders/ord-ui-1/logistics') {
        return Response.json({
          orderId: 'ord-ui-1',
          trackingEnabled: true,
          degraded: false,
          summary: { packageCount: 2, sfPackageCount: 2, aggregateStage: 'exception', hasException: true },
          shipments: [
            {
              id: 'ship-1',
              method: 'logistics',
              status: 'shipped',
              carrier: '顺丰速运',
              trackingNumber: 'SF1111111111111',
              pickupPoint: null,
              contactName: null,
              contactPhone: null,
              shippedAt: '2026-12-17T08:00:00.000Z',
              deliveredAt: null,
              fulfillmentParcelStatus: null,
              isSfExpress: true,
              tracking: {
                id: 'trk-1',
                carrierCode: 'SF',
                waybillNo: 'SF1111111111111',
                packageLabel: '干冰低温箱',
                displayStage: 'in_transit',
                isFinalStatus: false,
                isException: false,
                latestRemark: '快件已到达南京转运中心',
                latestAcceptAddress: '南京市',
                latestAcceptTime: '2026-12-18T09:00:00.000Z',
                lastSyncAt: '2026-12-18T09:10:00.000Z',
                emptyReason: null,
                nodes: [
                  { id: 'n4', waybillNo: 'SF1111111111111', acceptTime: '2026-12-18T09:00:00.000Z', acceptAddress: '南京市', opCode: '30', remark: '快件已到达南京转运中心', firstStatusCode: '2', secondaryStatusCode: null, reasonCode: null, source: 'pull' },
                  { id: 'n3', waybillNo: 'SF1111111111111', acceptTime: '2026-12-18T04:00:00.000Z', acceptAddress: '苏州市', opCode: '30', remark: '快件离开苏州中转场', firstStatusCode: '2', secondaryStatusCode: null, reasonCode: null, source: 'pull' },
                  { id: 'n2', waybillNo: 'SF1111111111111', acceptTime: '2026-12-17T20:00:00.000Z', acceptAddress: '上海市', opCode: '30', remark: '快件离开上海集散中心', firstStatusCode: '2', secondaryStatusCode: null, reasonCode: null, source: 'pull' },
                  { id: 'n1', waybillNo: 'SF1111111111111', acceptTime: '2026-12-17T10:00:00.000Z', acceptAddress: '上海市', opCode: '50', remark: '顺丰速运 已收取快件', firstStatusCode: '1', secondaryStatusCode: null, reasonCode: null, source: 'pull' },
                ],
              },
            },
            {
              id: 'ship-2',
              method: 'logistics',
              status: 'shipped',
              carrier: '顺丰速运',
              trackingNumber: 'SF2222222222222',
              pickupPoint: null,
              contactName: null,
              contactPhone: null,
              shippedAt: '2026-12-17T08:00:00.000Z',
              deliveredAt: null,
              fulfillmentParcelStatus: null,
              isSfExpress: true,
              tracking: {
                id: 'trk-2',
                carrierCode: 'SF',
                waybillNo: 'SF2222222222222',
                packageLabel: '常温箱',
                displayStage: 'exception',
                isFinalStatus: false,
                isException: true,
                latestRemark: '快件派送异常滞留',
                latestAcceptAddress: '南京市',
                latestAcceptTime: '2026-12-18T08:00:00.000Z',
                lastSyncAt: '2026-12-18T09:10:00.000Z',
                emptyReason: null,
                nodes: [
                  { id: 'n20', waybillNo: 'SF2222222222222', acceptTime: '2026-12-18T08:00:00.000Z', acceptAddress: '南京市', opCode: '33', remark: '快件派送异常滞留', firstStatusCode: '5', secondaryStatusCode: null, reasonCode: '12', source: 'pull' },
                ],
              },
            },
          ],
        });
      }
      if (url === '/api/orders/ord-ui-1/logistics/refresh' && init?.method === 'POST') {
        return Response.json({
          orderId: 'ord-ui-1',
          trackingEnabled: true,
          degraded: false,
          cooledDown: true,
          summary: { packageCount: 2, sfPackageCount: 2, aggregateStage: 'exception', hasException: true },
          shipments: [
            {
              id: 'ship-1',
              method: 'logistics',
              status: 'shipped',
              carrier: '顺丰速运',
              trackingNumber: 'SF1111111111111',
              pickupPoint: null,
              contactName: null,
              contactPhone: null,
              shippedAt: '2026-12-17T08:00:00.000Z',
              deliveredAt: null,
              fulfillmentParcelStatus: null,
              isSfExpress: true,
              tracking: {
                id: 'trk-1',
                carrierCode: 'SF',
                waybillNo: 'SF1111111111111',
                packageLabel: '干冰低温箱',
                displayStage: 'in_transit',
                isFinalStatus: false,
                isException: false,
                latestRemark: '快件已到达南京转运中心',
                latestAcceptAddress: '南京市',
                latestAcceptTime: '2026-12-18T09:00:00.000Z',
                lastSyncAt: '2026-12-18T09:10:00.000Z',
                emptyReason: null,
                nodes: [],
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<OrderLogisticsCard orderId="ord-ui-1" />);

    expect(await screen.findByText('SF1111111111111')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /包裹 1 · 干冰低温箱/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /包裹 2 · 常温箱/ })).toBeInTheDocument();

    // Latest 3 shown by default, 4th revealed after expanding
    expect(screen.queryByText('顺丰速运 已收取快件')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /展开全部轨迹/ }));
    expect(screen.getByText('顺丰速运 已收取快件')).toBeInTheDocument();

    // Switch to package 2 (exception)
    fireEvent.click(screen.getByRole('tab', { name: /包裹 2 · 常温箱/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('support@libereal.cn');

    // Trigger refresh -> cooldown notice
    fireEvent.click(screen.getByRole('button', { name: /刷新物流/ }));
    expect(await screen.findByText('刚刚已更新过，当前为最新同步结果。')).toBeInTheDocument();
  });

  it('renders admin SfExceptionQueue for inbound and outbound exceptions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      counts: { total: 1, carrier_exception: 1, pickup_overdue_24h: 0, transit_stagnant_48h: 0, sync_failed: 0 },
      items: [
        {
          id: 'trk-ex-1',
          orderId: 'ord-admin-1',
          shipmentId: null,
          fulfillmentParcelId: 'parcel-in-1',
          direction: 'inbound',
          waybillNo: 'SF8888888888888',
          packageLabel: '冷链箱',
          checkPhoneLast4: '9999',
          displayStage: 'exception',
          category: 'carrier_exception',
          latestRemark: '供方发往仓库件异常滞留',
          latestAcceptAddress: '苏州',
          latestAcceptTime: '2026-12-18T08:00:00.000Z',
          lastSyncAt: '2026-12-18T09:00:00.000Z',
          syncFailCount: 0,
          syncFailReason: null,
          emptyReason: null,
          shippedAt: '2026-12-17T08:00:00.000Z',
        },
      ],
    })));

    const onCountLoaded = vi.fn();
    render(<SfExceptionQueue onCountLoaded={onCountLoaded} />);

    expect(await screen.findByText('SF8888888888888')).toBeInTheDocument();
    expect(screen.getAllByText('供方入仓').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/供方发往仓库件异常滞留/)).toBeInTheDocument();
    await waitFor(() => expect(onCountLoaded).toHaveBeenCalledWith(1));
  });
});
