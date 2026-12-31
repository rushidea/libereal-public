import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  isValidKycDocType,
  KYC_CAPTURE_SESSION_TTL_MINUTES,
} from '@/lib/kyc';
import { hashKycCaptureToken } from '@/lib/kyc-storage';

function resolveRequestOrigin(req: NextRequest): string {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost) {
    const proto = forwardedProto || (forwardedHost.startsWith('localhost') || forwardedHost.startsWith('127.') ? 'http' : 'https');
    return `${proto}://${forwardedHost}`;
  }
  return new URL(req.url).origin;
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { docType?: unknown; triggerContext?: unknown };
  const docType = isValidKycDocType(body.docType) ? body.docType : null;
  const triggerContext = typeof body.triggerContext === 'string'
    && ['register_complete', 'checkout_credit', 'account_settings'].includes(body.triggerContext)
    ? body.triggerContext
    : 'account_settings';

  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashKycCaptureToken(token);
  const expiresAt = new Date(Date.now() + KYC_CAPTURE_SESSION_TTL_MINUTES * 60 * 1000);

  const captureSession = await prisma.kycCaptureSession.create({
    data: {
      userId,
      tokenHash,
      docType,
      triggerContext,
      status: 'waiting',
      expiresAt,
    },
    select: { id: true, expiresAt: true },
  });

  const mobilePath = `/kyc/capture?token=${encodeURIComponent(token)}`;
  const fullUrl = `${resolveRequestOrigin(req)}${mobilePath}`;
  const qrDataUrl = await QRCode.toDataURL(fullUrl, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: 'M',
  });

  return NextResponse.json({
    sessionId: captureSession.id,
    mobilePath,
    qrDataUrl,
    expiresAt: captureSession.expiresAt.toISOString(),
  });
}
