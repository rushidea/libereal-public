import { NextResponse } from 'next/server';
import { readPendingOAuthLinkCookie } from '@/lib/account-linking';

export async function GET() {
  const pending = await readPendingOAuthLinkCookie();

  if (!pending || pending.mode !== 'register') {
    return NextResponse.json({ pending: null });
  }

  return NextResponse.json({
    pending: {
      provider: pending.provider,
      oauthEmail: pending.oauthEmail ?? null,
      oauthName: pending.oauthName ?? null,
      oauthImage: pending.oauthImage ?? null,
      emailVerifiedByProvider: pending.provider === 'google' && Boolean(pending.oauthEmail),
    },
  });
}
