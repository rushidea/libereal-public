// @vitest-environment node
import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { POST } from '@/app/api/webhooks/resend/route';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const RAW_KEY = Buffer.from('test-resend-webhook-secret-key-32b').toString('base64');
const SECRET = `whsec_${RAW_KEY}`;
const SECOND_KEY = Buffer.from('test-resend-second-account-key-32b').toString('base64');
const SECOND_SECRET = `whsec_${SECOND_KEY}`;
const OTHER_ENV_KEY = Buffer.from('test-other-env-webhook-key-32bytes').toString('base64');
const OTHER_ENV_SECRET = `whsec_${OTHER_ENV_KEY}`;

function signPayload(rawBody: string, svixId: string, svixTimestamp: string, secret = SECRET): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = createHmac('sha256', key)
    .update(`${svixId}.${svixTimestamp}.${rawBody}`)
    .digest('base64');
  return `v1,${sig}`;
}

function makeWebhookRequest(
  payload: unknown,
  options?: { svixId?: string; svixTimestamp?: string; svixSignature?: string; omitHeaders?: boolean },
): NextRequest {
  const rawBody = JSON.stringify(payload);
  const svixId = options?.svixId ?? 'msg_svix_1';
  const svixTimestamp = options?.svixTimestamp ?? String(Math.floor(Date.now() / 1000));
  const svixSignature = options?.svixSignature ?? signPayload(rawBody, svixId, svixTimestamp);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!options?.omitHeaders) {
    headers['svix-id'] = svixId;
    headers['svix-timestamp'] = svixTimestamp;
    headers['svix-signature'] = svixSignature;
  }
  return new NextRequest('http://localhost:3000/api/webhooks/resend', {
    method: 'POST',
    headers,
    body: rawBody,
  });
}

describe('POST /api/webhooks/resend', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    clearAllTables(getTestDb());
    vi.stubEnv('RESEND_WEBHOOK_SECRET', SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('fails closed with 503 when RESEND_WEBHOOK_SECRET is not configured', async () => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', '');
    const res = await POST(makeWebhookRequest({ type: 'email.delivered', data: { email_id: 're_1' } }));
    expect(res.status).toBe(503);
  });

  it('rejects missing headers, invalid HMAC signatures, and stale timestamps with 401', async () => {
    const missing = await POST(makeWebhookRequest({ type: 'email.delivered', data: { email_id: 're_1' } }, { omitHeaders: true }));
    expect(missing.status).toBe(401);

    const badSig = await POST(makeWebhookRequest(
      { type: 'email.delivered', data: { email_id: 're_1' } },
      { svixSignature: 'v1,invalid-signature==' },
    ));
    expect(badSig.status).toBe(401);

    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const stale = await POST(makeWebhookRequest(
      { type: 'email.delivered', data: { email_id: 're_1' } },
      { svixTimestamp: staleTs },
    ));
    expect(stale.status).toBe(401);
  });

  it('updates matching log, guards idempotency and out-of-order events, and stores sanitized bounce detail', async () => {
    const log = await prisma.emailDeliveryLog.create({
      data: {
        eventType: 'quote.published',
        provider: 'resend',
        status: 'accepted',
        recipients: JSON.stringify(['buyer@example.com']),
        recipientSearch: 'buyer@example.com',
        subject: '报价通知',
        providerMessageId: 're_track_1',
      },
    });

    // 1. delivered updates status
    const deliveredRes = await POST(makeWebhookRequest({
      type: 'email.delivered',
      data: { email_id: 're_track_1' },
    }, { svixId: 'svix_evt_1' }));
    expect(deliveredRes.status).toBe(200);
    expect(await deliveredRes.json()).toMatchObject({ ok: true, matched: true, updated: 1, status: 'delivered' });

    const afterDelivered = await prisma.emailDeliveryLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(afterDelivered.webhookStatus).toBe('delivered');
    expect(afterDelivered.webhookEventId).toBe('svix_evt_1');
    expect(afterDelivered.webhookUpdatedAt).toBeTruthy();

    // 2. duplicate svix-id is idempotent
    const dupRes = await POST(makeWebhookRequest({
      type: 'email.delivered',
      data: { email_id: 're_track_1' },
    }, { svixId: 'svix_evt_1' }));
    expect(await dupRes.json()).toMatchObject({ ok: true, matched: true, updated: 0, skippedDuplicate: 1 });

    // 3. out-of-order email.sent after email.delivered does NOT regress
    const sentRes = await POST(makeWebhookRequest({
      type: 'email.sent',
      data: { email_id: 're_track_1' },
    }, { svixId: 'svix_evt_2' }));
    expect(await sentRes.json()).toMatchObject({ ok: true, matched: true, updated: 0 });
    expect((await prisma.emailDeliveryLog.findUniqueOrThrow({ where: { id: log.id } })).webhookStatus).toBe('delivered');

    // 4. bounced overrides non-terminal status and keeps original send status=accepted
    const bounceRes = await POST(makeWebhookRequest({
      type: 'email.bounced',
      data: {
        email_id: 're_track_1',
        bounce: {
          type: 'Permanent',
          subType: 'General',
          message: 'Mailbox full https://isp.example/help?token=supersecret',
        },
      },
    }, { svixId: 'svix_evt_3' }));
    expect(await bounceRes.json()).toMatchObject({ ok: true, matched: true, updated: 1, status: 'bounced' });
    const afterBounce = await prisma.emailDeliveryLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(afterBounce.status).toBe('accepted');
    expect(afterBounce.webhookStatus).toBe('bounced');
    expect(afterBounce.webhookDetail).toContain('Permanent');
    expect(afterBounce.webhookDetail).not.toContain('supersecret');

    // 5. delivered after bounced does NOT downgrade
    await POST(makeWebhookRequest({
      type: 'email.delivered',
      data: { email_id: 're_track_1' },
    }, { svixId: 'svix_evt_4' }));
    expect((await prisma.emailDeliveryLog.findUniqueOrThrow({ where: { id: log.id } })).webhookStatus).toBe('bounced');
  });

  it('returns 200 matched:false for unknown providerMessageId', async () => {
    const res = await POST(makeWebhookRequest({
      type: 'email.delivered',
      data: { email_id: 're_unknown_999' },
    }, { svixId: 'svix_unknown' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, matched: false, updated: 0 });
  });

  it('supports comma-separated multi-account secrets while rejecting other environments and blank separators', async () => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', ' , ');
    const blankRes = await POST(makeWebhookRequest({ type: 'email.delivered', data: { email_id: 're_multi_1' } }));
    expect(blankRes.status).toBe(503);

    vi.stubEnv('RESEND_WEBHOOK_SECRET', `${SECRET}, ${SECOND_SECRET}`);
    const log1 = await prisma.emailDeliveryLog.create({
      data: {
        eventType: 'admin.order_created',
        provider: 'resend',
        status: 'accepted',
        recipients: JSON.stringify(['ops@example.com']),
        recipientSearch: 'ops@example.com',
        subject: 'Notify account email',
        providerMessageId: 're_multi_1',
      },
    });
    const log2 = await prisma.emailDeliveryLog.create({
      data: {
        eventType: 'business_letter.dispatched',
        channel: 'business_letter',
        provider: 'resend',
        status: 'accepted',
        recipients: JSON.stringify(['supplier@example.com']),
        recipientSearch: 'supplier@example.com',
        subject: 'Business account email',
        providerMessageId: 're_multi_2',
      },
    });

    const ts = String(Math.floor(Date.now() / 1000));
    const payload1 = { type: 'email.delivered', data: { email_id: 're_multi_1' } };
    const res1 = await POST(makeWebhookRequest(payload1, {
      svixId: 'svix_multi_1',
      svixTimestamp: ts,
      svixSignature: signPayload(JSON.stringify(payload1), 'svix_multi_1', ts, SECRET),
    }));
    expect(res1.status).toBe(200);
    expect((await prisma.emailDeliveryLog.findUniqueOrThrow({ where: { id: log1.id } })).webhookStatus).toBe('delivered');

    const payload2 = { type: 'email.delivered', data: { email_id: 're_multi_2' } };
    const res2 = await POST(makeWebhookRequest(payload2, {
      svixId: 'svix_multi_2',
      svixTimestamp: ts,
      svixSignature: signPayload(JSON.stringify(payload2), 'svix_multi_2', ts, SECOND_SECRET),
    }));
    expect(res2.status).toBe(200);
    expect((await prisma.emailDeliveryLog.findUniqueOrThrow({ where: { id: log2.id } })).webhookStatus).toBe('delivered');

    const payloadWrong = { type: 'email.delivered', data: { email_id: 're_multi_1' } };
    const resWrong = await POST(makeWebhookRequest(payloadWrong, {
      svixId: 'svix_multi_wrong',
      svixTimestamp: ts,
      svixSignature: signPayload(JSON.stringify(payloadWrong), 'svix_multi_wrong', ts, OTHER_ENV_SECRET),
    }));
    expect(resWrong.status).toBe(401);
  });
});
