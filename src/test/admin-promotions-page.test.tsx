import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PromotionsPage from '@/app/admin/promotions/page';

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });

const longTermLabel = '长期有效（售完即止，无固定截止时间）';

it('edits an existing paid same-SKU rule without resetting its price or labeling it free', async () => {
  const ruleDefinition = { schemaVersion: 1, template: 'same-sku-gift', repeat: true, maxApplications: 10, partialBenefit: false,
    groups: [{ key: 'main', role: 'qualifier-and-benefit', quantity: 3, unit: '件' }], freeQuantity: 1,
    benefit: { kind: 'fixed-price', unitPriceCents: 100 } };
  const activity = { id: 'paid', name: 'Sample paid activity', status: 'draft',
    startsAt: '2030-01-01T00:00:00.000Z', endsAt: '2030-02-01T00:00:00.000Z',
    priority: 0, ruleVersion: 3, ruleDefinition,
    products: [{ productId: 'p', variantId: null, groupKey: 'main', product: { id: 'p', name: 'Sample', catalogNumber: 'ABC' }, variant: null }] };
  const update = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') update(JSON.parse(init.body as string));
    return { ok: true, json: async () => ({ promotions: [activity], actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  expect(await screen.findByText('同款加价购 · 1 元加购')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  expect(screen.getByLabelText('优惠方式')).toHaveValue('fixed-price');
  expect(screen.getByLabelText('加价购单价 元')).toHaveValue(1);
  expect(screen.getByLabelText('每组加价购件数')).toHaveValue(1);
  expect(screen.queryByLabelText('每组免费件数')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 3, ruleDefinition })));
  await screen.findByText('草稿保存成功');
});

it('creates a long-term promotion using the UTC sentinel and retains a typed date when toggled off', async () => {
  const create = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/products?')) return { ok: true, json: async () => ({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [] }] }) };
    if (init?.method === 'POST') create(JSON.parse(init.body as string));
    return { ok: true, json: async () => ({ promotions: [], actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  await screen.findByText('暂无活动');
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Sample offer' } });
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
  const endInput = screen.getByLabelText('结束时间');
  const checkbox = screen.getByRole('checkbox', { name: longTermLabel });
  fireEvent.change(endInput, { target: { value: '2030-01-10T12:00' } });
  fireEvent.click(checkbox);
  expect(endInput).toBeDisabled();
  expect(endInput).toHaveValue('');
  fireEvent.click(checkbox);
  expect(endInput).toBeEnabled();
  expect(endInput).toHaveValue('2030-01-10T12:00');
  fireEvent.click(checkbox);
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  fireEvent.click(await screen.findByRole('button', { name: /ABC · Sample · 商品本身/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    startsAt: new Date('2030-01-01T00:00').toISOString(),
    endsAt: '2099-12-31T23:59:59.000Z',
  })));
  await screen.findByText('草稿保存成功');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  expect(screen.getByRole('checkbox', { name: longTermLabel })).not.toBeChecked();
});

it.each([true, false])('edits a loaded long-term promotion with the checkbox left %s', async (keepOpenEnded) => {
  const activity = {
    id: 'sample', name: 'Sample offer', type: 'discount_rate', value: 0.6,
    status: 'paused', startsAt: '2030-01-01T00:00:12.123Z', endsAt: '2100-01-01T00:00:00.000+08:00',
    priority: 2, ruleVersion: 3, ruleDefinition: null,
    products: [{ productId: 'p1', variantId: null, groupKey: 'main', product: { id: 'p1', name: 'Sample', catalogNumber: 'ABC' }, variant: null }],
  };
  const update = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') update(JSON.parse(init.body as string));
    return { ok: true, json: async () => ({ promotions: [activity], actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  expect(await screen.findByText(/ · 售完即止 · 优先级/)).toBeInTheDocument();
  expect(screen.queryByText(/2099|2100/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  const checkbox = screen.getByRole('checkbox', { name: longTermLabel });
  const endInput = screen.getByLabelText('结束时间');
  expect(checkbox).toBeChecked();
  expect(endInput).toBeDisabled();
  const finiteEnd = '2030-01-10T12:00';
  if (!keepOpenEnded) {
    fireEvent.click(checkbox);
    expect(endInput).toBeEnabled();
    expect(endInput).toHaveValue('');
    fireEvent.change(endInput, { target: { value: finiteEnd } });
  }
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({
    startsAt: activity.startsAt,
    endsAt: keepOpenEnded ? '2099-12-31T23:59:59.000Z' : new Date(finiteEnd).toISOString(),
    expectedVersion: 3,
  })));
  await screen.findByText('草稿保存成功');
});

it('resolves current all-variant bindings before showing catalog trial quantities', async () => {
  const definition = { schemaVersion: 1, template: 'direct-price', repeat: true, maxApplications: null, partialBenefit: true,
    groups: [{ key: 'main', role: 'benefit', quantity: 1, unit: '件' }], benefit: { kind: 'percentage', basisPoints: 5000 }, priceBasis: 'catalog' };
  const activity = { id: 'draft', name: 'Catalog trial', status: 'draft', startsAt: '2030-01-01T00:00:00Z', endsAt: '2030-02-01T00:00:00Z',
    priority: 0, ruleVersion: 1, ruleDefinition: definition, products: [] };
  const previewBindings = [{ productId: 'p1', variantId: 'v1', groupKey: 'main', product: { id: 'p1', name: 'Sample', catalogNumber: 'ABC' },
    variant: { id: 'v1', catalogNumber: 'ABC-1', spec: 'small' } }];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST'
    ? { ok: true, json: async () => ({ previewBindings }) }
    : { ok: true, json: async () => ({ promotions: [activity], actorId: 'admin', unifiedPricingEnabled: true }) });
  vi.stubGlobal('fetch', fetchMock);
  render(<PromotionsPage />);
  fireEvent.click(await screen.findByRole('button', { name: '试算活动' }));
  expect(await screen.findByLabelText('试算数量 ABC-1')).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')![1]!.body as string)).toEqual({ resolveBindings: true });
});

it('preserves an all-variants selector when a benefit change is rejected', async () => {
  const posts: RequestInit[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/products?')) return { ok: true, json: async () => ({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [{ id: 'v1', catalogNumber: 'ABC-1', spec: 'small' }] }] }) };
    if (init?.method === 'POST') { posts.push(init); return { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => ({ promotions: [], actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Sample offer' } });
  fireEvent.change(screen.getByLabelText('规则模板'), { target: { value: 'direct-price' } });
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-10T00:00' } });
  fireEvent.change(screen.getByLabelText('优惠方式'), { target: { value: 'percentage' } });
  fireEvent.click(screen.getByLabelText('使用各商品或规格的目录价（暂不可发布）'));
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  fireEvent.click(await screen.findByRole('button', { name: /选择发布时全部规格/ }));
  fireEvent.change(screen.getByLabelText('优惠方式'), { target: { value: 'fixed-price' } });
  expect(screen.getByRole('alert').textContent).toContain('请先移除发布时全部规格的选择');
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(JSON.parse(posts[0].body as string).catalogSelections).toEqual([{ productId: 'p1', allVariants: true, groupKey: 'main' }]);
});

it('keeps a legacy multi-product activity in its original format when editing', async () => {
  const activity = {
    id: 'legacy', name: 'Legacy offer', type: 'discount_rate', value: 0.6,
    status: 'paused', startsAt: '2030-01-01T00:00:12.123Z', endsAt: '2030-01-10T00:00:45.678Z',
    priority: 2, exclusive: 1, ruleVersion: 3, ruleDefinition: null,
    products: [
      { productId: 'p1', variantId: null, groupKey: 'main', product: { id: 'p1', name: 'Product one', catalogNumber: 'A' }, variant: null },
      { productId: 'p2', variantId: 'v2', groupKey: 'main', product: { id: 'p2', name: 'Product two', catalogNumber: 'B' }, variant: { id: 'v2', catalogNumber: 'B-1', spec: 'small' } },
    ],
  };
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    return { ok: true, json: async () => init?.method === 'PATCH' ? { promotion: activity } : { promotions: [activity], actorId: 'admin' } };
  }));
  render(<PromotionsPage />);
  await screen.findByText('Legacy offer');
  const record = screen.getByText('Legacy offer').closest('div')!.parentElement!;
  fireEvent.click(within(record).getByRole('button', { name: '编辑' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Renamed' } });
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(requests.some((request) => request.init?.method === 'PATCH')).toBe(true));
  const payload = JSON.parse(requests.find((request) => request.init?.method === 'PATCH')!.init!.body as string);
  expect(payload).toMatchObject({ name: 'Renamed', type: 'discount_rate', value: 0.6, ruleDefinition: null,
    expectedVersion: 3, startsAt: activity.startsAt, endsAt: activity.endsAt,
    products: [{ productId: 'p1', variantId: null, groupKey: 'main' }, { productId: 'p2', variantId: 'v2', groupKey: 'main' }] });
  expect(payload).not.toHaveProperty('status');
});

it('reuses the same create key after an uncertain request failure', async () => {
  const posts: Array<RequestInit> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/products?')) return { ok: true, json: async () => ({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [] }] }) };
    if (init?.method === 'POST') {
      posts.push(init);
      if (posts.length === 1) throw new Error('network unavailable');
      return { ok: true, json: async () => ({ promotion: { id: 'new' } }) };
    }
    return { ok: true, json: async () => ({ promotions: [], idempotencyEnabled: true, actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Sample offer' } });
  fireEvent.change(screen.getByLabelText('规则模板'), { target: { value: 'direct-price' } });
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-10T00:00' } });
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  fireEvent.click(await screen.findByRole('button', { name: /ABC · Sample · 商品本身/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await screen.findByText('network unavailable');
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[0].body).toBe(posts[1].body);
  expect((posts[0].headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();
  expect((posts[0].headers as Record<string, string>)['Idempotency-Key']).toBe((posts[1].headers as Record<string, string>)['Idempotency-Key']);
});

it('never retries an uncertain keyed create without its key after the capability is disabled', async () => {
  let enabled = true;
  const posts: RequestInit[] = [];
  const existing = { id: 'other', name: 'Existing', status: 'draft', startsAt: '2030-01-01T00:00:00.000Z', endsAt: '2030-01-10T00:00:00.000Z', priority: 0, ruleVersion: 1, ruleDefinition: null, products: [] };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/products?')) return { ok: true, json: async () => ({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [] }] }) };
    if (init?.method === 'POST') { posts.push(init); if (posts.length === 1) throw new Error('network unavailable'); return { ok: false, json: async () => ({ error: 'temporarily disabled' }) }; }
    if (init?.method === 'PATCH') { enabled = false; return { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => ({ promotions: [existing], idempotencyEnabled: enabled, actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  await screen.findByText('Existing');
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Sample offer' } });
  fireEvent.change(screen.getByLabelText('规则模板'), { target: { value: 'direct-price' } });
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-10T00:00' } });
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  fireEvent.click(await screen.findByRole('button', { name: /ABC · Sample · 商品本身/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await screen.findByText('network unavailable');
  fireEvent.click(screen.getByRole('button', { name: '发布活动' }));
  await screen.findByText('活动状态更新成功');
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await screen.findByText('temporarily disabled');
  expect(posts).toHaveLength(2);
  expect((posts[0].headers as Record<string, string>)['Idempotency-Key']).toBe((posts[1].headers as Record<string, string>)['Idempotency-Key']);
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Changed offer' } });
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await screen.findByText('前次创建结果未确认，请先核对该活动后再创建其他活动');
  expect(posts).toHaveLength(2);
});

it('reuses a pending create key after remount when the body is identical', async () => {
  const posts: RequestInit[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/products?')) return { ok: true, json: async () => ({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [] }] }) };
    if (init?.method === 'POST') { posts.push(init); if (posts.length === 1) throw new Error('network unavailable'); return { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => ({ promotions: [], idempotencyEnabled: true, actorId: 'admin' }) };
  }));
  const fill = async () => {
    fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
    fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Sample offer' } });
    fireEvent.change(screen.getByLabelText('规则模板'), { target: { value: 'direct-price' } });
    fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
    fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-10T00:00' } });
    fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
    fireEvent.click(await screen.findByRole('button', { name: /ABC · Sample · 商品本身/ }));
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  };
  render(<PromotionsPage />); await fill(); await screen.findByText('network unavailable');
  cleanup(); render(<PromotionsPage />); await fill();
  await waitFor(() => expect(posts).toHaveLength(2));
  expect((posts[0].headers as Record<string, string>)['Idempotency-Key']).toBe((posts[1].headers as Record<string, string>)['Idempotency-Key']);
});

it('allows a corrected request after a definitive validation failure', async () => {
  const posts: RequestInit[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/products?')) return { ok: true, json: async () => ({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [] }] }) };
    if (init?.method === 'POST') { posts.push(init); return posts.length === 1
      ? { ok: false, status: 400, json: async () => ({ error: 'invalid dates' }) }
      : { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => ({ promotions: [], idempotencyEnabled: true, actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Sample offer' } });
  fireEvent.change(screen.getByLabelText('规则模板'), { target: { value: 'direct-price' } });
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-10T00:00' } });
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  fireEvent.click(await screen.findByRole('button', { name: /ABC · Sample · 商品本身/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await screen.findByText('invalid dates');
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-11T00:00' } });
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect((posts[0].headers as Record<string, string>)['Idempotency-Key']).not.toBe((posts[1].headers as Record<string, string>)['Idempotency-Key']);
});

it('retries the failed search page instead of skipping it', async () => {
  const offsets: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/products?')) {
      const offset = new URL(url, 'http://localhost').searchParams.get('offset')!;
      offsets.push(offset);
      if (offset === '25' && offsets.filter((entry) => entry === '25').length === 1) return { ok: false, json: async () => ({ error: 'page unavailable' }) };
      return { ok: true, json: async () => ({ products: [{ id: `p${offset}`, name: `Sample ${offset}`, catalogNumber: `ABC${offset}`, variants: [] }], hasMore: offset === '0' }) };
    }
    return { ok: true, json: async () => ({ promotions: [], actorId: 'admin' }) };
  }));
  render(<PromotionsPage />);
  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  await screen.findByText(/ABC0 · Sample 0/);
  fireEvent.click(screen.getByRole('button', { name: '加载更多商品' }));
  await screen.findByText('page unavailable');
  fireEvent.click(screen.getByRole('button', { name: '重试商品查询' }));
  await screen.findByText(/ABC25 · Sample 25/);
  expect(offsets).toEqual(['0', '25', '25']);
});

it('requires confirmation before ending an activity and disables writes in read-only mode', async () => {
  const patches: Array<{ url: string; body: Record<string, unknown> }> = [];
  const activity = {
    id: 'act-end', name: 'Endable Activity', status: 'active',
    startsAt: '2030-01-01T00:00:00.000Z', endsAt: '2030-02-01T00:00:00.000Z',
    priority: 1, ruleVersion: 2, ruleDefinition: null, products: [],
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read', 'pricing.write'] });
    if (init?.method === 'PATCH') {
      patches.push({ url, body: JSON.parse(init.body as string) });
      return Response.json({ promotion: { ...activity, status: 'ended' } });
    }
    return Response.json({ promotions: [activity], actorId: 'admin' });
  }));

  render(<PromotionsPage />);
  await screen.findByText('Endable Activity');
  fireEvent.click(screen.getByRole('button', { name: '结束活动' }));
  await screen.findByText('确认结束促销活动？');
  expect(patches).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: '确认结束' }));
  await waitFor(() => expect(patches).toHaveLength(1));
  expect(patches[0].body).toMatchObject({ status: 'ended', expectedVersion: 2 });

  cleanup();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read'] });
    return Response.json({ promotions: [activity], actorId: 'admin' });
  }));
  render(<PromotionsPage />);
  await screen.findByText('Endable Activity');
  expect(screen.getByText(/定价只读权限/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '结束活动' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '+ 新建促销活动' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument();
});

it('displays, filters, creates, and updates promotion activity codes', async () => {
  const createdPayloads: Array<Record<string, unknown>> = [];
  const patchedPayloads: Array<Record<string, unknown>> = [];
  const existing = [
    {
      id: 'promo-1',
      code: 'PROMO-0001',
      name: '冬季大促',
      type: 'discount_rate',
      value: 0.8,
      status: 'paused',
      startsAt: '2030-01-01T00:00:00.000Z',
      endsAt: '2030-02-01T00:00:00.000Z',
      priority: 1,
      ruleVersion: 1,
      ruleDefinition: null,
      products: [{ productId: 'p1', variantId: null, groupKey: 'main', product: { id: 'p1', name: 'Sample', catalogNumber: 'ABC' }, variant: null }],
    },
    {
      id: 'promo-2',
      code: 'PROMO-0002',
      name: '新春礼包',
      type: 'discount_rate',
      value: 0.9,
      status: 'active',
      startsAt: '2030-01-01T00:00:00.000Z',
      endsAt: '2030-02-01T00:00:00.000Z',
      priority: 0,
      ruleVersion: 1,
      ruleDefinition: null,
      products: [],
    },
  ];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/api/admin/access')) return Response.json({ permissions: ['pricing.read', 'pricing.write'] });
    if (url.includes('/products?')) return Response.json({ products: [{ id: 'p1', name: 'Sample', catalogNumber: 'ABC', variants: [] }] });
    if (init?.method === 'POST') {
      createdPayloads.push(JSON.parse(init.body as string));
      return Response.json({ promotion: { ...existing[0], id: 'promo-3', code: 'Q1-SALE' } });
    }
    if (init?.method === 'PATCH') {
      patchedPayloads.push(JSON.parse(init.body as string));
      return Response.json({ promotion: existing[0] });
    }
    return Response.json({ promotions: existing, actorId: 'admin' });
  }));

  render(<PromotionsPage />);
  await screen.findByText('PROMO-0001');
  expect(screen.getByText('PROMO-0002')).toBeInTheDocument();

  const searchInput = screen.getByLabelText('搜索促销活动');
  fireEvent.change(searchInput, { target: { value: 'PROMO-0002' } });
  fireEvent.keyDown(searchInput, { key: 'Enter' });
  await waitFor(() => {
    expect(screen.queryByText('冬季大促')).not.toBeInTheDocument();
  });
  expect(screen.getByText('新春礼包')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));
  await screen.findByText('冬季大促');

  fireEvent.click(screen.getByRole('button', { name: '+ 新建促销活动' }));
  fireEvent.change(screen.getByLabelText('活动名称'), { target: { value: 'Q1 折扣' } });
  fireEvent.change(screen.getByLabelText('活动码'), { target: { value: 'q1-sale' } });
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2030-01-01T00:00' } });
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2030-01-15T00:00' } });
  fireEvent.change(screen.getByLabelText('搜索货号或商品名称'), { target: { value: 'ABC' } });
  fireEvent.click(await screen.findByRole('button', { name: /ABC · Sample · 商品本身/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(createdPayloads).toHaveLength(1));
  expect(createdPayloads[0]).toMatchObject({ name: 'Q1 折扣', code: 'Q1-SALE' });

  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  const codeInput = screen.getByLabelText('活动码');
  expect(codeInput).toHaveValue('PROMO-0001');
  fireEvent.change(codeInput, { target: { value: 'promo-0001-v2' } });
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(patchedPayloads).toHaveLength(1));
  expect(patchedPayloads[0]).toMatchObject({ code: 'PROMO-0001-V2', expectedVersion: 1 });
});
