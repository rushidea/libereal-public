import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import MfaLoginPage from '@/app/login/mfa/page';

const auth = vi.hoisted(() => ({ signIn: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next-auth/react', () => ({ signIn: auth.signIn }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: auth.push, refresh: auth.refresh }),
  useSearchParams: () => new URLSearchParams('challengeId=synthetic-challenge&callbackUrl=%2Faccount%2Forders'),
}));
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: () => false, startAuthentication: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('uses one input, accepts a formatted leading-zero OTP, and waits for the existing auth result before navigating', async () => {
  auth.signIn.mockResolvedValueOnce({ error: 'CredentialsSignin' }).mockResolvedValueOnce({ ok: true });
  render(<MfaLoginPage />);
  const input = screen.getByRole('textbox', { name: '6 位验证码' });
  expect(screen.getAllByRole('textbox')).toHaveLength(1);
  expect(input).toHaveAttribute('inputmode', 'numeric');
  expect(input).toHaveAttribute('autocomplete', 'one-time-code');
  expect(input).toHaveFocus();

  fireEvent.paste(input, { clipboardData: { getData: () => '012-345' } });
  expect(input).toHaveValue('012345');
  fireEvent.click(screen.getByRole('button', { name: '完成验证' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('验证码无效');
  expect(auth.push).not.toHaveBeenCalled();

  fireEvent.paste(input, { clipboardData: { getData: () => '0 8 4 4 5 1' } });
  fireEvent.click(screen.getByRole('button', { name: '完成验证' }));
  await waitFor(() => expect(auth.push).toHaveBeenCalledExactlyOnceWith('/account/orders'));
  expect(auth.signIn.mock.calls).toEqual([
    ['mfa-verify', { challengeId: 'synthetic-challenge', code: '012345', recoveryCode: '', callbackUrl: '/account/orders', redirect: false }],
    ['mfa-verify', { challengeId: 'synthetic-challenge', code: '084451', recoveryCode: '', callbackUrl: '/account/orders', redirect: false }],
  ]);
});

it('continues using the original text behavior and auth payload for recovery codes', async () => {
  auth.signIn.mockResolvedValueOnce({ ok: true });
  render(<MfaLoginPage />);
  fireEvent.click(screen.getByRole('button', { name: '使用恢复码' }));
  const input = screen.getByRole('textbox', { name: '恢复码' });
  expect(input).not.toHaveAttribute('inputmode', 'numeric');
  fireEvent.change(input, { target: { value: 'TEST-RECOVERY-CODE' } });
  fireEvent.click(screen.getByRole('button', { name: '完成验证' }));
  await waitFor(() => expect(auth.signIn).toHaveBeenCalledExactlyOnceWith(
    'mfa-verify',
    { challengeId: 'synthetic-challenge', code: '', recoveryCode: 'TEST-RECOVERY-CODE', callbackUrl: '/account/orders', redirect: false },
  ));
});
