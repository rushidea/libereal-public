// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AccountSettingsPage from '@/app/account/settings/page';
import { ToastProvider } from '@/context/ToastContext';

vi.mock('next-auth/react', () => ({
  signIn: vi.fn(),
  useSession: () => ({
    status: 'authenticated',
    data: { user: { id: 'user-1', sessionId: 'session-1', role: 'customer' } },
  }),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/AccountSidebar', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/Breadcrumb', () => ({ default: () => null }));
vi.mock('@/components/security/SecurityStepUpDialog', () => ({ default: () => null, PasswordInput: () => null }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('lets customers verify their current phone during the annual cooldown but blocks a different number', async () => {
  const phone = '13700000000';
  const profile = { phone, phoneVerified: false, phoneLastChangedAt: new Date().toISOString() };
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/profile' && init?.method === 'PUT') profile.phoneVerified = true;
    return Response.json({ profile, ok: true });
  });
  vi.stubGlobal('fetch', fetch);
  render(<ToastProvider><AccountSettingsPage /></ToastProvider>);
  const code = await screen.findByLabelText('当前手机号验证码');
  fireEvent.click(screen.getByRole('button', { name: '获取手机号验证码' }));
  expect(fetch).toHaveBeenCalledWith('/api/auth/sms/send', expect.objectContaining({
    body: JSON.stringify({ phone, purpose: 'phone-change' }),
  }));
  fireEvent.change(code, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(screen.queryByLabelText('当前手机号验证码')).toBeNull());
  const save = fetch.mock.calls.find(([, init]) => init?.method === 'PUT');
  expect(JSON.parse(String(save?.[1]?.body))).toMatchObject({ phone, smsCode: '123456' });
  fireEvent.change(screen.getByDisplayValue(phone), { target: { value: '13600000000' } });
  expect(screen.getByText(/暂不能再次更改/)).toBeInTheDocument();
  expect(screen.queryByLabelText('新手机号验证码')).toBeNull();
});
