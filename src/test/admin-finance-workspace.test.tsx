import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FinanceManager from '@/components/admin/finance/FinanceManager';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('admin finance workspace', () => {
  it.each([false, true])('requires covered lines and supports supplementary legacy invoice evidence (first scope present: %s)', async hasFirst => {
    const orderId = 'legacy-office-with-reviewed-receivable';
    const workspace = {
      orderId, version: 'legacy-office-view', status: 'confirmed', customerEmail: 'office@example.test', principalCents: 0,
      postingPrincipal: { cents: 12050, reviewId: 'receivable-review' }, settlementCents: 12050, verifiedCents: 12050,
      acceptanceId: 'original-order-acceptance', shipmentDates: { dispatched: null, delivered: null },
      banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [], events: [], latePayments: [],
      customerInvoiceScopes: hasFirst ? [{ id: 'original-accepted-scope', familyId: 'original-accepted-scope', grossCents: 6000,
        authorizedCents: 6000, remainingCents: 6000,
        reference: '原协议 A', issuer: '合成售方', recipient: '合成客户', lines: [{ id: 'archived-office-label', name: '合成标签', quantity: 1 }] }] : [],
      customerInvoiceFamilies: hasFirst ? [{ id: 'original-accepted-scope', authorizedCents: 6000,
        issuedCents: 0, plannedCents: 0, availableCents: 6000 }] : [],
      originalInvoiceLines: [{ id: 'archived-office-folder', name: '合成文件夹', quantity: 1, unverifiedQuantity: 1, unitPrice: 120.5 },
        { id: 'archived-office-label', name: '合成标签', quantity: 1, unverifiedQuantity: hasFirst ? 0 : 1, unitPrice: 60 }],
    };
    const fetchFinance = vi.fn(async (_input: string, options?: RequestInit) => {
      if (options?.method !== 'POST') return Response.json({ canWrite: true, workspace });
      const { data } = JSON.parse(String(options.body));
      return Response.json({ preview: { actionHash: 'proof', snapshot: { orderId, actor: { email: 'accountant@example.test' },
        operation: { ...data, action: 'verify_customer_invoice_scope', acceptanceId: workspace.acceptanceId, lines: workspace.originalInvoiceLines } } } });
    });
    vi.stubGlobal('fetch', fetchFinance);
    render(<FinanceManager initialOrder={orderId}/>);
    const action = await screen.findByRole('button', { name: '核对历史客户可开票范围' });
    expect(Boolean(screen.queryByRole('button', { name: '登记开票或收票安排' }))).toBe(hasFirst);
    fireEvent.click(action);
    fireEvent.click(screen.getByRole('checkbox', { name: '合成文件夹 · 1 件' }));
    for (const [label, value] of [
      ['原书证开票方全称', '合成售方'], ['原书证受票方全称', '合成客户'], ['原书证可开的含税金额（元）', '100'],
      ['原书证载明的实际确认时间', '2026-01-02T08:00'], ['书面依据或原件编号', '原签订协议-001'],
      ['原件 SHA-256 摘要', 'a'.repeat(64)], ['核对结果或书面约定', '原书证仅本行含税金额一百元。'],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: '查看完整预览' }));
    const preview = await screen.findByRole('region', { name: '票款操作预览' });
    expect(preview).toHaveTextContent('书证可开含税金额 ¥100.00');
    const request = fetchFinance.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({ action: 'verify_customer_invoice_scope',
      data: { grossCents: 10000, invoiceLines: [{ orderItemId: 'archived-office-folder', quantity: 1 }], reference: '原签订协议-001' } });
  });

  it('offers a signed amount supplement when the only original item is already covered', async () => {
    const orderId = 'legacy-one-office-label';
    const scopeId = 'original-one-label-proof';
    const line = { id: 'label-line', name: '合成标签', quantity: 1, unverifiedQuantity: 0 };
    const scope = { id: scopeId, familyId: scopeId, grossCents: 6000, reference: '原开票书证 A',
      issuer: '合成售方', recipient: '合成客户', lines: [line] };
    const amounts = { id: scopeId, authorizedCents: 6000, issuedCents: 6000, plannedCents: 6000, availableCents: 0 };
    const workspace = { orderId, version: 'legacy-office-view', status: 'confirmed', customerEmail: 'office@example.test', principalCents: 0,
      settlementCents: 0, verifiedCents: 0, acceptanceId: 'accepted-original-order', shipmentDates: { dispatched: null, delivered: null },
      banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [], events: [], latePayments: [],
      customerInvoiceScopes: [scope], customerInvoiceFamilies: [amounts], originalInvoiceLines: [line] };
    const fetchFinance = vi.fn(async (_input: string, options?: RequestInit) => {
      if (options?.method !== 'POST') return Response.json({ canWrite: true, workspace });
      const { data } = JSON.parse(String(options.body));
      return Response.json({ preview: { actionHash: 'supplementary-proof', snapshot: { orderId, actor: { email: 'accountant@example.test' },
        operation: { ...data, action: 'verify_customer_invoice_scope', acceptanceId: workspace.acceptanceId, lines: [line],
          scopeChange: { beforeCents: 6000, deltaCents: 4000, afterCents: 10000, issuedCents: 6000, plannedCents: 6000, availableCents: 4000 } } } } });
    });
    vi.stubGlobal('fetch', fetchFinance);
    render(<FinanceManager initialOrder={orderId}/>);
    fireEvent.click(await screen.findByRole('button', { name: '核对历史客户可开票范围' }));
    expect(screen.getByLabelText('开票书证对应范围')).toHaveValue(scopeId);
    expect(screen.getByLabelText('原书证开票方全称')).toHaveValue(scope.issuer);
    expect(screen.getByText('已核商品与数量 合成标签 1 件')).toBeInTheDocument();
    const revise = screen.getByRole('checkbox', { name: '书证重新核定累计可开额' });
    fireEvent.click(revise);
    expect(screen.getByLabelText('原书证核定的新累计可开额（元）')).toHaveAttribute('min', '0');
    fireEvent.click(revise);
    for (const [label, value] of [
      ['原书证明确补充的含税金额（元）', '40'], ['原书证载明的实际确认时间', '2026-01-03T08:00'],
      ['书面依据或原件编号', '后到书证 B'], ['原件 SHA-256 摘要', 'b'.repeat(64)],
      ['核对结果或书面约定', '原来一件另有四十元含税开票书证。'],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: '查看完整预览' }));
    const panel = await screen.findByRole('region', { name: '票款操作预览' });
    expect(panel).toHaveTextContent('原累计可开 ¥60.00 · 本次增加 ¥40.00 · 新累计可开 ¥100.00');
    expect(panel).toHaveTextContent('已开及更正中 ¥60.00 · 已占额度 ¥60.00 · 尚可安排 ¥40.00');
    const request = fetchFinance.mock.calls.find(([, options]) => options?.method === 'POST');
    const { data } = JSON.parse(String(request?.[1]?.body));
    expect(data).toMatchObject({ invoiceScopeBasisId: scopeId, grossCents: 4000, reference: '后到书证 B' });
    expect(data).not.toHaveProperty('invoiceLines');
  });

  it('opens supplier followups from the list and offers only evidence progress on a claimed payment case', async () => {
    const orderId = 'office-order';
    const row = { id: orderId, status: 'confirmed', amount: 250, receivableStatus: 'open', supplierCount: 1 };
    const workspace = {
      orderId, version: 'office-case-version', customerEmail: 'office-buyer@example.test', status: 'confirmed',
      principalCents: 25000, settlementCents: 0, verifiedCents: 0, acceptedAt: null,
      shipmentDates: { dispatched: null, delivered: null }, banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [], events: [],
      latePayments: [{ id: 'original-attempt', outTradeNo: 'OFFICE-TRADE', tradeNo: 'ALIPAY-OFFICE-TRADE', amountCents: 25000,
        review: { ownerId: 'office-accountant', lastRecord: { operation: { outcome: 'awaiting_provider_evidence' } } } }],
    };
    const fetchFinance = vi.fn(async (input: string) => {
      const query = new URL(input, 'http://localhost').searchParams;
      if (query.has('orderId')) return Response.json({ canWrite: true, workspace });
      return Response.json({ canWrite: true, orders: [{
        ...row, attention: query.has('attention') ? { supplierDifferences: 1, invoiceFollowups: 1 } : null,
      }] });
    });
    vi.stubGlobal('fetch', fetchFinance);

    render(<FinanceManager initialOrder=""/>);
    await screen.findByRole('button', { name: orderId });
    fireEvent.click(screen.getByRole('button', { name: '供方差异与到期追票' }));
    const pending = await screen.findByRole('cell', { name: '供方差异 1 项 到期追票 1 项' });
    expect(fetchFinance).toHaveBeenCalledWith(expect.stringContaining('attention=1'), expect.anything());
    fireEvent.click(within(pending.closest('tr')!).getByRole('button', { name: orderId }));
    expect(await screen.findByText(/平台到账待核对 · OFFICE-TRADE/)).toHaveTextContent('ALIPAY-OFFICE-TRADE');
    expect(screen.getByText(/跟进负责人 office-accountant/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '领取到账差异' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '记录到账差异进展' }));
    expect(within(screen.getByLabelText('当前进展')).getAllByRole('option').map(option => option.textContent))
      .toEqual(['按已有书证选择', '等待原交易书证', '等待获准并办妥的处理结果']);
  });

  it.each(['supplement', 'clarification'] as const)('binds the written invoice scope for an exact %s', async action => {
    const orderId = 'legacy-office-two-lines';
    const at = '2026-01-02T08:00:00.000Z';
    const root = 'office-original-scope';
    const lines = [{ id: 'office-A', name: '合成文件夹', quantity: 1, unverifiedQuantity: 0 },
      { id: 'office-B', name: '合成标签', quantity: 1, unverifiedQuantity: 0 }];
    const parties = { issuer: '合成售方', recipient: '合成客户' };
    const scope = { id: root, familyId: root, reference: '初始两件原书证', grossCents: 6000, lines, ...parties };
    const pending = action === 'clarification';
    const workspace = { orderId, version: 'two-item-version', status: 'confirmed', customerEmail: 'office@example.test', principalCents: 0,
      settlementCents: 0, verifiedCents: 0, acceptanceId: 'original-order-acceptance', shipmentDates: { dispatched: null, delivered: null },
      banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [], events: [], latePayments: [],
      originalInvoiceLines: lines, customerInvoiceScopes: [scope],
      customerInvoiceFamilies: [{ id: root, authorizedCents: pending ? null : 6000, availableCents: pending ? null : 0, issuedCents: 6000,
        plannedCents: 6000, invoiceConflicts: [], timeline: [{ at, needsReview: pending, evidenceIds: [root, 'later-conflicting-hash'] }],
        evidence: [scope, { id: 'later-conflicting-hash', reference: '同一时间的冲突书证' }] }] };
    const fetchFinance = vi.fn(async (_input: string, options?: RequestInit) => {
      if (options?.method !== 'POST') return Response.json({ canWrite: true, workspace });
      const { data } = JSON.parse(String(options.body));
      return Response.json({ preview: { actionHash: 'checked-invoice-evidence', snapshot: { orderId, actor: { email: 'accountant@example.test' },
        operation: { ...data, action: 'verify_customer_invoice_scope', acceptanceId: workspace.acceptanceId,
          lines: pending ? lines : [lines[1]] } } } });
    });
    vi.stubGlobal('fetch', fetchFinance);
    render(<FinanceManager initialOrder={orderId}/>);
    fireEvent.click(await screen.findByRole('button', { name: '核对历史客户可开票范围' }));
    if (pending) {
      expect(screen.getByText(/书证生效顺序待核/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('已有书证的待核时间'), { target: { value: at } });
      fireEvent.click(screen.getByRole('checkbox', { name: '初始两件原书证' }));
    } else {
      fireEvent.click(screen.getByRole('checkbox', { name: '合成标签 · 1 件' }));
    }
    for (const [label, value] of [
      [pending ? '澄清书证确认当时的累计可开额（元）' : '原书证明确补充的含税金额（元）', pending ? '60' : '40'],
      [pending ? '澄清书证的实际确认时间' : '原书证载明的实际确认时间', '2026-01-03T08:00'],
      ['书面依据或原件编号', '有明示内容的新书证'], ['原件 SHA-256 摘要', 'c'.repeat(64)],
      ['核对结果或书面约定', pending ? '核明该时点依原书证。' : '新金额只对应合成标签。'],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: '查看完整预览' }));
    const panel = await screen.findByRole('region', { name: '票款操作预览' });
    expect(panel).toHaveTextContent('合成标签 · 1 件');
    const request = fetchFinance.mock.calls.find(([, options]) => options?.method === 'POST');
    const { data } = JSON.parse(String(request?.[1]?.body));
    expect(data).toMatchObject(pending ? { invoiceScopeBasisId: root, restateInvoiceCeiling: true, grossCents: 6000,
      clarifiesInvoiceEvidenceAt: at, confirmedInvoiceEvidenceIds: [root] }
      : { invoiceScopeBasisId: root, grossCents: 4000, invoiceLines: [{ orderItemId: 'office-B', quantity: 1 }] });
    if (!pending) expect(panel).not.toHaveTextContent('合成文件夹');
  });

  it('offers equivalent cumulative documents with one shared balance and keeps the selected original', async () => {
    const orderId = 'legacy-cumulative-office-authority';
    const base = 'office-original-60';
    const current = 'office-third-day-cumulative-100';
    const lines = [{ id: 'office-A', name: '合成文件夹', quantity: 1, unverifiedQuantity: 0 },
      { id: 'office-B', name: '合成标签', quantity: 1, unverifiedQuantity: 0 }];
    const parties = { issuer: '合成售方', recipient: '合成客户' };
    const scope = { id: current, familyId: base, change: { mode: 'restate', amountCents: 10000 }, reference: '第三日累计100的原件',
      occurredAt: '2026-01-03T08:00:00.000Z', grossCents: 0, authorizedCents: 10000, remainingCents: 4000, sharesCumulativeLimit: true, lines, ...parties };
    const earlier = { ...scope, id: 'office-second-day-same-ceiling', reference: '第二日累计100的原件', occurredAt: '2026-01-02T08:00:00.000Z' };
    const workspace = { orderId, version: 'office-recomputed-ceiling-version', status: 'confirmed', customerEmail: 'office@example.test', principalCents: 0,
      settlementCents: 0, verifiedCents: 0, acceptanceId: 'original-order-acceptance', shipmentDates: { dispatched: null, delivered: null },
      banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [], events: [], latePayments: [],
      originalInvoiceLines: lines, customerInvoiceScopes: [
        { ...scope, change: null, id: base, grossCents: 6000, remainingCents: 0, reference: '第一日已开60的原件' },
        { ...scope, id: 'excluded-old-addition', authorizedCents: null, remainingCents: null, reference: '被澄清排除的旧增额原件' },
        scope, earlier,
      ],
      customerInvoiceFamilies: [{ id: base, authorizedCents: 10000, issuedCents: 6000, plannedCents: 6000, availableCents: 4000 }] };
    const fetchFinance = vi.fn(async (_input: string, options?: RequestInit) => {
      if (options?.method !== 'POST') return Response.json({ canWrite: true, workspace });
      const { data } = JSON.parse(String(options.body));
      return Response.json({ preview: { actionHash: 'existing-effective-office-proof', snapshot: { orderId, actor: { email: 'accountant@example.test' },
        operation: { ...data, action: 'create_plan', invoiceEvidence: scope } } } });
    });
    vi.stubGlobal('fetch', fetchFinance);
    render(<FinanceManager initialOrder={orderId}/>);
    fireEvent.click(await screen.findByRole('button', { name: '登记开票或收票安排' }));
    const selection = screen.getByRole('combobox', { name: '本次开票对应的已核书证' });
    expect(selection).toHaveValue(current);
    const options = within(selection).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent(/第三日累计100的原件.*生效.*合成文件夹 1 件、合成标签 1 件.*共享额度可安排 ¥40.00/);
    expect(options[1]).toHaveTextContent(/第二日累计100的原件.*生效.*共享额度可安排 ¥40.00/);
    expect(screen.getByText('沿用已核书证 第三日累计100的原件')).toBeInTheDocument();
    expect(screen.queryByLabelText('原件 SHA-256 摘要')).not.toBeInTheDocument();
    for (const [label, value] of [
      ['本项安排含税金额（元）', '40'], ['约定开票节点', 'accepted'],
      ['核对结果或书面约定', '从已经确认生效的第三日原件办理四十元。'],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: '查看完整预览' }));
    const panel = await screen.findByRole('region', { name: '票款操作预览' });
    expect(panel).toHaveTextContent(/原书证 第三日累计100的原件.*生效.*共享额度可安排 ¥40.00/);
    const request = fetchFinance.mock.calls.find(([, options]) => options?.method === 'POST');
    const input = JSON.parse(String(request?.[1]?.body));
    expect(input).toMatchObject({ action: 'create_plan',
      data: { invoiceScopeId: current, grossCents: 4000, ...parties } });
    expect(input.data).not.toHaveProperty('sha256');
  });

  it('previews a named review of actual invoice lines and amounts against existing evidence', async () => {
    const orderId = 'legacy-office-overlapping-coverage';
    const planId = 'existing-plan';
    const allocationId = 'existing-invoice-allocation';
    const issuedAt = '2026-01-03T12:00:00.000Z';
    const a = { id: 'part-A', name: '合成文件夹', quantity: 1 };
    const b = { id: 'part-B', name: '合成标签', quantity: 1 };
    const original = { id: 'original-scope', familyId: 'original-scope', grossCents: 6000, reference: '两类用品原书证',
      issuer: '合成售方', recipient: '合成客户', lines: [a, b], occurredAt: '2026-01-01T00:00:00.000Z' };
    const specific = { ...original, id: 'only-B-scope', reference: '只追加标签的书证', grossCents: 4000, lines: [b],
      occurredAt: '2026-01-02T00:00:00.000Z' };
    const plan = { id: planId, reference: '原安排', side: 'customer', invoiceScopeId: original.id, grossCents: 5000,
      scheduledRemainingCents: 0, usedCents: 5000, remainingCents: 0, allocations: [
        { id: allocationId, invoiceId: 'actual-original-id', number: 'OFFICE-ORIGINAL', status: 'recorded', issuedAt, grossCents: 5000, amountCents: 5000 },
      ] };
    const workspace = { orderId, version: 'legacy-reviewed-proof-version', status: 'confirmed', customerEmail: 'office@example.test',
      principalCents: 0, settlementCents: 0, verifiedCents: 0, acceptanceId: 'original-order-acceptance', shipmentDates: { dispatched: null, delivered: null },
      banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [plan], events: [], latePayments: [],
      originalInvoiceLines: [], customerInvoiceScopes: [original, specific],
      customerInvoiceFamilies: [{ id: original.id, authorizedCents: 10000, issuedCents: 10000, availableCents: null,
        timeline: [{ at: original.occurredAt, confirmedEvidenceIds: [original.id] }, { at: specific.occurredAt, confirmedEvidenceIds: [specific.id] }],
        invoiceConflicts: [{ id: allocationId, number: plan.allocations[0].number, issuedAt }] }] };
    const fetchFinance = vi.fn(async (_input: string, options?: RequestInit) => {
      if (options?.method !== 'POST') return Response.json({ canWrite: true, workspace });
      const { data } = JSON.parse(String(options.body));
      const portions = data.portions.map((part: { invoiceScopeId: string; lines: Array<{ orderItemId: string }> }) => {
        const scope = part.invoiceScopeId === original.id ? original : specific;
        return { ...part, proof: scope, lines: part.lines.map(line => ({ ...line, name: scope.lines.find(row => row.id === line.orderItemId)?.name })) };
      });
      return Response.json({ preview: { actionHash: 'verified-actual-coverage', snapshot: { orderId, actor: { email: 'accountant@example.test' },
        operation: { ...data, action: 'verify_invoice_coverage', amountCents: 5000, portions,
          subject: { invoiceNumber: 'OFFICE-ORIGINAL', planReference: '原安排', originalReference: original.reference, issuedAt } } } } });
    });
    vi.stubGlobal('fetch', fetchFinance);
    render(<FinanceManager initialOrder={orderId}/>);
    fireEvent.click(await screen.findByRole('button', { name: '核对原票或安排的商品归属' }));
    expect(screen.getByLabelText('本次核对对象')).toHaveValue(allocationId);
    const first = within(screen.getByRole('group', { name: /两类用品原书证/ }));
    const second = within(screen.getByRole('group', { name: /只追加标签的书证/ }));
    fireEvent.change(first.getByLabelText('归入本书证的金额（元）'), { target: { value: '10' } });
    fireEvent.change(first.getByLabelText('合成文件夹 · 本次实际数量'), { target: { value: '1' } });
    fireEvent.change(second.getByLabelText('归入本书证的金额（元）'), { target: { value: '40' } });
    fireEvent.change(second.getByLabelText('合成标签 · 本次实际数量'), { target: { value: '1' } });
    for (const [label, value] of [
      ['书面依据或原件编号', '原票行与确认书证核对档案'], ['原件 SHA-256 摘要', 'b'.repeat(64)],
      ['核对结果或书面约定', '核实原票货品与独立增额实际覆盖范围。'],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: '查看完整预览' }));
    const preview = await screen.findByRole('region', { name: '票款操作预览' });
    expect(preview).toHaveTextContent(/原票 OFFICE-ORIGINAL.*¥50.00/);
    expect(preview).toHaveTextContent(/只追加标签的书证.*¥40.00.*合成标签 1 件/);
    const request = fetchFinance.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({ action: 'verify_invoice_coverage', data: { planId, allocationId,
      portions: [{ invoiceScopeId: original.id, amountCents: 1000, lines: [{ orderItemId: a.id, quantity: 1 }] },
        { invoiceScopeId: specific.id, amountCents: 4000, lines: [{ orderItemId: b.id, quantity: 1 }] }] } });
  });

  it('lets finance select the terms in effect on the date of a late invoice or arrangement review', async () => {
    const item = { id: 'office-label', name: '合成标签', quantity: 1 };
    const scope = { id: 'original-scope', familyId: 'original-scope', reference: '标签原书证',
      lines: [item], occurredAt: '2026-01-01T00:00:00.000Z' };
    const effectiveAt = '2026-01-15T00:00:00.000Z';
    const portions = [{ invoiceScopeId: scope.id, amountCents: 5000, lines: [{ orderItemId: item.id, quantity: 1 }] }];
    const review = { id: 'reviewed-old-terms', remaining: portions };
    const plan = { id: 'original-arrangement', reference: '改约前安排', side: 'customer', issuer: '合成商家', recipient: '合成客户',
      invoiceScopeId: scope.id, grossCents: 5000, scheduledRemainingCents: 0, usedCents: 0, remainingCents: 0, recordable: true,
      allocations: [], coverageReview: { ...review, remaining: null }, coveragePeriods: [
        { key: 'before', from: null, until: effectiveAt, remainingCents: 5000, review },
        { key: 'after', from: effectiveAt, until: null, remainingCents: 0, review: null },
      ] };
    const workspace = { orderId: 'office-with-previous-terms', version: 'dated-invoice-view', status: 'confirmed', principalCents: 0,
      settlementCents: 0, shipmentDates: {}, banks: [], receipts: [], cash: [], purchases: [], invoicePlans: [plan], events: [], latePayments: [],
      customerInvoiceScopes: [scope], customerInvoiceFamilies: [{ id: scope.id, timeline: [{ at: scope.occurredAt, confirmedEvidenceIds: [scope.id] }],
        invoiceConflicts: [] }] };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ canWrite: true, workspace })));
    render(<FinanceManager initialOrder={workspace.orderId}/>);
    fireEvent.click(await screen.findByRole('button', { name: '核对原票或安排的商品归属' }));
    fireEvent.change(screen.getByLabelText('所核对的原安排时间（留空按当前）'), { target: { value: '2026-01-06T12:00' } });
    expect(screen.getByRole('option', { name: '原安排未开金额' })).toBeInTheDocument();
    expect(screen.getByText(/金额合计须等于 ¥50.00/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /标签原书证/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收起' }));
    fireEvent.click(screen.getByRole('button', { name: '回填实际发票' }));
    fireEvent.change(screen.getByLabelText('票面开票时间'), { target: { value: '2026-01-20T12:00' } });
    expect(screen.queryByRole('group', { name: /标签原书证/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('票面开票时间'), { target: { value: '2026-01-06T12:00' } });
    expect(within(screen.getByRole('group', { name: /标签原书证/ })).getByLabelText('归入本书证的金额（元）')).toHaveAttribute('max', '50');
  });


  it('distinguishes a blocked shared arrangement from a separate available amount', async () => {
    const orderId = 'office-current-invoice-authority';
    const orderItem = { id: 'office-B', name: '合成标签', quantity: 1 };
    const scope = { id: 'original-scope', familyId: 'original-scope', reference: '原共同书证', lines: [orderItem], remainingCents: 0 };
    const dedicated = { ...scope, id: 'dedicated-B', reference: '标签独立书证', remainingCents: 4000 };
    const shared = { id: 'unissued-shared', reference: '共同安排10', side: 'customer',
      issuer: '合成商家', recipient: '合成客户', invoiceScopeId: scope.id, grossCents: 1000, usedCents: 0, ownerId: '原票款经办',
      remainingCents: 1000, scheduledRemainingCents: 1000, issuableCents: 0, readyAt: '2026-01-03T12:00:00.000Z',
      recordable: true, allocations: [] };
    const separate = { ...shared, id: 'unissued-B', invoiceScopeId: dedicated.id, reference: '标签安排40',
      grossCents: 4000, remainingCents: 4000, scheduledRemainingCents: 4000, issuableCents: 4000 };
    const workspace = { orderId, version: 'invoice-current-authority', status: 'confirmed', principalCents: 0,
      settlementCents: 0, shipmentDates: {}, banks: [], receipts: [], cash: [], purchases: [],
      invoicePlans: [separate, shared], events: [], latePayments: [], customerInvoiceScopes: [scope, dedicated],
      customerInvoiceFamilies: [{ id: scope.id, authorizedCents: 10000, issuedCents: 6000, availableCents: 0, invoiceConflicts: [], timeline: [] }] };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ canWrite: true, workspace })));
    render(<FinanceManager initialOrder={orderId}/>);
    const plans = await screen.findByRole('region', { name: '发票安排与原件' });
    const [availableCard, blockedCard] = within(plans).getAllByRole('article');
    const blocked = within(blockedCard);
    const available = within(availableCard);
    expect(blocked.getByText(/安排未开 ¥10.00/)).toBeInTheDocument();
    expect(blocked.getByText(/当前可办理 ¥0.00/)).toBeInTheDocument();
    expect(available.getByText(/当前可办理 ¥40.00/)).toBeInTheDocument();
    fireEvent.click(blocked.getByRole('button', { name: '核对商品和书证' }));
    expect(screen.getByLabelText('发票安排')).toHaveValue(shared.id);
  });

  it('filters the finance list with receivable stat cards and navigates back to the list', async () => {
    const workspace = {
      orderId: 'FIN-OVERDUE-1', version: 'v1', status: 'confirmed', customerEmail: 'overdue@example.test',
      principalCents: 20000, settlementCents: 0, verifiedCents: 0, acceptanceId: 'acc-1',
      shipmentDates: { dispatched: null, delivered: null }, banks: [], receipts: [], cash: [],
      purchases: [], invoicePlans: [], events: [], latePayments: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const query = new URL(input, 'http://localhost').searchParams;
      if (query.has('orderId')) return Response.json({ canWrite: false, workspace });
      return Response.json({
        canWrite: false,
        orders: [
          { id: 'FIN-OPEN-1', status: 'confirmed', amount: 120, receivableStatus: 'open', supplierCount: 0, attention: null },
          { id: 'FIN-OVERDUE-1', status: 'partially_shipped', amount: 200, receivableStatus: 'overdue', supplierCount: 1, attention: null },
        ],
      });
    }));

    const { container } = render(<FinanceManager initialOrder=""/>);
    expect(await screen.findByRole('button', { name: 'FIN-OPEN-1' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '票款表格，可横向滚动' })).getByText('逾期未结')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/\b(bg-white|bg-slate-50|text-slate-900|text-slate-800|text-amber-900|text-red-700|text-emerald-800)\b/);

    const stats = screen.getByRole('group', { name: '票款订单状态统计' });
    fireEvent.click(within(stats).getByRole('button', { name: /逾期未结/ }));
    expect(screen.queryByRole('button', { name: 'FIN-OPEN-1' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'FIN-OVERDUE-1' }));

    expect(await screen.findByRole('heading', { name: '客户订单 FIN-OVERDUE-1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '返回票款列表' }));
    expect(await screen.findByRole('button', { name: 'FIN-OPEN-1' })).toBeInTheDocument();
  });
});
