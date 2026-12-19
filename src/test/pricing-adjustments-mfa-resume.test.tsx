import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrandDefaultDiscountForm } from '@/components/admin/BrandDefaultDiscountForm';

const mfa = vi.hoisted(() => ({ begin: vi.fn() }));
vi.mock('@/components/admin/AdminMfaStepUpDialog', () => ({
  isAdminMfaStepUpResponse: (status: number) => status === 403,
  useAdminMfaStepUp: () => ({ begin: mfa.begin, dialog: null }),
}));
vi.mock('@/components/admin/PricingAdjustmentDetails', () => ({ PricingAdjustmentDetails: () => null }));
const hash = 'c'.repeat(64);
const preview = {
  approvalHash: hash, matchedCount: 1, changeCount: 1, skippedInquiryCount: 0,
  skippedUnchangedCount: 0, skippedMissingCount: 0, flooredCount: 0, unmatchedCatalogs: [], samples: [],
  quoteImpact: { quoteCount: 0, pendingOrderCount: 0 },
  brandDefaultChange: { brandName: 'CST', beforeRate: 1, afterRate: 0.8, beforeQuoteLimit: null, afterQuoteLimit: null },
};

async function prepare() {
  render(<BrandDefaultDiscountForm brand="CST" />);
  fireEvent.change(screen.getByLabelText('品牌默认折扣百分比'), { target: { value: '80' } });
  fireEvent.change(screen.getByLabelText('品牌折扣确认依据'), { target: { value: 'Confirmed fixture source' } });
  fireEvent.click(screen.getByRole('button', { name: '预览品牌折扣变更' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认所示变更并处理受影响报价' }));
  await waitFor(() => expect(mfa.begin).toHaveBeenCalledTimes(1));
}

describe('price adjustment resumes after MFA', () => {
  beforeEach(() => mfa.begin.mockReset());
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('refreshes the exact approved preview before applying after identity verification', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ preview }))
      .mockResolvedValueOnce(Response.json({ error: 'Admin MFA required' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ result: null }))
      .mockResolvedValueOnce(Response.json({ preview }))
      .mockResolvedValueOnce(Response.json({ result: { ...preview, updatedCount: 1, repricedQuotes: [] } }));
    vi.stubGlobal('fetch', fetcher);
    await prepare();
    await act(async () => { await mfa.begin.mock.calls[0][0]('verified-token'); });
    await screen.findByText(/品牌默认折扣已与本次确认一致/);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      '/api/admin/pricing-adjustments/preview', '/api/admin/pricing-adjustments/apply',
      `/api/admin/pricing-adjustments/apply?approvalHash=${hash}`,
      '/api/admin/pricing-adjustments/preview', '/api/admin/pricing-adjustments/apply',
    ]);
    expect(JSON.parse(fetcher.mock.calls[3][1].body).stepUpToken).toBeUndefined();
    expect(JSON.parse(fetcher.mock.calls[4][1].body)).toMatchObject({ approvalHash: hash, stepUpToken: 'verified-token' });
    expect(mfa.begin).toHaveBeenCalledTimes(1);
  });

  it('does not use the prior approval for changed server data', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ preview }))
      .mockResolvedValueOnce(Response.json({ error: 'Admin MFA required' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ result: null }))
      .mockResolvedValueOnce(Response.json({ preview: { ...preview, approvalHash: 'd'.repeat(64) } }))
      .mockResolvedValueOnce(Response.json({ result: null }));
    vi.stubGlobal('fetch', fetcher);
    await prepare();
    await act(async () => { await mfa.begin.mock.calls[0][0]('verified-token'); });
    await screen.findByText('验证期间价格、范围或报价影响发生变化，请重新生成预览并确认');
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(screen.queryByText(/品牌默认折扣已与本次确认一致/)).toBeNull();
  });

  it('recovers the original brand discount after a committed write loses its response', async () => {
    let writes = 0;
    let previews = 0;
    const result = { ...preview, updatedCount: 0, recovered: true, repricedQuotes: [] };
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('?approvalHash=')) return Response.json({ result: writes ? result : null });
      if (url.endsWith('/preview')) { previews++; return Response.json({ preview }); }
      if (url.endsWith('/apply')) {
        const body = JSON.parse(String(init?.body));
        if (!body.stepUpToken) return Response.json({ error: 'Admin MFA required' }, { status: 403 });
        writes++;
        throw new Error('保存成功后连接中断');
      }
      return Response.json({});
    });
    vi.stubGlobal('fetch', fetcher);
    await prepare();
    await act(async () => { await mfa.begin.mock.calls[0][0]('first-grant'); });
    await screen.findByText('保存成功后连接中断');
    fireEvent.click(screen.getByRole('button', { name: '确认所示变更并处理受影响报价' }));
    await waitFor(() => expect(mfa.begin).toHaveBeenCalledTimes(2));
    await act(async () => { await mfa.begin.mock.calls[1][0]('second-grant'); });
    await screen.findByText(/已核实此前品牌折扣变更成功，本次没有重复改写/);
    expect(writes).toBe(1);
    expect(previews).toBe(2);
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe(`/api/admin/pricing-adjustments/apply?approvalHash=${hash}`);
  });

  it('does not submit a callback after leaving the page', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ preview }))
      .mockResolvedValueOnce(Response.json({ error: 'Admin MFA required' }, { status: 403 }));
    vi.stubGlobal('fetch', fetcher);
    await prepare();
    cleanup();
    await act(async () => { await mfa.begin.mock.calls[0][0]('verified-token'); });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
