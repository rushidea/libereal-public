import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startAuthentication } from '@simplewebauthn/browser';

const routerPush = vi.hoisted(() => vi.fn());
const routerRefresh = vi.hoisted(() => vi.fn());
const signInMock = vi.hoisted(() => vi.fn());

vi.mock('next-auth/react', () => ({ signIn: signInMock }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, refresh: routerRefresh }),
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
    vi.clearAllMocks();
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

  it('carries email from email tab into email-scoped passkey login instead of discoverable flow', async () => {
    const startAuthMock = vi.mocked(startAuthentication);
    startAuthMock.mockResolvedValueOnce({ id: 'cred-1' } as never);
    signInMock.mockResolvedValueOnce({ ok: true });

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/authenticator/passkey/login/start') {
        expect(JSON.parse(String(init?.body))).toEqual({ email: 'member@example.test' });
        return Response.json({ challengeId: 'ch-email-1' });
      }
      if (url === '/api/authenticator/passkey/login/options') {
        return Response.json({ rpId: 'staging.libereal.cn', challenge: 'abc', allowCredentials: [{ id: 'cred-1' }] });
      }
      if (url === '/api/authenticator/passkey/login/verify') {
        return Response.json({ passkeyToken: 'tok-1' });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<LoginClient />);
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'member@example.test' } });
    fireEvent.click(screen.getByRole('tab', { name: '快捷登录' }));

    expect(screen.getByLabelText('按邮箱匹配通行密钥（可选）')).toHaveValue('member@example.test');
    fireEvent.click(screen.getByRole('button', { name: '使用通行密钥登录' }));

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith('/'));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/authenticator/passkey/login/start',
      '/api/authenticator/passkey/login/options',
      '/api/authenticator/passkey/login/verify',
    ]);
  });

  it('reveals passkey email input after discoverable 401 and lets user retry with email-scoped flow', async () => {
    const startAuthMock = vi.mocked(startAuthentication);
    startAuthMock
      .mockResolvedValueOnce({ id: 'stale-cred' } as never)
      .mockResolvedValueOnce({ id: 'valid-cred' } as never);
    signInMock.mockResolvedValueOnce({ ok: true });

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/authenticator/passkey/login/discoverable/start') {
        return Response.json({ challengeId: 'ch-disc-1', options: { rpId: 'staging.libereal.cn', challenge: 'xyz' } });
      }
      if (url === '/api/authenticator/passkey/login/discoverable/verify') {
        return Response.json({ error: '未找到可用的通行密钥' }, { status: 401 });
      }
      if (url === '/api/authenticator/passkey/login/start') {
        expect(JSON.parse(String(init?.body))).toEqual({ email: 'member@example.test' });
        return Response.json({ challengeId: 'ch-email-2' });
      }
      if (url === '/api/authenticator/passkey/login/options') {
        return Response.json({ rpId: 'staging.libereal.cn', challenge: 'def', allowCredentials: [{ id: 'valid-cred' }] });
      }
      if (url === '/api/authenticator/passkey/login/verify') {
        return Response.json({ passkeyToken: 'tok-2' });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<LoginClient />);
    fireEvent.click(screen.getByRole('tab', { name: '快捷登录' }));
    expect(screen.queryByLabelText('按邮箱匹配通行密钥（可选）')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '使用通行密钥登录' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('当前设备未找到可用的通行密钥');
    const quickEmail = screen.getByLabelText('按邮箱匹配通行密钥（可选）');
    expect(quickEmail).toBeVisible();

    fireEvent.change(quickEmail, { target: { value: 'member@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: '使用通行密钥登录' }));

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith('/'));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/authenticator/passkey/login/discoverable/start',
      '/api/authenticator/passkey/login/discoverable/verify',
      '/api/authenticator/passkey/login/start',
      '/api/authenticator/passkey/login/options',
      '/api/authenticator/passkey/login/verify',
    ]);
  });
});
