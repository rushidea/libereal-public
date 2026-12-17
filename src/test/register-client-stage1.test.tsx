import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RegisterClient from '@/app/register/RegisterClient';

const testRouter = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  search: new URLSearchParams(),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'unauthenticated', data: null }),
  signIn: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => testRouter.search,
  useRouter: () => ({ replace: testRouter.replace, push: testRouter.push, refresh: vi.fn() }),
}));

vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

vi.mock('@/components/TurnstileWidget', () => ({
  default: ({ onVerify }: { onVerify: (token: string) => void }) => (
    <button type="button" onClick={() => onVerify('synthetic-turnstile-token')}>
      完成人机验证
    </button>
  ),
}));

vi.mock('@/components/legal/LegalConsentChecklist', () => ({
  default: function MockLegalConsentChecklist({
    onChange,
    onRequiredIdsChange,
  }: {
    onChange: (ids: string[]) => void;
    onRequiredIdsChange?: (ids: string[]) => void;
  }) {
    useEffect(() => {
      onRequiredIdsChange?.(['site-privacy', 'site-terms']);
    }, [onRequiredIdsChange]);

    return (
      <button type="button" onClick={() => onChange(['site-privacy', 'site-terms'])}>
        同意全部协议
      </button>
    );
  },
}));

function fillBaseFields(password: string, confirmPassword = password) {
  fireEvent.change(screen.getByPlaceholderText('张三'), { target: { value: '张研究员' } });
  fireEvent.change(screen.getByPlaceholderText('you@institution.edu.cn'), {
    target: { value: 'researcher@example.edu.cn' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '邮箱验证码' }), {
    target: { value: '123456' },
  });
  fireEvent.change(screen.getByPlaceholderText(/至少 8 位/), { target: { value: password } });
  fireEvent.change(screen.getByPlaceholderText('再次输入密码'), {
    target: { value: confirmPassword },
  });
}

describe('RegisterClient stage 1 validation & copy', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/auth/register/oauth-context') {
          return Response.json({ pending: null });
        }
        return Response.json({});
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('omits the removed stage-1 helper subtitle and allows any >= 8 char password', async () => {
    render(<RegisterClient />);

    await waitFor(() => expect(screen.getByRole('heading', { name: '创建账户' })).toBeInTheDocument());
    expect(
      screen.queryByText('第一步只需验证邮箱并设置密码，登录后再补充手机号与机构资料'),
    ).not.toBeInTheDocument();

    fillBaseFields('abc12345');
    fireEvent.click(screen.getByRole('button', { name: '完成人机验证' }));
    fireEvent.click(screen.getByRole('button', { name: '同意全部协议' }));

    const submitBtn = screen.getByRole('button', { name: '下一步：完善机构资料' });
    expect(submitBtn).toBeEnabled();
    expect(screen.queryByText('请确保密码满足所有要求')).not.toBeInTheDocument();
  });

  it('recognizes extended punctuation characters like "." in password strength meter and enables submit', async () => {
    render(<RegisterClient />);

    fillBaseFields('Test1234.');
    fireEvent.click(screen.getByRole('button', { name: '完成人机验证' }));
    fireEvent.click(screen.getByRole('button', { name: '同意全部协议' }));

    await waitFor(() => expect(screen.getByText('强')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '下一步：完善机构资料' })).toBeEnabled();
  });

  it('keeps submit disabled and explains when password is shorter than 8 characters', async () => {
    render(<RegisterClient />);

    fillBaseFields('Ab1!xyz');
    fireEvent.click(screen.getByRole('button', { name: '完成人机验证' }));
    fireEvent.click(screen.getByRole('button', { name: '同意全部协议' }));

    await waitFor(() => expect(screen.getByText('密码长度至少为 8 位')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '下一步：完善机构资料' })).toBeDisabled();
  });

  it('does not prefill WeChat nickname into the real-name input on unlinked WeChat registration', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/auth/register/oauth-context') {
          return Response.json({
            pending: {
              provider: 'wechat',
              oauthEmail: null,
              oauthName: '💗',
              oauthImage: null,
              emailVerifiedByProvider: false,
            },
          });
        }
        return Response.json({});
      }),
    );

    render(<RegisterClient />);
    await waitFor(() => expect(screen.getByText(/请填写真实姓名并验证邮箱/)).toBeInTheDocument());
    expect(screen.getByPlaceholderText('张三')).toHaveValue('');
  });
});
