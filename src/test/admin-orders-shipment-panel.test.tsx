import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShipmentPanel, { type ShipmentPanelOrder, type ShipmentPanelOrderItem } from '@/components/admin/orders/ShipmentPanel';

const toast = vi.hoisted(() => ({ show: vi.fn() }));
const mfa = vi.hoisted(() => ({
  runWithMfa: vi.fn(),
  mfaDialog: null,
  mfaPending: false,
}));

vi.mock('@/context/ToastContext', () => ({
  useToast: () => toast,
}));
vi.mock('@/components/admin/workbench', () => ({
  useAdminMfaAction: () => mfa,
}));

const suggestions = [
  { batchId: 'batch-a', batchNumber: 'LOT-A', expiryDate: '2027-01-02T00:00:00.000Z', quantity: 2 },
  { batchId: 'batch-b', batchNumber: 'LOT-B', expiryDate: null, quantity: 5 },
];

const baseOrder: ShipmentPanelOrder = { id: 'order-1', status: 'confirmed', shipments: [] };
const baseItem: ShipmentPanelOrderItem = {
  id: 'item-1', name: '蛋白试剂', quantity: 7, shippedQty: 0, suggestedBatchAllocations: suggestions,
};

function renderPanel({ order = baseOrder, items = [baseItem], fetchData = async () => {}, canWriteOrders = true }: {
  order?: ShipmentPanelOrder;
  items?: ShipmentPanelOrderItem[];
  fetchData?: () => Promise<boolean | void>;
  canWriteOrders?: boolean;
} = {}) {
  render(<ShipmentPanel order={order} orderItems={items} fetchData={fetchData} canWriteOrders={canWriteOrders} />);
  return fetchData;
}

function fillCommonFields() {
  fireEvent.change(screen.getByRole('textbox', { name: '物流公司' }), { target: { value: '顺丰' } });
  fireEvent.change(screen.getByRole('textbox', { name: '运单号' }), { target: { value: 'SF-001' } });
}

function postedBody(fetchMock: ReturnType<typeof vi.fn>) {
  return JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
}

describe('admin order ShipmentPanel', () => {
  beforeEach(() => {
    toast.show.mockReset();
    mfa.runWithMfa.mockImplementation(async (action: (token?: string) => Promise<unknown>) => ({
      kind: 'response', response: await action(),
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps supplier-backed lines usable and shows the backorder badge and FEFO suggestions', () => {
    renderPanel({ items: [{ ...baseItem, supplierBackorderQty: 3 }] });

    expect(screen.getByText('厂家待采 3 件')).toBeInTheDocument();
    expect(screen.getByText(/批次 LOT-A/)).toBeInTheDocument();
    expect(screen.getByText(/批次 LOT-B/)).toBeInTheDocument();
    expect(screen.getByText('FEFO 建议批次')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '蛋白试剂 批次策略' })).toHaveValue('fefo');
  });

  it('disambiguates duplicate item names with catalog/spec identity in controls and badges', () => {
    renderPanel({ items: [
      { ...baseItem, id: 'item-a', catalogNumber: 'CAT-A', spec: '10 mL', quantity: 2, supplierBackorderQty: 1 },
      { ...baseItem, id: 'item-b', catalogNumber: 'CAT-B', spec: '20 mL', quantity: 2, supplierBackorderQty: 2 },
    ] });

    expect(screen.getByText('CAT-A · 10 mL')).toBeInTheDocument();
    expect(screen.getByText('CAT-B · 20 mL')).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: '蛋白试剂 · CAT-A · 10 mL 发货数量' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: '蛋白试剂 · CAT-B · 20 mL 发货数量' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '蛋白试剂 · CAT-A · 10 mL 批次策略' })).toHaveValue('fefo');
    expect(screen.getByRole('combobox', { name: '蛋白试剂 · CAT-B · 20 mL 批次策略' })).toHaveValue('fefo');
    expect(screen.getByLabelText('蛋白试剂 · CAT-A · 10 mL 厂家待采 1 件')).toBeInTheDocument();
    expect(screen.getByLabelText('蛋白试剂 · CAT-B · 20 mL 厂家待采 2 件')).toBeInTheDocument();
  });

  it('shows catalog/spec identity on shipment history rows', () => {
    renderPanel({
      items: [{ ...baseItem, catalogNumber: 'CAT-HISTORY', spec: '50 mL' }],
      order: {
        ...baseOrder,
        shipments: [{
          id: 'shipment-history', method: 'logistics', carrier: '顺丰', trackingNumber: 'SF-OLD',
          items: [{ orderItemId: 'item-1', quantity: 2, batchNumber: 'LOT-A' }],
        }],
      },
    });

    expect(screen.getByText('蛋白试剂 · CAT-HISTORY · 50 mL × 2')).toBeInTheDocument();
  });

  it('clips the default FEFO allocation to the requested shipment quantity', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ shipment: { id: 'shipment-1' } }), { status: 201 }));
    renderPanel({ fetchData: async () => {} });
    vi.stubGlobal('fetch', fetchMock);

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '4' } });
    expect(screen.getByText('已预填 LOT-A × 2、LOT-B × 2')).toBeVisible();
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock)).toMatchObject({
      method: 'logistics',
      items: [{ orderItemId: 'item-1', quantity: 4, batchAllocations: [
        { batchId: 'batch-a', quantity: 2 },
        { batchId: 'batch-b', quantity: 2 },
      ] }],
    });
  });

  it('keeps the same idempotency key while retrying the request after MFA', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: 'Admin MFA required' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    mfa.runWithMfa.mockImplementationOnce(async (action: (token?: string) => Promise<{ status: number }>) => {
      const first = await action();
      return { kind: 'response', response: first.status === 403 ? await action('grant-token') : first };
    });
    const fetchData = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('fetch', fetchMock);
    renderPanel({ fetchData });

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '1' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const first = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    const second = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(first.idempotencyKey).toBeTruthy();
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(first.stepUpToken).toBeUndefined();
    expect(second.stepUpToken).toBe('grant-token');
  });

  it('keeps the idempotency key when a network retry is needed', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPanel();

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '1' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('发货失败');
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const first = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    const second = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
  });

  it('uses the single-batch payload when requested', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ shipment: { id: 'shipment-1' } }), { status: 201 }));
    renderPanel();
    vi.stubGlobal('fetch', fetchMock);

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '2' } });
    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 批次策略' }), { target: { value: 'single' } });
    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 单一批次' }), { target: { value: 'batch-b' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([{ orderItemId: 'item-1', quantity: 2, batchId: 'batch-b' }]);
  });

  it('uses the custom batch allocation array and displays allocation totals', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ shipment: { id: 'shipment-1' } }), { status: 201 }));
    renderPanel();
    vi.stubGlobal('fetch', fetchMock);

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '4' } });
    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 批次策略' }), { target: { value: 'custom' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: '批次 LOT-A 分配数量' }), { target: { value: '1' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: '批次 LOT-B 分配数量' }), { target: { value: '3' } });
    expect(screen.getByText(/批次分配合计 4 \/ 发货 4/)).toBeInTheDocument();
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([{ orderItemId: 'item-1', quantity: 4, batchAllocations: [
      { batchId: 'batch-a', quantity: 1 },
      { batchId: 'batch-b', quantity: 3 },
    ] }]);
  });

  it('shows shipped batch numbers from both the history fields and allocation snapshot', () => {
    renderPanel({ order: {
      ...baseOrder,
      shipments: [{
        id: 'shipment-1', method: 'logistics', carrier: '顺丰', trackingNumber: 'SF-OLD', shippedAt: '2026-12-01T00:00:00.000Z',
        items: [{ orderItemId: 'item-1', quantity: 2, batchNumber: 'LOT-A', batchAllocations: JSON.stringify([
          { batchId: 'batch-a', batchNumber: 'LOT-A', quantity: 1 },
          { batchId: 'batch-b', batchNumber: 'LOT-B', quantity: 1 },
        ]) }],
      }],
    }});

    expect(screen.getByText(/顺丰 · SF-OLD/)).toBeInTheDocument();
    expect(screen.getByText(/批次：LOT-A、LOT-B/)).toBeInTheDocument();
  });

  it('maps shipment failures inline and through toast without browser alerts', async () => {
    const alertMock = vi.fn();
    const confirmMock = vi.fn();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'INSUFFICIENT_ACTUAL_INVENTORY' }), { status: 409 }));
    vi.stubGlobal('alert', alertMock);
    vi.stubGlobal('confirm', confirmMock);
    vi.stubGlobal('fetch', fetchMock);
    renderPanel();

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '1' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('实际库存不足');
    expect(toast.show).toHaveBeenCalledWith('实际库存不足，请核对库存后再试。', 'error');
    expect(alertMock).not.toHaveBeenCalled();
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('omits explicit batch choices for a supplier-only shipment', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ shipment: { id: 'shipment-1' } }), { status: 201 }));
    renderPanel({ items: [{ id: 'item-1', name: '厂家直供试剂', quantity: 2, shippedQty: 0, supplierBackorderQty: 2 }] });
    vi.stubGlobal('fetch', fetchMock);

    fireEvent.change(screen.getByRole('spinbutton', { name: '厂家直供试剂 发货数量' }), { target: { value: '2' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([{ orderItemId: 'item-1', quantity: 2 }]);
  });

  it('allows an existing unbatched own-stock reservation to ship by default', async () => {
    const fetchMock = vi.fn(async () => Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPanel({ items: [{ ...baseItem, inventoryAccountId: 'unbatched', supplierBackorderQty: 0, suggestedBatchAllocations: [] }] });

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '2' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([{ orderItemId: 'item-1', quantity: 2 }]);
  });

  it('requires the own-stock share first on a partial mixed shipment and counts manual batches', async () => {
    const fetchMock = vi.fn(async () => Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPanel({ items: [{ ...baseItem, quantity: 5, supplierBackorderQty: 2,
      suggestedBatchAllocations: [suggestions[0], { ...suggestions[1], quantity: 1 }] }] });

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '2' } });
    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 批次策略' }), { target: { value: 'custom' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: '批次 LOT-A 分配数量' }), { target: { value: '1' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('覆盖自有库存发货 2');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/厂家直发 1 件/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: '蛋白试剂 自定义批次 ID' }), { target: { value: 'batch-c' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 自定义批次数量' }), { target: { value: '1' } });
    expect(screen.getByText('批次分配合计 2 / 发货 2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([{ orderItemId: 'item-1', quantity: 2,
      batchAllocations: [{ batchId: 'batch-a', quantity: 1 }, { batchId: 'batch-c', quantity: 1 }] }]);
  });

  it('shows inventory metadata without enabling shipment for a read-only operator', () => {
    renderPanel({ items: [{ ...baseItem, supplierBackorderQty: 3 }], canWriteOrders: false });
    expect(screen.getByText('厂家待采 3 件')).toBeVisible();
    expect(screen.getByText('FEFO 建议批次')).toBeVisible();
    expect(screen.queryByRole('button', { name: '创建发货单' })).not.toBeInTheDocument();
  });

  it('clears a stale batch after a same-order A to B refresh and requires reconfirmation', async () => {
    const fetchMock = vi.fn(async () => Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const itemA: ShipmentPanelOrderItem = {
      ...baseItem,
      suggestedBatchAllocations: [{ batchId: 'batch-a', batchNumber: 'LOT-A', expiryDate: null, quantity: 2 }],
    };
    const itemB: ShipmentPanelOrderItem = {
      ...baseItem,
      suggestedBatchAllocations: [{ batchId: 'batch-b', batchNumber: 'LOT-B', expiryDate: null, quantity: 2 }],
    };
    const view = render(<ShipmentPanel order={baseOrder} orderItems={[itemA]} fetchData={async () => {}} canWriteOrders />);

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '1' } });
    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 批次策略' }), { target: { value: 'single' } });
    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 单一批次' }), { target: { value: 'batch-a' } });
    fillCommonFields();

    view.rerender(<ShipmentPanel order={baseOrder} orderItems={[itemB]} fetchData={async () => {}} canWriteOrders />);

    expect(screen.getByRole('combobox', { name: '蛋白试剂 单一批次' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: '蛋白试剂 单一批次 ID' })).toHaveValue('');
    expect(screen.getByRole('alert')).toHaveTextContent('请重新确认批次分配后再提交');
    expect(screen.getByRole('button', { name: '创建发货单' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('combobox', { name: '蛋白试剂 单一批次' }), { target: { value: 'batch-b' } });
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([{ orderItemId: 'item-1', quantity: 1, batchId: 'batch-b' }]);
  });

  it('prunes stale custom allocations, including a typed batch ID, before reconfirming', async () => {
    const fetchMock = vi.fn(async () => Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const panel = (index: number) => <ShipmentPanel order={baseOrder} canWriteOrders fetchData={async () => {}}
      orderItems={[{ ...baseItem, suggestedBatchAllocations: [suggestions[index]] }]} />;
    const view = render(panel(0));
    fillCommonFields();
    fireEvent.change(screen.getByLabelText('蛋白试剂 发货数量'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('蛋白试剂 批次策略'), { target: { value: 'custom' } });
    expect(screen.getByLabelText('批次 LOT-A 分配数量')).toHaveValue(2);
    fireEvent.change(screen.getByLabelText('蛋白试剂 自定义批次 ID'), { target: { value: 'other-lot' } });
    fireEvent.change(screen.getByLabelText('蛋白试剂 自定义批次数量'), { target: { value: '1' } });
    view.rerender(panel(1));
    expect(screen.getByLabelText('蛋白试剂 自定义批次 ID')).toHaveValue('');
    expect(screen.getByLabelText('蛋白试剂 自定义批次数量')).toHaveValue(0);
    expect(screen.getByRole('button', { name: '创建发货单' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('批次 LOT-B 分配数量'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(postedBody(fetchMock).items).toEqual([
      { orderItemId: 'item-1', quantity: 3, batchAllocations: [{ batchId: 'batch-b', quantity: 3 }] },
    ]);
  });

  it('requires refreshing a stale order after a successful shipment and does not resubmit', async () => {
    const fetchMock = vi.fn(async () => Response.json({ shipment: { id: 'shipment-1' } }, { status: 201 }));
    const fetchData = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vi.stubGlobal('fetch', fetchMock);
    renderPanel({ fetchData });

    fireEvent.change(screen.getByRole('spinbutton', { name: '蛋白试剂 发货数量' }), { target: { value: '2' } });
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: '创建发货单' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('发货单已创建，订单刷新失败');
    expect(screen.getByRole('button', { name: '创建发货单' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重试刷新订单' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchData).toHaveBeenCalledTimes(2);
  });
});
