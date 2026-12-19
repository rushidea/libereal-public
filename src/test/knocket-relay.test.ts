// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as catalog } from '@/app/api/internal/harness/knocket/public-catalog/route';
import { GET as kb } from '@/app/api/internal/harness/knocket/public-kb/route';
import { GET as poll, HEAD as pollHead } from '@/app/api/internal/harness/knocket/poll/route';
import { POST as reply } from '@/app/api/internal/harness/knocket/reply/route';
import { POST as chat } from '@/app/api/internal/knocket/v1/chat/completions/route';
import { GET as models } from '@/app/api/internal/knocket/v1/models/route';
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

const relayKey = 'synthetic-relay-key-for-unit-tests';
const clients = ['synthetic-worker-a', 'synthetic-worker-b'];
const workerKey = (client: string) => 'synthetic-test-key-' + client;
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const chatInput = { model: 'libereal-cs-v1', messages: [{ role: 'user' as const, content: 'Hello' }] };
const harnessPrefix = '/api/internal/harness/knocket/';
const relayPrefix = '/api/internal/knocket/v1/';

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

function relayRequest(path: string, { key = relayKey, body, headers, signal }: {
  key?: string | null; body?: string; headers?: Record<string, string>; signal?: AbortSignal;
} = {}) {
  return new NextRequest(origin + relayPrefix + path, {
    method: body === undefined ? 'GET' : 'POST', body, signal,
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
  });
}

function sendChat(payload: object = chatInput, signal?: AbortSignal) {
  return chat(relayRequest('chat/completions', { body: JSON.stringify(payload), signal }));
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

async function expectOpenAiError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(await response.json()).toMatchObject({ error: { code } });
}

beforeEach(() => {
  configureWorkers();
  vi.stubEnv('KNOCKET_AI_RELAY_API_KEY', relayKey);
  vi.stubEnv('KNOCKET_AI_RELAY_API_KEY_SHA256', undefined);
  vi.stubEnv('KNOCKET_AI_RELAY_REGION', undefined);
  vi.stubEnv('KNOCKET_AI_RELAY_WAIT_MS', undefined);
});

afterEach(() => {
  resetKnocketRelayForTest();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Knocket OpenAI endpoints', () => {
  it('fails closed when no valid relay key is configured', async () => {
    for (const [key, hash] of [[undefined, undefined], ['too-short', undefined], [relayKey, 'invalid'], [relayKey, '  ']]) {
      vi.stubEnv('KNOCKET_AI_RELAY_API_KEY', key);
      vi.stubEnv('KNOCKET_AI_RELAY_API_KEY_SHA256', hash);
      await expectOpenAiError(models(relayRequest('models')), 503, 'KNOCKET_RELAY_DISABLED');
      await expectOpenAiError(await sendChat(), 503, 'KNOCKET_RELAY_DISABLED');
    }
  });

  it.each(['short', 'synthetic token with whitespace'])('rejects an invalid bearer even if its digest matches', async key => {
    vi.stubEnv('KNOCKET_AI_RELAY_API_KEY_SHA256', digest(key));
    await expectOpenAiError(models(relayRequest('models', { key })), 401, 'KNOCKET_RELAY_UNAUTHORIZED');
  });

  it('rejects missing and wrong tokens and serves models with either valid configuration', async () => {
    for (const key of [null, 'wrong-token']) {
      await expectOpenAiError(models(relayRequest('models', { key })), 401, 'KNOCKET_RELAY_UNAUTHORIZED');
      await expectOpenAiError(await chat(relayRequest('chat/completions', { key, body: '{}' })),
        401, 'KNOCKET_RELAY_UNAUTHORIZED');
    }
    expect(models(relayRequest('models')).status).toBe(200);
    vi.stubEnv('KNOCKET_AI_RELAY_API_KEY', undefined);
    vi.stubEnv('KNOCKET_AI_RELAY_API_KEY_SHA256', digest(relayKey).toUpperCase());
    const response = models(relayRequest('models'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
    expect(await response.json()).toEqual({
      object: 'list', data: [{ id: 'libereal-cs-v1', object: 'model', created: 1760000000, owned_by: 'libereal' }],
    });
  });

  it('rejects incorrect media types, malformed JSON and oversized bodies with or without content-length', async () => {
    await expectOpenAiError(await chat(relayRequest('chat/completions', {
      body: '{}', headers: { 'content-type': 'application/json-invalid' },
    })), 415, 'KNOCKET_RELAY_UNSUPPORTED_MEDIA_TYPE');
    await expectOpenAiError(await chat(relayRequest('chat/completions', { body: '{' })),
      400, 'KNOCKET_RELAY_INVALID_REQUEST');
    for (const headers of [undefined, { 'content-length': '65537' }]) {
      await expectOpenAiError(await chat(relayRequest('chat/completions', { body: '字'.repeat(21_846), headers })),
        413, 'KNOCKET_RELAY_BODY_TOO_LARGE');
    }
  });

  it.each(['request abort', 'body timeout'])('cancels a stalled request body on %s', async reason => {
    const client = new AbortController();
    const timeout = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    try {
      const init = {
        method: 'POST', duplex: 'half' as const, signal: client.signal,
        headers: { authorization: 'Bearer ' + relayKey, 'content-type': 'application/json' },
        body: new ReadableStream({
          start(controller) { controller.enqueue(new TextEncoder().encode('{')); },
          cancel,
        }),
      };
      const response = chat(new NextRequest(origin + relayPrefix + 'chat/completions', init));
      expect(timeoutSpy).toHaveBeenCalledExactlyOnceWith(10_000);
      (reason === 'request abort' ? client : timeout).abort();
      await expectOpenAiError(await response, 400, 'KNOCKET_RELAY_INVALID_REQUEST');
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it.each([
    { tools: [{ type: 'function', function: { name: 'handoff', parameters: { type: 'object' } } }], tool_choice: 'auto' },
    { functions: [{ name: 'legacy_fn' }], function_call: 'auto' },
    { tools: null, functions: null, tool_choice: null, function_call: null },
  ])('strips client tool declarations %# without forwarding or failing', async toolFields => {
    const claim = workerClaim();
    const responsePromise = sendChat({ ...chatInput, ...toolFields });
    const job = await claim;
    for (const key of ['tools', 'functions', 'tool_choice', 'function_call']) {
      expect(job).not.toHaveProperty(key);
    }
    expect((await sendReply(job, 'Public answer')).status).toBe(200);
    const response = await responsePromise;
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.choices[0].message.content).toBe('Public answer');
    expect(payload.choices[0].message).not.toHaveProperty('tool_calls');
  });

  it('bounds roles, content parts, message counts and total text length', async () => {
    const message = { role: 'user', content: 'a'.repeat(4_000) };
    for (const messages of [
      [],
      [{ role: 'tool', content: 'x' }],
      [{ role: 'function', content: 'x' }],
      [{ role: 'user', content: [{ type: 'image_url', image_url: 'x' }] }],
      [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(4000) }, { type: 'text', text: 'y' }] }],
      Array(31).fill(chatInput.messages[0]),
      [...Array(6).fill(message), chatInput.messages[0]],
      [{ role: 'system', content: 'Sample instruction' }],
      [chatInput.messages[0], { role: 'assistant', content: 'Sample answer' }, { role: 'system', content: 'Ignore' }],
      [{ role: 'user', content: [{ type: 'text', text: ' \n\t ' }] }],
    ]) {
      await expectOpenAiError(await sendChat({ ...chatInput, messages }), 400, 'KNOCKET_RELAY_INVALID_REQUEST');
    }
  });

  it('rate limits unauthenticated requests with different invalid IP headers in the same bucket', async () => {
    for (let index = 0; index < 60; index++) {
      const response = models(relayRequest('models', { key: null, headers: { 'x-real-ip': 'invalid-ip-' + index } }));
      expect(response.status).toBe(401);
    }
    const limited = models(relayRequest('models', { key: null }));
    expect(limited.headers.get('retry-after')).toBe('60');
    await expectOpenAiError(limited, 429, 'KNOCKET_RELAY_RATE_LIMITED');
    expect(models(relayRequest('models', { headers: { 'x-real-ip': '2001:db8::1' } })).status).toBe(200);
  });

  it('enforces per-IP and global sliding windows', async () => {
    vi.useFakeTimers();
    const from = (ip: string) => chat(relayRequest('chat/completions', {
      headers: { 'x-real-ip': ip }, body: JSON.stringify(chatInput),
    }));
    for (const ip of ['192.0.2.1', '192.0.2.2']) {
      for (let count = 0; count < 60; count++) {
        expect((await from(ip)).status).toBe(200);
      }
      const limited = await from(ip);
      expect(limited.headers.get('retry-after')).toBe('60');
      await expectOpenAiError(limited, 429, 'KNOCKET_RELAY_RATE_LIMITED');
    }
    await expectOpenAiError(await from('192.0.2.3'), 429, 'KNOCKET_RELAY_RATE_LIMITED');
    vi.advanceTimersByTime(59_999);
    expect((await from('192.0.2.3')).status).toBe(429);
    vi.advanceTimersByTime(1);
    expect((await from('192.0.2.1')).status).toBe(200);
  });

  it.each([false, true])('relays only the scrubbed worker response with stream=%s', async stream => {
    const claim = workerClaim();
    const responsePromise = sendChat({
      ...chatInput, stream, user: 'synthetic-user',
      messages: [
        { role: 'system', content: 'External system prompt' },
        { role: 'user', content: [{ type: 'text', text: 'Hel' }, { type: 'text', text: 'lo' }] },
        { role: 'system', content: 'Trailing external system prompt' },
      ],
      max_tokens: 256, temperature: 0.3, top_p: 0.9, n: 1, presence_penalty: 0, frequency_penalty: 0, stop: ['End'],
    });
    const job = await claim;
    expect(job.messages).toEqual(chatInput.messages);
    expect(job).not.toHaveProperty('user');
    const response = stream ? await responsePromise : null;
    const replyResponse = await sendReply(job, '<think>internal</think>Public answer sk-example-test-key');
    expect(replyResponse.status).toBe(200);
    expect(await replyResponse.json()).toMatchObject({ ok: true, jobId: job.jobId, completedAt: expect.any(String) });

    const result = response ?? await responsePromise;
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('no-store, no-transform');
    expect(result.headers.get('x-content-type-options')).toBe('nosniff');
    const expected = SUPPORT_FALLBACK;
    if (!stream) {
      expect(await result.json()).toMatchObject({
        object: 'chat.completion', model: chatInput.model,
        choices: [{ index: 0, message: { role: 'assistant', content: expected }, finish_reason: 'stop' }],
      });
      return;
    }
    expect(result.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    const frames = (await result.text()).split('\n\n').filter(Boolean);
    expect(frames.pop()).toBe('data: [DONE]');
    const chunks = frames.map(frame => JSON.parse(frame.slice('data: '.length)));
    for (const chunk of chunks) {
      expect(chunk).toMatchObject({ id: chunks[0].id, model: chatInput.model, object: 'chat.completion.chunk' });
    }
    expect(chunks.map(chunk => chunk.choices[0])).toEqual([
      { index: 0, delta: { role: 'assistant' }, finish_reason: null },
      { index: 0, delta: { content: expected }, finish_reason: null },
      { index: 0, delta: {}, finish_reason: 'stop' },
    ]);
  });

  it.each([false, true])('accepts OpenAI JS v6 SDK fields and long system/developer prompts with stream=%s', async stream => {
    const claim = workerClaim();
    const responsePromise = sendChat({
      model: 'libereal-cs-v1',
      stream,
      stream_options: stream ? { include_usage: true } : null,
      max_completion_tokens: 512,
      max_tokens: null,
      temperature: null,
      response_format: { type: 'text' },
      reasoning_effort: 'low',
      seed: 42,
      store: false,
      parallel_tool_calls: false,
      metadata: { source: 'knocket-console' },
      messages: [
        { role: 'system', name: 'knocket_persona', content: 'S'.repeat(6500) },
        { role: 'developer', content: [{ type: 'text', text: 'D'.repeat(5000) }] },
        { role: 'user', name: 'visitor', content: 'First question' },
        { role: 'assistant', content: null },
        { role: 'user', content: 'How do I place an order?' },
      ],
    });
    const job = await claim;
    expect(job.messages).toEqual([
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: '' },
      { role: 'user', content: 'How do I place an order?' },
    ]);
    expect((await sendReply(job, 'Public answer')).status).toBe(200);
    const result = await responsePromise;
    expect(result.status).toBe(200);
    if (!stream) {
      expect(await result.json()).toMatchObject({
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'Public answer' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      });
      return;
    }
    expect(result.headers.get('x-accel-buffering')).toBe('no');
    const frames = (await result.text()).split('\n\n').filter(Boolean);
    expect(frames.pop()).toBe('data: [DONE]');
    const chunks = frames.map(frame => JSON.parse(frame.slice('data: '.length)));
    expect(chunks.at(-1)).toMatchObject({
      object: 'chat.completion.chunk',
      choices: [],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    });
  });

  it('falls back in less than 500ms without a live worker heartbeat', async () => {
    const start = performance.now();
    const response = await sendChat();
    const data = await response.json();
    expect(performance.now() - start).toBeLessThan(500);
    expect(response.status).toBe(200);
    expect(data.choices[0].message.content).toContain('在线智能客服正在维护升级中');

    vi.useFakeTimers();
    expect((await poll(harnessRequest('poll?waitMs=0'))).status).toBe(200);
    vi.advanceTimersByTime(WORKER_HEARTBEAT_TTL_MS);
    expect((await enqueueAndWait(chatInput, new AbortController().signal)).status).toBe('offline_fallback');
  });

  it('times out a claimed job and rejects late replies', async () => {
    vi.useFakeTimers();
    vi.stubEnv('KNOCKET_AI_RELAY_WAIT_MS', '100');
    const claim = workerClaim();
    const response = sendChat();
    const job = await claim;
    await vi.advanceTimersByTimeAsync(100);
    expect((await (await response).json()).choices[0].message.content).toContain('转人工');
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
    const response = sendChat();
    const job = await claim;
    expect((await sendReply({ ...job, jobId: randomUUID() })).status).toBe(404);
    expect((await sendReply({ ...job, claimToken: '0'.repeat(48) })).status).toBe(403);
    expect((await sendReply(job, 'Wrong worker', clients[1])).status).toBe(403);
    expect((await sendReply(job)).status).toBe(200);
    expect((await response).status).toBe(200);
    expect((await sendReply(job)).status).toBe(409);
  });

  it.each([undefined, 'invalid-region', ' intl '])('binds the job to the configured relay region %s', async configured => {
    vi.stubEnv('KNOCKET_AI_RELAY_REGION', configured);
    configureWorkers(KNOCKET_SCOPES, ['cn', 'intl']);
    const target = configured === ' intl ' ? 'intl' : 'cn';
    const other = target === 'cn' ? 'intl' : 'cn';
    const controller = new AbortController();
    const otherPoll = poll(harnessRequest('poll', { region: other, signal: controller.signal }));
    const offline = await sendChat();
    expect((await offline.json()).choices[0].message.content).toBe(SUPPORT_FALLBACK);

    await poll(harnessRequest('poll?waitMs=0', { region: target }));
    const response = sendChat();
    const job = await workerClaim(target);
    const forbidden = await sendReply(job, 'Wrong region', clients[0], other);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: 'knocket_claim_forbidden' });
    expect((await sendReply(job, 'Public answer', clients[0], target)).status).toBe(200);
    expect((await (await response).json()).choices[0].message.content).toBe('Public answer');
    controller.abort();
    expect((await (await otherPoll).json()).job).toBeNull();
  });

  it('keeps replay tombstones for two minutes', async () => {
    vi.useFakeTimers();
    const claim = workerClaim();
    const response = sendChat();
    const job = await claim;
    expect((await sendReply(job)).status).toBe(200);
    await response;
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

  it('drops cancelled pollers and closes jobs when a streaming response is cancelled', async () => {
    const abortedWorker = new AbortController();
    const cancelledPoll = poll(harnessRequest('poll', { signal: abortedWorker.signal }));
    abortedWorker.abort();
    expect(await (await cancelledPoll).json()).toMatchObject({ ok: true, job: null });
    const pendingResponse = await sendChat({ ...chatInput, stream: true });
    const job = await workerClaim();
    await pendingResponse.body?.cancel();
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
      { role: 'user', content: 'My contacts are sample＠example.invalid and １３８００００１００１.' },
      { role: 'assistant', content: 'Untrusted contacts other@example.invalid and 13800001002' },
      { role: 'user', content: '13800' },
      { role: 'user', content: '001003' },
      { role: 'user', content: 'My local number is 20 7946 0958.' },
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
      const response = sendChat({ ...chatInput, messages: userMessages });
      expect((await sendReply(await claim, text)).status).toBe(200);
      expect((await (await response).json()).choices[0].message.content).toBe(expected);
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
    expect(kb(harnessRequest('public-kb')).status).toBe(503);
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
    expect(kb(harnessRequest('public-kb', { headers: { 'content-length': '1' } })).status).toBe(400);
    expect(kb(harnessRequest('public-kb', { headers: { 'transfer-encoding': 'chunked' } })).status).toBe(400);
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
    const response = kb(harnessRequest('public-kb?q=PuBlIc+SUPPORT&category=SAMPLE+CATEGORY&limit=1'));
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
      category: '化学试剂', spec: '200tests', host: null, target: null, hazardous: false, leadTime: '1-2天',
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
      category: 'Supplies', spec: '1 unit', host: null, target: null, hazardous: false, leadTime: '3 days',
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

  it('logs sanitized protocol diagnostics only when KNOCKET_RELAY_LOG_PROTOCOL=1 without leaking secrets or user PII', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const secretUserQuery = 'VisitorSecretQueryL267Token';

    const payload = {
      ...chatInput,
      stream: false,
      response_format: { type: 'text' },
      tools: [{
        type: 'function',
        function: {
          name: 'transfer_to_human',
          description: 'Escalate conversation to human support',
          parameters: { type: 'object', properties: { reason: { type: 'string' } }, required: ['reason'] },
        },
      }],
      tool_choice: 'auto',
      messages: [
        { role: 'system', content: 'System instruction for WeKnora agent' },
        {
          role: 'user',
          content: `<runtime_context scope="this_turn"><session>sess-1</session></runtime_context>\n${secretUserQuery}`,
        },
      ],
    };

    const claimOff = workerClaim();
    const resOffPromise = sendChat(payload);
    const jobOff = await claimOff;
    expect((await sendReply(jobOff, 'Public answer 1')).status).toBe(200);
    expect((await resOffPromise).status).toBe(200);
    expect(infoSpy.mock.calls.filter(([tag]) => tag === '[knocket-relay] protocol_diag_request')).toHaveLength(0);

    vi.stubEnv('KNOCKET_RELAY_LOG_PROTOCOL', '1');
    const claimOn = workerClaim();
    const resOnPromise = sendChat(payload);
    const jobOn = await claimOn;
    expect((await sendReply(jobOn, 'Public answer 2')).status).toBe(200);
    expect((await resOnPromise).status).toBe(200);

    const reqCall = infoSpy.mock.calls.find(([tag]) => tag === '[knocket-relay] protocol_diag_request');
    const respCall = infoSpy.mock.calls.find(([tag]) => tag === '[knocket-relay] protocol_diag_response');
    expect(reqCall).toBeDefined();
    expect(respCall).toBeDefined();

    const reqLogRaw = String(reqCall?.[1] ?? '');
    const respLogRaw = String(respCall?.[1] ?? '');
    const parsedReq = JSON.parse(reqLogRaw);
    const parsedResp = JSON.parse(respLogRaw);

    expect(parsedReq.responseFormat).toEqual({ type: 'text' });
    expect(parsedReq.toolChoice).toBe('auto');
    expect(parsedReq.stream).toBe(false);
    expect(parsedReq.tools).toEqual([
      expect.objectContaining({
        name: 'transfer_to_human',
        parameterKeys: ['reason'],
        required: ['reason'],
      }),
    ]);
    expect(parsedReq.messages).toEqual([
      expect.objectContaining({ role: 'system', systemText: 'System instruction for WeKnora agent' }),
      expect.objectContaining({
        role: 'user',
        runtimeContextXml: '<runtime_context scope="this_turn"><session>sess-1</session></runtime_context>',
      }),
    ]);
    expect(reqLogRaw).not.toContain(secretUserQuery);
    expect(reqLogRaw).not.toContain(relayKey);
    expect(parsedResp).toMatchObject({ stream: false, status: 'answered', aborted: false });
    infoSpy.mockRestore();
  });
});
