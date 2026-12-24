import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-auth/react', () => ({ signIn: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  startAuthentication: vi.fn(),
}));
vi.mock('@/lib/auth-helpers', () => ({ isGoogleLoginEnabled: () => true }));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => <header data-testid="header" /> }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => <nav data-testid="mobile-nav" /> }));
vi.mock('@/components/TurnstileWidget', () => ({ default: () => <div data-testid="turnstile" /> }));

import LoginClient from '@/app/login/LoginClient';

describe('LoginClient OAuth and passkey button layout', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('defaults to email login tab and aligns Google, WeChat, and passkey buttons inside quick login tab', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ available: true }), { status: 200 })));

    render(<LoginClient />);

    expect(screen.getByLabelText('邮箱')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: '快捷登录' }));

    const googleButton = screen.getByRole('button', { name: '使用 Google 登录' });
    const wechatButton = screen.getByRole('button', { name: /使用微信/ });
    const passkeyButton = screen.getByRole('button', { name: '使用通行密钥登录' });

    const container = googleButton.parentElement;
    expect(container).not.toBeNull();
    expect(container).toHaveClass('flex', 'flex-col', 'gap-3');
    expect(wechatButton.parentElement).toBe(container);
    expect(passkeyButton.parentElement).toBe(container);

    for (const button of [googleButton, wechatButton, passkeyButton]) {
      const label = button.querySelector('.dv-loading-label');
      expect(label).not.toBeNull();
      expect(label).toHaveClass('inline-flex', 'items-center', 'justify-center', 'gap-2');
    }
  });
});
