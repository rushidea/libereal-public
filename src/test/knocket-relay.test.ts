// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as catalog } from '@/app/api/internal/harness/knocket/public-catalog/route';
import { GET as kb } from '@/app/api/internal/harness/knocket/public-kb/route';
import { GET as poll, HEAD as pollHead } from '@/app/api/internal/harness/knocket/poll/route';
import { POST as reply } from '@/app/api/internal/harness/knocket/reply/route';
import { KNOCKET_SCOPES, type HarnessToolScope, type MonitorRegion } from '@/lib/harness-tools/auth';
import { knocketPublicKbQuerySchema, queryPublicCustomerKb } from '@/lib/harness-tools/knocket-public-kb';
import {
  claimNextJob, completeJob, enqueueAndWait, MAX_INFLIGHT_JOBS, MAX_QUEUE_SIZE, redactKnocketOutboundText,
  resetKnocketRelayForTest, SUPPORT_FALLBACK, WORKER_HEARTBEAT_TTL_MS,
} from '@/lib/harness-tools/knocket-relay';
import { SUPERVISOR_STAGING_ORIGIN as origin } from '@/lib/harness-tools/supervisor-grant';
import { prisma } from '@/lib/prisma';
import { ProductSearchService } from '@/lib/product-search';

vi.mock('@/lib/product-search', () => ({ ProductSearchService: { search: vi.fn() } }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    product: { findMany: vi.fn().mockResolvedValue([]) },
    brand: { findMany: vi.fn(async () => []) },
    transientEntry: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/data/help-faqs', () => ({
  helpFaqs: [{ q: 'Sample shipping', a: 'Sample support ships this week.' }],
}));
vi.mock('@/data/support-faqs', () => ({
  supportFaqs: [{ category: 'Sample Category', items: [
    { q: 'Support Options', a: 'PUBLIC response' },
    { q: 'Second entry', a: 'Public support ' + '🧪'.repeat(500) },
    { q: 'Support only', a: 'Other details' },
  ] }],
}));
vi.mock('@/data/experiment-faqs', () => ({
  experimentFaqCategories: [{ name: 'Example category', faqs: [{ q: 'Public page', a: 'Other support' }] }],
}));
vi.mock('@/data/payment-methods', () => ({
  ORDER_PAYMENT_METHODS: [{ value: 'sample', label: 'Sample payment', description: 'Public payment notes' }],
}));
vi.mock('@/data/serviceEmails', () => ({
  SERVICE_EMAILS: { support: 'support@example.invalid', sales: 'sales@example.invalid', legal: 'legal@example.invalid' },
}));
vi.mock('@/data/legal-documents', () => ({
  LEGAL_DOCUMENT_SEEDS: [
    { id: 'sample-legal', title: 'Public terms', sitePath: '/sample-terms', description: 'Sample summary',
      published: true, showOnLegalPage: true, fileName: 'internal.pdf', version: 'synthetic-version' },
    { id: 'sample-draft', title: 'Draft', published: false, showOnLegalPage: true },
    { id: 'sample-hidden', title: 'Hidden', published: true, showOnLegalPage: false },
  ],
}));

const clients = ['synthetic-worker-a', 'synthetic-worker-b'];
const workerKey = (client: string) => 'synthetic-test-key-' + client;
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const chatInput = { model: 'libereal-cs-v1', messages: [{ role: 'user' as const, content: 'Hello' }] };
const harnessPrefix = '/api/internal/harness/knocket/';

function configureWorkers(scopes: readonly HarnessToolScope[] = KNOCKET_SCOPES, allowedRegions: MonitorRegion[] = ['cn']) {
  vi.stubEnv('AUTH_URL', origin);
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG_PATH', undefined);
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true, environment: 'staging',
    clients: clients.map(clientId => ({
      clientId, tokenSha256: digest(workerKey(clientId)), scopes,
      allowedRegions, expiresAt: new Date(Date.now() + 300_000).toISOString(),
    })),
  }));
}

function harnessRequest(path: string, { client = clients[0], region = 'cn', headers = {}, body, signal }: {
  client?: string | null; region?: MonitorRegion; headers?: Record<string, string>; body?: string; signal?: AbortSignal;
} = {}) {
  return new NextRequest(origin + harnessPrefix + path, {
    method: body === undefined ? 'GET' : 'POST',
    body,
    signal,
    headers: {
      ...(client ? { 'x-libereal-harness-token': workerKey(client), 'x-libereal-harness-client-id': client,
        'x-libereal-harness-env': 'staging', 'x-libereal-harness-region': region } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
  });
}

type Claim = { jobId: string; claimToken: string };
function sendReply(job: Claim, replyText = 'Public answer', client = clients[0], region: MonitorRegion = 'cn') {
  return reply(harnessRequest('reply', { client, region,
    body: JSON.stringify({ jobId: job.jobId, claimToken: job.claimToken, replyText, status: 'answered' }) }));
}

async function workerClaim(region: MonitorRegion = 'cn') {
  const response = await poll(harnessRequest('poll', { region }));
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const { job } = await response.json();
  expect(job).toMatchObject({ jobId: expect.any(String), claimToken: expect.stringMatching(/^[a-f0-9]{48}$/),
    claimedBy: clients[0], region });
  return job;
}

beforeEach(() => {
  configureWorkers();
  vi.stubEnv('KNOCKET_AI_RELAY_REGION', undefined);
  vi.stubEnv('KNOCKET_AI_RELAY_WAIT_MS', undefined);
});

afterEach(() => {
  resetKnocketRelayForTest();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Internal support relay queue and redaction', () => {
  it('falls back in less than 500ms without a live worker heartbeat', async () => {
    const start = performance.now();
    const result = await enqueueAndWait(chatInput, new AbortController().signal);
    expect(performance.now() - start).toBeLessThan(500);
    expect(result.status).toBe('offline_fallback');
    expect(result.replyText).toContain('在线智能客服正在维护升级中');

    vi.useFakeTimers();
    expect((await poll(harnessRequest('poll?waitMs=0'))).status).toBe(200);
    vi.advanceTimersByTime(WORKER_HEARTBEAT_TTL_MS);
    expect((await enqueueAndWait(chatInput, new AbortController().signal)).status).toBe('offline_fallback');
  });

  it('times out a claimed job and rejects late replies', async () => {
    vi.useFakeTimers();
    vi.stubEnv('KNOCKET_AI_RELAY_WAIT_MS', '100');
    const claim = workerClaim();
    const pending = enqueueAndWait(chatInput, new AbortController().signal);
    const job = await claim;
    await vi.advanceTimersByTimeAsync(100);
    const result = await pending;
    expect(result.status).toBe('timeout_fallback');
    expect(result.replyText).toContain('转人工');
    expect((await sendReply(job)).status).toBe(409);
  });

  it('clamps configured waits to 25 seconds', async () => {
    vi.useFakeTimers();
    vi.stubEnv('KNOCKET_AI_RELAY_WAIT_MS', '300000');
    const signal = new AbortController().signal;
    await claimNextJob(clients[0], 'cn', 0, signal);
    const settled = vi.fn();
    const result = enqueueAndWait(chatInput, signal).then(settled);
    await vi.advanceTimersByTimeAsync(24_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith({ status: 'timeout_fallback', replyText: expect.any(String) });
    await result;
  });

  it('rejects an unknown job, wrong token, wrong client and completed claim replay', async () => {
    const claim = workerClaim();
    const pending = enqueueAndWait(chatInput, new AbortController().signal);
    const job = await claim;
    expect((await sendReply({ ...job, jobId: randomUUID() })).status).toBe(404);
    expect((await sendReply({ ...job, claimToken: '0'.repeat(48) })).status).toBe(403);
    expect((await sendReply(job, 'Wrong worker', clients[1])).status).toBe(403);
    expect((await sendReply(job)).status).toBe(200);
    expect((await pending).replyText).toBe('Public answer');
    expect((await sendReply(job)).status).toBe(409);
  });

  it.each([undefined, 'invalid-region', ' intl '])('binds the job to the configured relay region %s', async configured => {
    vi.stubEnv('KNOCKET_AI_RELAY_REGION', configured);
    configureWorkers(KNOCKET_SCOPES, ['cn', 'intl']);
    const target = configured === ' intl ' ? 'intl' : 'cn';
    const other = target === 'cn' ? 'intl' : 'cn';
    const controller = new AbortController();
    const otherPoll = poll(harnessRequest('poll', { region: other, signal: controller.signal }));
    const offline = await enqueueAndWait(chatInput, new AbortController().signal);
    expect(offline.replyText).toBe(SUPPORT_FALLBACK);

    await poll(harnessRequest('poll?waitMs=0', { region: target }));
    const pending = enqueueAndWait(chatInput, new AbortController().signal);
    const job = await workerClaim(target);
    const forbidden = await sendReply(job, 'Wrong region', clients[0], other);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: 'knocket_claim_forbidden' });
    expect((await sendReply(job, 'Public answer', clients[0], target)).status).toBe(200);
    expect((await pending).replyText).toBe('Public answer');
    controller.abort();
    expect((await (await otherPoll).json()).job).toBeNull();
  });

  it('keeps replay tombstones for two minutes', async () => {
    vi.useFakeTimers();
    const claim = workerClaim();
    const pending = enqueueAndWait(chatInput, new AbortController().signal);
    const job = await claim;
    expect((await sendReply(job)).status).toBe(200);
    await pending;
    vi.advanceTimersByTime(119_999);
    expect((await sendReply(job)).status).toBe(409);
    vi.advanceTimersByTime(1);
    expect((await sendReply(job)).status).toBe(404);
  });

  it('evicts the oldest tombstone when the finished-job history reaches 500 entries', async () => {
    const { signal } = new AbortController();
    const recentJobs = [];
    for (let index = 0; index < 501; index++) {
      await claimNextJob(clients[0], 'cn', 0, signal);
      const pending = enqueueAndWait(chatInput, signal);
      const job = await claimNextJob(clients[0], 'cn', 0, signal);
      if (!job) throw new Error('Expected a claimed job');
      if (index < 2) recentJobs.push(job);
      expect(completeJob(clients[0], 'cn', job.jobId, job.claimToken, { replyText: 'Public answer', status: 'answered' }).status).toBe(200);
      await pending;
    }
    expect((await sendReply(recentJobs[0])).status).toBe(404);
    expect((await sendReply(recentJobs[1])).status).toBe(409);
  });

  it('drops cancelled pollers and closes jobs when a caller aborts', async () => {
    const abortedWorker = new AbortController();
    const cancelledPoll = poll(harnessRequest('poll', { signal: abortedWorker.signal }));
    abortedWorker.abort();
    expect(await (await cancelledPoll).json()).toMatchObject({ ok: true, job: null });

    await poll(harnessRequest('poll?waitMs=0'));
    const caller = new AbortController();
    const pending = enqueueAndWait(chatInput, caller.signal);
    const job = await workerClaim();
    caller.abort();
    expect((await pending).status).toBe('aborted');
    expect((await sendReply(job)).status).toBe(409);
  });

  it('caps long pollers at twenty and frees a slot when a poll is cancelled', async () => {
    vi.useFakeTimers();
    const controllers = Array.from({ length: 21 }, () => new AbortController());
    const waiting = controllers.slice(0, 20).map(({ signal }) => claimNextJob(clients[0], 'cn', 1_000, signal));
    const last = controllers[20];
    expect(await claimNextJob(clients[0], 'cn', 1_000, last.signal)).toBeNull();
    controllers[0].abort();
    expect(await waiting[0]).toBeNull();
    const resumed = claimNextJob(clients[0], 'cn', 1_000, last.signal);
    const controller = new AbortController();
    const queued = enqueueAndWait(chatInput, controller.signal);
    expect(await waiting[1]).not.toBeNull();
    controllers.slice(2, 20).forEach(poller => poller.abort());
    const next = enqueueAndWait(chatInput, controller.signal);
    expect(await resumed).not.toBeNull();
    controller.abort();
    await Promise.all([...waiting, queued, next]);
  });

  it('bounds the queued and claimed job counts', async () => {
    const controller = new AbortController();
    const { signal } = controller;
    await claimNextJob(clients[0], 'cn', 0, signal);
    const queued = Array.from({ length: MAX_QUEUE_SIZE }, () => enqueueAndWait(chatInput, signal));
    expect((await enqueueAndWait(chatInput, signal)).status).toBe('busy_fallback');

    for (let index = 0; index < MAX_INFLIGHT_JOBS; index++) {
      expect(await claimNextJob(clients[0], 'cn', 0, signal)).not.toBeNull();
    }
    expect(await claimNextJob(clients[0], 'cn', 0, signal)).toBeNull();
    expect((await enqueueAndWait(chatInput, signal)).status).toBe('busy_fallback');

    controller.abort();
    expect(new Set((await Promise.all(queued)).map(result => result.status))).toEqual(new Set(['aborted']));
    expect(await claimNextJob(clients[0], 'cn', 0, new AbortController().signal)).toBeNull();
  });

  it('removes balanced reasoning and tool blocks and bounds clean replies', () => {
    const text = '＜think＞hidden <analysis>nested</analysis></think>'
      + '<reasoning>trace</reasoning><tool_calls>sk-synthetic</tool_calls><function_call>secret</function_call>Ｖisible';
    expect(redactKnocketOutboundText(text)).toBe('Visible');
    expect(redactKnocketOutboundText('🧪'.repeat(2000))).toHaveLength(2000);
  });

  it.each([
    'ｓｋ\u200b－synthetic', 'eyJabc.', 'hbrain_v2_synthetic', 'f'.repeat(40),
    'Ｂｅａｒｅｒ\u2060 synthetic-credential', 'ghp_synthetic', 'ghs_synthetic', 'github_pat_synthetic', 'AIzaSynthetic',
    '-----BEGIN', 'extra-secret', 'ex\u202etra-secret',
    '进货价: 123元', '采购\u200b价 456', '采购成本', '底价为 300', '最低售价', '成本价', '毛利：20%',
    '返点', '返利', '供应商报价', '内部审批', '内部游标', '审批游标', '动作哈希',
    '/api/internal/sample', '/api/v2/sample', 'search_local_quotes', 'list_local_rfqs', 'list_brand_suppliers',
    'get_business_board', 'check_enterprise_mail',
    '＜th\u200bink＞unfinished', '</think>', '<analysis unfinished', '<reasoning>mixed</think>',
    '<tool_call>unfinished', '</function_calls', 'other＠example.invalid', '内部人员@示例.invalid', 'agent@intranet',
    '１３８\u200b００００１００１',
    '+1 (202) 555-0101', '010-55550101', 'tel:13800001002',
  ])('replaces the whole reply containing %s', sensitive => {
    expect(redactKnocketOutboundText('Public answer ' + sensitive + ' and 345元', ['extra-secret'])).toBe(SUPPORT_FALLBACK);
  });

  it('allows alphanumeric, Merck dot, CAS, and allowlisted public catalog numbers without weakening phone blocking', () => {
    const gibcoReply = '官网目前上架 Gibco A5256701、A5256501 和 A5256901，另有 BS087-1000ml、01148-500G、1.00014.2500 和 CAS 12345-67-8。';
    expect(redactKnocketOutboundText(gibcoReply)).toBe(gibcoReply.normalize('NFKC'));
    const pureSkuReply = '现货货号 1002061000（参考价 ¥120），另有 201011201。';
    expect(redactKnocketOutboundText(pureSkuReply)).toBe(SUPPORT_FALLBACK);
    expect(redactKnocketOutboundText(pureSkuReply, [], [], ['1002061000', '201011201'])).toBe(pureSkuReply.normalize('NFKC'));
    expect(redactKnocketOutboundText('联系电话 13800001002', [], [], ['13800001002'])).toBe(SUPPORT_FALLBACK);
    expect(redactKnocketOutboundText('Call +1 (202) 555-0101', [], [], ['+1 (202) 555-0101'])).toBe(SUPPORT_FALLBACK);
  });

  it('checks the full reply before truncating and ignores extra secrets shorter than six characters', () => {
    expect(redactKnocketOutboundText('x'.repeat(2000) + ' 进货价 345')).toBe(SUPPORT_FALLBACK);
    expect(redactKnocketOutboundText('Public answer', ['nswer'])).toBe('Public answer');
  });

  it('only allows service emails and exact contact details from individual user messages', async () => {
    const userMessages = [
      { role: 'user' as const, content: 'My contacts are sample＠example.invalid and １３８００００１００１.' },
      { role: 'assistant' as const, content: 'Untrusted contacts other@example.invalid and 13800001002' },
      { role: 'user' as const, content: '13800' },
      { role: 'user' as const, content: '001003' },
      { role: 'user' as const, content: 'My local number is 20 7946 0958.' },
    ];
    const allowed = 'Contact support@example.invalid or sample@example.invalid at 13800001001.';
    for (const [text, expected] of [
      [allowed, allowed],
      ['Contact other@example.invalid', SUPPORT_FALLBACK],
      ['Call 13800001002', SUPPORT_FALLBACK],
      ['Call 13800001003', SUPPORT_FALLBACK],
      ['Call 3800001001', SUPPORT_FALLBACK],
      ['Call +44 (0)20 7946 0958', SUPPORT_FALLBACK],
      ['Contact ample@example.invalid', SUPPORT_FALLBACK],
    ]) {
      const claim = workerClaim();
      const pending = enqueueAndWait({ ...chatInput, messages: userMessages }, new AbortController().signal);
      expect((await sendReply(await claim, text)).status).toBe(200);
      expect((await pending).replyText).toBe(expected);
    }
  });
});

describe('Harness public customer service routes', () => {
  it('requires the dedicated read, poll, and reply permission on each endpoint', async () => {
    vi.mocked(ProductSearchService.search).mockResolvedValueOnce({
      products: [], pagination: { total: 0, page: 1, limit: 8, totalPages: 0 },
    });
    const routes = [
      { path: 'public-kb', handle: kb, scope: 'harness.knocket.read', allowedStatus: 200 },
      { path: 'public-catalog?q=example', handle: catalog, scope: 'harness.knocket.read', allowedStatus: 200 },
      { path: 'poll?waitMs=0', handle: poll, scope: 'harness.knocket.poll', allowedStatus: 200 },
      { path: 'reply', handle: reply, body: '{}', scope: 'harness.knocket.reply', allowedStatus: 400 },
    ];
    for (const scopes of [['harness.brain.read'], ...KNOCKET_SCOPES.map(scope => [scope])] as const) {
      configureWorkers(scopes);
      for (const { path, handle, body, scope, allowedStatus } of routes) {
        const response = await handle(harnessRequest(path, { body }));
        const allowed = scopes.some(granted => granted === scope);
        expect(response.status).toBe(allowed ? allowedStatus : 403);
        if (!allowed) expect(await response.json()).toEqual({ error: 'monitor_machine_rejected' });
      }
    }
    expect(ProductSearchService.search).toHaveBeenCalledOnce();
  });

  it('fails closed for all scoped routes without credentials, region access, or config', async () => {
    const routes = [
      { path: 'public-kb', handle: kb }, { path: 'public-catalog?q=example', handle: catalog },
      { path: 'poll?waitMs=0', handle: poll }, { path: 'reply', handle: reply, body: '{}' },
    ];
    for (const { path, handle, body } of routes) {
      const unauthenticated = await handle(harnessRequest(path, { client: null, body }));
      expect(unauthenticated.status).toBe(401);
      expect(unauthenticated.headers.get('cache-control')).toBe('private, no-store');
      for (const region of ['intl', 'unknown']) {
        const forbidden = await handle(harnessRequest(path, { headers: { 'x-libereal-harness-region': region }, body }));
        expect(forbidden.status).toBe(403);
      }
    }
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', undefined);
    expect((await kb(harnessRequest('public-kb'))).status).toBe(503);
    expect(ProductSearchService.search).not.toHaveBeenCalled();
  });

  it('rejects duplicate, unknown, invalid and body-bearing GET parameters', async () => {
    for (const [handle, path] of [
      [kb, 'public-kb?q=a&q=b'], [kb, 'public-kb?limit=1e1'], [kb, 'public-kb?extra=1'],
      [catalog, 'public-catalog?q=%20'], [catalog, 'public-catalog?limit=1'],
      [catalog, 'public-catalog?brand=a&brand=b'], [catalog, 'public-catalog?q=a&limit=21'],
      [poll, 'poll?waitMs=-1'], [poll, 'poll?waitMs=15001'], [poll, 'poll?waitMs=1&waitMs=2'],
    ] as const) {
      expect((await handle(harnessRequest(path))).status, path).toBe(400);
    }
    expect((await kb(harnessRequest('public-kb', { headers: { 'content-length': '1' } }))).status).toBe(400);
    expect((await kb(harnessRequest('public-kb', { headers: { 'transfer-encoding': 'chunked' } }))).status).toBe(400);
    expect(ProductSearchService.search).not.toHaveBeenCalled();
  });

  it('rejects HEAD on the poll endpoint without registering a heartbeat', async () => {
    const response = pollHead();
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    expect((await enqueueAndWait(chatInput, new AbortController().signal)).status).toBe('offline_fallback');
  });

  it('requires bounded JSON for reply', async () => {
    expect((await reply(harnessRequest('reply', { body: '{}', headers: { 'content-type': 'text/plain' } }))).status).toBe(415);
    expect((await reply(harnessRequest('reply', { body: 'a'.repeat(32_769) }))).status).toBe(413);
    expect((await reply(harnessRequest('reply', { body: '{}' }))).status).toBe(400);
  });

  it('filters and scores KB matches and keeps only published legal metadata', async () => {
    const response = await kb(harnessRequest('public-kb?q=PuBlIc+SUPPORT&category=SAMPLE+CATEGORY&limit=1'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true, observedAt: expect.any(String), total: 2,
      items: [{ category: 'Sample Category', question: 'Support Options', answer: 'PUBLIC response' }],
    });
    expect(queryPublicCustomerKb({ q: 'unmatched term' })).toEqual({ items: [], total: 0 });
    expect(queryPublicCustomerKb({ q: 'second' }).items[0].answer.length).toBeLessThanOrEqual(800);
    expect(queryPublicCustomerKb({ category: '法律文档' }).items).toEqual([{
      category: '法律文档', question: 'Public terms', answer: 'Sample summary',
      id: 'sample-legal', title: 'Public terms', sitePath: '/sample-terms', description: 'Sample summary',
    }]);
    expect(knocketPublicKbQuerySchema.safeParse({ limit: 21 }).success).toBe(false);
    expect(knocketPublicKbQuerySchema.safeParse({ unknown: 1 }).success).toBe(false);
    expect(queryPublicCustomerKb({ q: '请问你们官网有哪些付款方式' }).items).toEqual([
      expect.objectContaining({ category: '付款方式', question: 'Sample payment' }),
    ]);
  });

  it('enriches public catalog entries with non-sensitive technical detail fields only', async () => {
    const product = {
      id: 'sample-detail-1', catalogNumber: 'L267', name: 'Lipid Peroxidation Probe', brand: 'DOJINDO', brandRecordId: null, subBrand: null,
      category: '化学试剂', spec: '200tests', host: null, target: null, hazardous: false, loginOnly: false, leadTime: '1-2天',
      pricingMode: 'fixed', price: 1355, originalPrice: null, promotionalPrice: null, promotion: false,
      inStock: true, stockQuantity: 999, costPrice: 100, minimumSalePrice: 500,
      matchedSuppliers: ['secret-supplier'], hasHistoricalPurchase: false,
      imageUrl: null, subcategory: '分子探针', applications: ['IF'], reactivity: ['Human'], variants: [],
    };
    vi.mocked(ProductSearchService.search).mockResolvedValueOnce({
      products: [product], pagination: { page: 1, limit: 8, total: 1, totalPages: 1 },
    });
    vi.mocked(prisma.product.findMany).mockResolvedValueOnce([{
      id: 'sample-detail-1',
      description: 'DOJINDO probe details',
      productUsage: 'Cell staining',
      concentration: '1 mM in DMSO',
      storageTemp: '-20℃',
      storageBuffer: null,
      casNumber: '217075-36-0',
      specificity: null,
      purity: '>=95%',
      molecularWeight: null,
      speciesReactivity: null,
    }] as never);

    const response = await catalog(harnessRequest('public-catalog?catalogNumber=L267'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.items[0]).toMatchObject({
      id: 'sample-detail-1',
      catalogNumber: 'L267',
      subcategory: '分子探针',
      applications: ['IF'],
      reactivity: ['Human'],
      description: 'DOJINDO probe details',
      productUsage: 'Cell staining',
      concentration: '1 mM in DMSO',
      storageTemp: '-20℃',
      casNumber: '217075-36-0',
      purity: '>=95%',
    });
    expect(body.items[0]).not.toHaveProperty('costPrice');
    expect(body.items[0]).not.toHaveProperty('minimumSalePrice');
    expect(body.items[0]).not.toHaveProperty('stockQuantity');
    expect(body.items[0]).not.toHaveProperty('matchedSuppliers');
  });

  it('queries storefront search and projects only public product, price and variant fields', async () => {
    const product = {
      id: 'sample-1', catalogNumber: 'DEMO-1', name: 'Sample product', brand: 'Sample', brandRecordId: null, subBrand: null,
      category: 'Supplies', spec: '1 unit', host: null, target: null, hazardous: false, loginOnly: false, leadTime: '3 days',
      pricingMode: 'fixed', price: 15, originalPrice: null, promotionalPrice: null, promotion: false,
      inStock: true, stockQuantity: 999, costPrice: 1, minimumSalePrice: 3,
      matchedSuppliers: ['synthetic-hidden'], hasHistoricalPurchase: true,
      imageUrl: null, subcategory: null, applications: [], reactivity: [],
      variants: [{ id: 'sample-variant', catalogNumber: 'DEMO-2', spec: '2 units', price: 18, costPrice: 2, stockQuantity: 333 },
        { catalogNumber: 'DEMO-3', spec: null, price: 20 }],
    };
    vi.mocked(ProductSearchService.search).mockImplementation(async () => ({
      products: [product], pagination: { page: 1, limit: 8, total: 12, totalPages: 2 },
    }));
    const response = await catalog(harnessRequest('public-catalog?q=Sample&brand=Sample&catalogNumber=DEMO'));
    expect(response.status).toBe(200);
    expect(ProductSearchService.search).toHaveBeenCalledWith({
      keyword: 'Sample', brands: ['Sample'], catalogNumbers: ['DEMO'], limit: 8,
    }, { scope: 'storefront' });
    expect(await response.json()).toEqual({
      ok: true, total: 12, observedAt: expect.any(String),
      items: [{
        id: 'sample-1', catalogNumber: 'DEMO-1', name: 'Sample product', brand: 'Sample', subBrand: null,
        category: 'Supplies', spec: '1 unit', host: null, target: null, hazardous: false, leadTime: '3 days',
        displayPrice: { salePrice: 18, strikethroughPrice: null, isPromo: false, hasPrice: true },
        variants: [{ id: 'sample-variant', catalogNumber: 'DEMO-2', spec: '2 units' },
          { id: null, catalogNumber: 'DEMO-3', spec: null }],
      }],
    });
  });

  it('relays viewingProduct/selfOrders context and allows verified own tracking numbers while still redacting phones and costs', async () => {
    const signal = new AbortController().signal;
    // Register live worker heartbeat
    expect(await claimNextJob(clients[0], 'cn', 0, signal)).toBeNull();

    const waitJob = workerClaim('cn');
    const answerPromise = enqueueAndWait(
      {
        model: 'libereal-cs-v1',
        messages: [{ role: 'user', content: '我的订单发货了吗，运单号是多少？' }],
        context: {
          viewingProduct: 'L267',
          entryPath: '/products/L267',
          signedIn: true,
          selfOrders: [{
            orderId: 'ORD-SELF-001',
            status: 'shipped',
            createdAt: '2026-12-28T08:00:00.000Z',
            itemCount: 2,
            itemSkus: ['L267'],
            invoiceIssued: true,
            shipments: [{
              carrier: '中通快递',
              trackingNumber: '75890123456789',
              status: 'shipped',
              displayStage: 'in_transit',
              latestRemark: '快件已到达南京转运中心',
              shippedAt: '2026-12-28T10:00:00.000Z',
              deliveredAt: null,
            }],
          }],
        },
      },
      signal,
      'cn',
    );

    const job = await waitJob;
    expect(job.context).toMatchObject({
      viewingProduct: 'L267',
      entryPath: '/products/L267',
      signedIn: true,
      selfOrders: [expect.objectContaining({ orderId: 'ORD-SELF-001', invoiceIssued: true })],
    });

    // Verified numeric self-order tracking number 75890123456789 must pass without false phone redaction
    const replyRes = await sendReply(job, '您的订单 ORD-SELF-001 已由中通快递发出，运单号 75890123456789，电子发票已开具。');
    expect(replyRes.status).toBe(200);
    const result = await answerPromise;
    expect(result.status).toBe('answered');
    expect(result.replyText).toContain('75890123456789');
    expect(result.replyText).toContain('ORD-SELF-001');

    // Unverified mobile number or cost leak must still be redacted even if present in context/reply
    const waitJob2 = workerClaim('cn');
    const answerPromise2 = enqueueAndWait(
      {
        model: 'libereal-cs-v1',
        messages: [{ role: 'user', content: '再问一下' }],
        context: {
          signedIn: true,
          selfOrders: [{
            orderId: 'ORD-SELF-001',
            status: 'shipped',
            createdAt: '2026-12-28T08:00:00.000Z',
            itemCount: 1,
            itemSkus: ['L267'],
            invoiceIssued: false,
            shipments: [{
              carrier: '顺丰',
              trackingNumber: '13812345678',
              status: 'shipped',
              displayStage: null,
              latestRemark: null,
              shippedAt: null,
              deliveredAt: null,
            }],
          }],
        },
      },
      signal,
      'cn',
    );
    const job2 = await waitJob2;
    await sendReply(job2, '请联系快递员 13812345678 查询。');
    const result2 = await answerPromise2;
    expect(result2.replyText).toBe(SUPPORT_FALLBACK);

    // Landlines, 400 hotlines, and free-text phones in trackingNumber must NEVER enter allowlist
    const waitJob3 = workerClaim('cn');
    const answerPromise3 = enqueueAndWait(
      {
        model: 'libereal-cs-v1',
        messages: [{ role: 'user', content: '查快递电话' }],
        context: {
          signedIn: true,
          selfOrders: [{
            orderId: 'ORD-SELF-001',
            status: 'shipped',
            createdAt: '2026-12-28T08:00:00.000Z',
            itemCount: 1,
            itemSkus: ['L267'],
            invoiceIssued: false,
            shipments: [
              { carrier: '顺丰', trackingNumber: '010-55550101', status: 'shipped', displayStage: null, latestRemark: null, shippedAt: null, deliveredAt: null },
              { carrier: '顺丰', trackingNumber: '400-800-1234', status: 'shipped', displayStage: null, latestRemark: null, shippedAt: null, deliveredAt: null },
              { carrier: '顺丰', trackingNumber: '司机张师傅 13800138000', status: 'shipped', displayStage: null, latestRemark: null, shippedAt: null, deliveredAt: null },
            ],
          }],
        },
      },
      signal,
      'cn',
    );
    const job3 = await waitJob3;
    await sendReply(job3, '请拨打 010-55550101 或 400-800-1234 核实。');
    const result3 = await answerPromise3;
    expect(result3.replyText).toBe(SUPPORT_FALLBACK);
  });
});
