import { NextRequest, NextResponse } from 'next/server';
import {
  RESEND_WEBHOOK_MAX_BODY_BYTES,
  applyResendWebhookEvent,
  parseResendWebhookSecrets,
  verifyResendWebhookSignature,
} from '@/lib/resend-webhook';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const secrets = parseResendWebhookSecrets(process.env.RESEND_WEBHOOK_SECRET);
  if (secrets.length === 0) {
    return NextResponse.json({ error: 'Resend webhook secret is not configured' }, { status: 503 });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (Buffer.byteLength(rawBody, 'utf8') > RESEND_WEBHOOK_MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  const svixId = request.headers.get('svix-id');
  const svixTimestamp = request.headers.get('svix-timestamp');
  const svixSignature = request.headers.get('svix-signature');

  const verified = verifyResendWebhookSignature({
    rawBody,
    svixId,
    svixTimestamp,
    svixSignature,
    secret: secrets,
  });
  if (!verified.ok) {
    return NextResponse.json({ error: 'Invalid webhook signature', reason: verified.reason }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  try {
    const result = await applyResendWebhookEvent(payload, svixId!.trim());
    return NextResponse.json(result);
  } catch (error) {
    console.error('[webhooks/resend] failed to apply event:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
