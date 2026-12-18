import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { getTrustedClientIp } from '@/lib/trusted-client-ip';
import { isMonitorRegion, type MonitorRegion } from './auth';

export const MAX_INFLIGHT_JOBS = 20;
export const MAX_QUEUE_SIZE = 50;
export const JOB_TTL_MS = 30_000;
export const WORKER_HEARTBEAT_TTL_MS = 20_000;
export const DEFAULT_WAIT_TIMEOUT_MS = 22_000;

const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_PER_IP = 60;
const RATE_LIMIT_GLOBAL = 120;
const PUBLIC_SUPPORT_RATE_LIMIT_PER_IP = 12;
const PUBLIC_SUPPORT_RATE_LIMIT_GLOBAL = 60;
const MAX_WAITERS = 20;
const FINISHED_TTL_MS = 120_000;
const MAX_FINISHED_JOBS = 500;
export const SUPPORT_FALLBACK = '抱歉，当前在线智能客服正在维护升级中，您可以直接回复“转人工”联系我们的客服专员，或发送邮件至 support@libereal.cn，我们会尽快为您处理。';
const BUSY_FALLBACK = '抱歉，当前在线智能客服较忙，请稍后再试。您也可以回复“转人工”，或发送邮件至 support@libereal.cn 联系我们。';

export const knocketOpenAiHeaders = {
  'Cache-Control': 'no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
};

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export function verifyKnocketRelayBearer(req: Request) {
  const configuredHash = process.env.KNOCKET_AI_RELAY_API_KEY_SHA256;
  const hash = configuredHash?.trim() ?? '';
  const disabled = { status: 503, code: 'KNOCKET_RELAY_DISABLED' } as const;
  if (configuredHash && !/^[a-f0-9]{64}$/i.test(hash)) return disabled;
  const key = process.env.KNOCKET_AI_RELAY_API_KEY?.trim();
  const expected = hash ? Buffer.from(hash, 'hex')
    : key && /^\S{24,}$/.test(key) ? digest(key) : null;
  if (!expected) return disabled;

  const token = req.headers.get('authorization')?.match(/^Bearer[ \t]+(\S+)$/i)?.[1];
  if (!token || token.length < 24 || !timingSafeEqual(digest(token), expected)) {
    return { status: 401, code: 'KNOCKET_RELAY_UNAUTHORIZED' } as const;
  }
  return null;
}

export function knocketOpenAiError(status: number, code: string, message: string, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  for (const [name, value] of Object.entries(knocketOpenAiHeaders)) responseHeaders.set(name, value);
  const type = status >= 500 ? 'server_error'
    : status === 401 ? 'authentication_error'
    : status === 429 ? 'rate_limit_error' : 'invalid_request_error';
  return Response.json({ error: { message, type, code } }, { status, headers: responseHeaders });
}

export function authorizeKnocketOpenAi(req: Request) {
  if (!consumeRateLimit(req)) {
    return knocketOpenAiError(429, 'KNOCKET_RELAY_RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' });
  }
  const failure = verifyKnocketRelayBearer(req);
  if (failure) {
    return knocketOpenAiError(failure.status, failure.code,
      failure.status === 401 ? 'Invalid relay credentials.' : 'The relay is unavailable.',
      failure.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : undefined);
  }
  return null;
}

const unboundedTextPartSchema = z.object({ type: z.literal('text'), text: z.string() });
const boundedTextPartSchema = z.object({ type: z.literal('text'), text: z.string().max(4000) });

const systemMessageSchema = z.object({
  role: z.enum(['system', 'developer']),
  content: z.union([z.string(), z.array(unboundedTextPartSchema)]).nullish(),
});

const userMessageSchema = z.object({
  role: z.literal('user'),
  content: z.union([
    z.string().max(4000),
    z.array(boundedTextPartSchema),
  ]).transform(value => typeof value === 'string' ? value : value.map(part => part.text).join(''))
    .pipe(z.string().max(4000)),
});

const assistantMessageSchema = z.object({
  role: z.literal('assistant'),
  content: z.union([
    z.string().max(4000),
    z.array(boundedTextPartSchema),
  ]).nullish().transform(value => value == null ? '' : typeof value === 'string' ? value : value.map(part => part.text).join(''))
    .pipe(z.string().max(4000)),
});

const messageSchema = z.union([systemMessageSchema, userMessageSchema, assistantMessageSchema]);

export const knocketChatCompletionSchema = z.object({
  model: z.string().min(1).max(128),
  messages: z.array(messageSchema).min(1).max(60)
    .transform(messages => messages.filter(
      (message): message is { role: 'user' | 'assistant'; content: string } =>
        message.role === 'user' || message.role === 'assistant',
    ))
    .refine(messages => messages.length >= 1 && messages.length <= 30)
    .refine(messages => messages.reduce((length, { content }) => length + content.length, 0) <= 24_000)
    .refine(messages => {
      const last = messages.at(-1);
      return last?.role === 'user' && last.content.trim().length > 0;
    }),
  stream: z.boolean().nullish(),
  stream_options: z.object({ include_usage: z.boolean().optional() }).nullish(),
  user: z.string().max(128).nullish(),
  max_tokens: z.number().int().positive().nullish(),
  max_completion_tokens: z.number().int().positive().nullish(),
  temperature: z.number().min(0).max(2).nullish(),
  top_p: z.number().min(0).max(1).nullish(),
  presence_penalty: z.number().min(-2).max(2).nullish(),
  frequency_penalty: z.number().min(-2).max(2).nullish(),
  n: z.number().int().min(1).max(128).nullish(),
  stop: z.union([z.string().max(4000), z.array(z.string().max(4000)).max(4)]).nullish(),
});

export function hasKnocketToolFields(input: unknown) {
  return input !== null && typeof input === 'object' && ['tools', 'functions', 'tool_choice', 'function_call']
    .some(field => Object.hasOwn(input, field));
}

function normalizeKnocketText(text: string) {
  return text.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
}

const secretPattern = /-----BEGIN|Bearer\s|eyJ[A-Za-z0-9_-]{3,}\.|sk-|gh[pousr]_|github_pat_|AIza|hbrain_v2_|[a-f0-9]{40,}/i;
const internalPattern = /进货价|采购价|采购成本|底价|最低售价|成本价|毛利率?|返点|返利|供应商报价|内部审批|内部游标|审批游标|动作哈希|\/api\/internal\/|\/api\/v2\/|search_local_quotes|list_local_rfqs|list_brand_suppliers|get_business_board|check_enterprise_mail/i;
const emailPattern = /[\p{L}\p{M}\p{N}_.!#$%&'*+\/=?^\x60{}|~-]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)*/gu;
const phonePattern = /(?<![A-Za-z\d+])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,4}\)[ .-]?)?\d(?:[ .-]?\d){6,14}(?![A-Za-z\d])/g;
const merckDotCatalogPattern = /^\d\.\d{5}\.\d{4}$/;
const casRegistryPattern = /^\d{2,7}-\d{2}-\d$/;
const chinaMobileLikePattern = /^1[3-9]\d{9}$/;

function isNonPhoneCatalogIdentifier(candidate: string): boolean {
  return merckDotCatalogPattern.test(candidate) || casRegistryPattern.test(candidate);
}

function isCatalogAllowlistEligible(candidate: string): boolean {
  if (candidate.startsWith('+') || candidate.startsWith('(')) return false;
  const compact = candidate.replace(/[ .-]/g, '');
  if (chinaMobileLikePattern.test(compact)) return false;
  return true;
}

export function findUnmatchedPhoneCandidates(text: string, messages: RelayInput['messages'] = []): string[] {
  const visible = stripReasoning(normalizeKnocketText(text))?.trim();
  if (!visible) return [];
  const userPhones = new Set(
    messages
      .filter(message => message.role === 'user')
      .flatMap(message => normalizeKnocketText(message.content).match(phonePattern) ?? []),
  );
  const matches = visible.match(phonePattern) ?? [];
  return [...new Set(
    matches.filter(phone =>
      !userPhones.has(phone)
      && !isNonPhoneCatalogIdentifier(phone)
      && isCatalogAllowlistEligible(phone),
    ),
  )];
}
const serviceEmails = new Set(Object.values(SERVICE_EMAILS).map(email => normalizeKnocketText(email).toLowerCase()));

function stripReasoning(text: string) {
  const tags = /<(\/?)(think|analysis|reasoning|tool_calls?|function_calls?)\b[^<>]*>/gi;
  const openTags: string[] = [];
  let offset = 0;
  let visible = '';
  for (const { 0: tag, 1: closing, 2: name, index } of text.matchAll(tags)) {
    if (openTags.length === 0) visible += text.slice(offset, index);
    offset = index + tag.length;
    if (closing) {
      if (openTags.pop() !== name.toLowerCase()) return null;
    } else {
      openTags.push(name.toLowerCase());
    }
  }
  if (openTags.length > 0) return null;
  visible += text.slice(offset);
  return /<\/?(?:think|analysis|reasoning|tool_calls?|function_calls?)\b/i.test(visible) ? null : visible;
}

type RelayInput = Pick<z.output<typeof knocketChatCompletionSchema>, 'model' | 'messages'>;

export function redactKnocketOutboundText(
  text: string,
  extraSecrets: readonly string[] = [],
  messages: RelayInput['messages'] = [],
  allowedCatalogNumbers: readonly string[] = [],
) {
  const visible = stripReasoning(normalizeKnocketText(text))?.trim();
  if (!visible || secretPattern.test(visible) || internalPattern.test(visible)) return SUPPORT_FALLBACK;
  for (const secret of extraSecrets) {
    const normalized = normalizeKnocketText(secret);
    if (secret.length >= 6 && normalized && visible.includes(normalized)) return SUPPORT_FALLBACK;
  }

  const userMessages = messages.filter(message => message.role === 'user')
    .map(message => normalizeKnocketText(message.content));
  const userEmails = new Set(userMessages.flatMap(content => content.toLowerCase().match(emailPattern) ?? []));
  const userPhones = new Set(userMessages.flatMap(content => content.match(phonePattern) ?? []));
  const allowedNumbers = new Set(allowedCatalogNumbers.map(item => normalizeKnocketText(item)).filter(Boolean));
  if ((visible.toLowerCase().match(emailPattern) ?? []).some(email => !serviceEmails.has(email) && !userEmails.has(email))
    || (visible.match(phonePattern) ?? []).some(phone =>
      !userPhones.has(phone)
      && !isNonPhoneCatalogIdentifier(phone)
      && !(isCatalogAllowlistEligible(phone) && allowedNumbers.has(phone)),
    )) return SUPPORT_FALLBACK;
  return visible.slice(0, 2000).toWellFormed();
}

export type KnocketWorkerReply = {
  replyText: string;
  status: 'answered' | 'escalated' | 'blocked' | 'fallback';
  category?: string;
};

type RelayResult = KnocketWorkerReply | {
  replyText: string;
  status: 'offline_fallback' | 'busy_fallback' | 'timeout_fallback' | 'aborted';
};

type PendingJob = RelayInput & {
  jobId: string;
  region: MonitorRegion;
  deadline: number;
  finish: (result: RelayResult) => void;
  claim?: { clientId: string; region: MonitorRegion; token: string };
};

type ClaimedJob = RelayInput & {
  jobId: string;
  claimedBy: string;
  region: MonitorRegion;
  claimToken: string;
  expiresAt: string;
};

type WorkerWaiter = {
  region: MonitorRegion;
  claim: () => void;
  finish: (job: ClaimedJob | null) => void;
};

type RelayState = {
  jobs: Map<string, PendingJob>;
  finished: Map<string, number>;
  waiters: Set<WorkerWaiter>;
  supportBridgeWaiters: Set<() => void>;
  lastHeartbeat: Partial<Record<MonitorRegion, number>>;
  requests: { ip: string; time: number }[];
  publicRequests: { ip: string; time: number }[];
};

declare global {
  var __liberealKnocketRelay: RelayState | undefined;
}

function relayState(): RelayState {
  return globalThis.__liberealKnocketRelay ??= {
    jobs: new Map(), finished: new Map(), waiters: new Set(), supportBridgeWaiters: new Set(),
    lastHeartbeat: {}, requests: [], publicRequests: [],
  };
}

function consumeSlidingWindowRateLimit(
  bucketKey: 'requests' | 'publicRequests',
  req: Request,
  perIpLimit: number,
  globalLimit: number,
) {
  const state = relayState();
  const time = Date.now();
  const clientIp = getTrustedClientIp(req);
  const ip = isIP(clientIp) ? clientIp : 'unknown';
  const active = state[bucketKey].filter(entry => entry.time > time - RATE_WINDOW_MS);
  state[bucketKey] = active;
  if (active.length >= globalLimit || active.filter(entry => entry.ip === ip).length >= perIpLimit) return false;
  active.push({ ip, time });
  return true;
}

function consumeRateLimit(req: Request) {
  return consumeSlidingWindowRateLimit('requests', req, RATE_LIMIT_PER_IP, RATE_LIMIT_GLOBAL);
}

/** Strict public rate limit for the same-origin storefront support endpoint. */
export function consumeStorefrontSupportRateLimit(req: Request) {
  return consumeSlidingWindowRateLimit(
    'publicRequests',
    req,
    PUBLIC_SUPPORT_RATE_LIMIT_PER_IP,
    PUBLIC_SUPPORT_RATE_LIMIT_GLOBAL,
  );
}

/** Returns whether a Mac Harness relay worker recently polled the active region. */
export function isRelayWorkerOnline(region = resolveRelayRegion()) {
  const heartbeat = relayState().lastHeartbeat[region];
  return heartbeat !== undefined && Date.now() - heartbeat < WORKER_HEARTBEAT_TTL_MS;
}

/** Wakes any long-polling Harness support-bridge worker waiting for Feishu outbound events. */
export function notifySupportBridgeEvent() {
  const state = relayState();
  for (const wake of [...state.supportBridgeWaiters]) {
    wake();
  }
}

/** Waits up to `waitMs` for a support-bridge event notification or abort signal. */
export function waitForSupportBridgeEvent(waitMs: number, signal: AbortSignal): Promise<void> {
  if (waitMs <= 0 || signal.aborted) return Promise.resolve();
  const state = relayState();
  if (state.supportBridgeWaiters.size >= MAX_WAITERS) return Promise.resolve();
  return new Promise(resolve => {
    const finish = () => {
      state.supportBridgeWaiters.delete(finish);
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, waitMs);
    state.supportBridgeWaiters.add(finish);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function waitTimeoutMs() {
  const value = process.env.KNOCKET_AI_RELAY_WAIT_MS?.trim();
  return value && /^\d+$/.test(value) ? Math.min(25_000, Math.max(1, Number(value))) : DEFAULT_WAIT_TIMEOUT_MS;
}

export function resolveRelayRegion(): MonitorRegion {
  const region = process.env.KNOCKET_AI_RELAY_REGION?.trim() || 'cn';
  return isMonitorRegion(region) ? region : 'cn';
}

function activeJobs(state: RelayState, now: number) {
  for (const job of state.jobs.values()) {
    if (job.deadline <= now) job.finish({ status: 'timeout_fallback', replyText: SUPPORT_FALLBACK });
  }
  for (const [jobId, expires] of state.finished) {
    if (expires <= now) state.finished.delete(jobId);
  }
  return [...state.jobs.values()];
}

export async function enqueueAndWait(
  input: RelayInput,
  signal: AbortSignal,
  region = resolveRelayRegion(),
  options?: { waitTimeoutMs?: number },
): Promise<RelayResult> {
  if (signal.aborted) return { status: 'aborted', replyText: SUPPORT_FALLBACK };
  const state = relayState();
  const now = Date.now();
  const heartbeat = state.lastHeartbeat[region];
  if (heartbeat === undefined || now - heartbeat >= WORKER_HEARTBEAT_TTL_MS) {
    return { status: 'offline_fallback', replyText: SUPPORT_FALLBACK };
  }

  const jobs = activeJobs(state, now);
  const inflight = jobs.filter(job => job.claim).length;
  if (inflight >= MAX_INFLIGHT_JOBS || jobs.length - inflight >= MAX_QUEUE_SIZE) {
    return { status: 'busy_fallback', replyText: BUSY_FALLBACK };
  }

  return new Promise(resolve => {
    const jobId = randomUUID();
    const configuredWaitMs = options?.waitTimeoutMs ?? waitTimeoutMs();
    const boundedWaitMs = Math.min(JOB_TTL_MS, Math.max(1, configuredWaitMs));
    const deadline = now + boundedWaitMs;
    const abort = () => finish({ status: 'aborted', replyText: SUPPORT_FALLBACK });
    const timer = setTimeout(() => finish({ status: 'timeout_fallback', replyText: SUPPORT_FALLBACK }), deadline - now);
    const finish = (result: RelayResult) => {
      if (!state.jobs.delete(jobId)) return;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (state.finished.size >= MAX_FINISHED_JOBS) {
        const oldest = state.finished.keys().next();
        if (!oldest.done) state.finished.delete(oldest.value);
      }
      state.finished.set(jobId, Date.now() + FINISHED_TTL_MS);
      resolve(result);
      // A finished claim frees a slot. Defer dispatch to avoid re-entering the expiry sweep.
      queueMicrotask(() => wakeWorkers(state));
    };
    state.jobs.set(jobId, { jobId, region, model: input.model, messages: input.messages, deadline, finish });
    signal.addEventListener('abort', abort, { once: true });
    wakeWorkers(state, region);
  });
}

function claimJob(state: RelayState, clientId: string, region: MonitorRegion): ClaimedJob | null {
  const jobs = activeJobs(state, Date.now());
  if (jobs.filter(job => job.claim).length >= MAX_INFLIGHT_JOBS) return null;
  const job = jobs.find(job => !job.claim && job.region === region);
  if (!job) return null;

  const claimToken = randomBytes(24).toString('hex');
  job.claim = { clientId, region, token: claimToken };
  return {
    jobId: job.jobId, model: job.model, messages: job.messages, claimedBy: clientId, region, claimToken,
    expiresAt: new Date(job.deadline).toISOString(),
  };
}

function wakeWorkers(state: RelayState, region?: MonitorRegion) {
  for (const waiter of state.waiters.values()) {
    if (region === undefined || waiter.region === region) waiter.claim();
  }
}

export async function claimNextJob(clientId: string, region: MonitorRegion, waitMs: number, signal: AbortSignal) {
  if (signal.aborted) return null;
  const state = relayState();
  state.lastHeartbeat[region] = Date.now();
  const job = claimJob(state, clientId, region);
  if (job || waitMs === 0 || state.waiters.size >= MAX_WAITERS) return job;

  return new Promise<ClaimedJob | null>(resolve => {
    const abort = () => finish(null);
    const timer = setTimeout(abort, waitMs);
    const finish = (claimed: ClaimedJob | null) => {
      state.waiters.delete(waiter);
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      resolve(claimed);
    };
    const waiter = {
      region,
      finish,
      claim: () => {
        const claimed = claimJob(state, clientId, region);
        if (claimed) finish(claimed);
      },
    };
    state.waiters.add(waiter);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export function peekJobMessages(
  clientId: string, region: MonitorRegion, jobId: string, claimToken: string,
): RelayInput['messages'] | null {
  const state = relayState();
  const job = state.jobs.get(jobId);
  if (!job) return null;
  if (job.claim?.clientId !== clientId || job.claim.region !== region
    || !timingSafeEqual(digest(job.claim.token), digest(claimToken))) {
    return null;
  }
  return job.messages;
}

export function completeJob(
  clientId: string, region: MonitorRegion, jobId: string, claimToken: string, payload: KnocketWorkerReply,
  extraSecrets: readonly string[] = [],
  allowedCatalogNumbers: readonly string[] = [],
) {
  const state = relayState();
  const now = Date.now();
  activeJobs(state, now);
  if (state.finished.has(jobId)) return { status: 409, code: 'knocket_job_closed' } as const;
  const job = state.jobs.get(jobId);
  if (!job) return { status: 404, code: 'knocket_job_not_found' } as const;
  if (job.claim?.clientId !== clientId || job.claim.region !== region
    || !timingSafeEqual(digest(job.claim.token), digest(claimToken))) {
    return { status: 403, code: 'knocket_claim_forbidden' } as const;
  }

  const replyText = redactKnocketOutboundText(payload.replyText, [
    ...extraSecrets, process.env.KNOCKET_AI_RELAY_API_KEY?.trim() ?? '', job.claim.token,
  ], job.messages, allowedCatalogNumbers);
  job.finish({ ...payload, replyText });
  return { status: 200, completedAt: new Date(now).toISOString() } as const;
}

export function resetKnocketRelayForTest() {
  const state = globalThis.__liberealKnocketRelay;
  if (!state) return;
  for (const waiter of state.waiters.values()) waiter.finish(null);
  for (const wake of [...state.supportBridgeWaiters]) wake();
  for (const job of state.jobs.values()) job.finish({ status: 'aborted', replyText: SUPPORT_FALLBACK });
  delete globalThis.__liberealKnocketRelay;
}
