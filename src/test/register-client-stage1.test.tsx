import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RegisterClient from '@/app/register/RegisterClient';

const testRouter = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  search: new URLSearchParams(),
}));

const turnstileResetSignals: number[] = [];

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
  default: function MockTurnstileWidget({ onVerify, resetSignal = 0 }: { onVerify: (token: string) => void; resetSignal?: number }) {
    useEffect(() => {
      turnstileResetSignals.push(resetSignal);
    }, [resetSignal]);
    return (
      <button type="button" onClick={() => onVerify('synthetic-turnstile-token')}>
        完成人机验证
      </button>
    );
  },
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

function fillBaseFields(password: string) {
  fireEvent.change(screen.getByPlaceholderText('张三'), { target: { value: '张研究员' } });
  fireEvent.change(screen.getByPlaceholderText('you@institution.edu.cn'), {
    target: { value: 'researcher@example.edu.cn' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '邮箱验证码' }), {
    target: { value: '123456' },
  });
  fireEvent.change(screen.getByPlaceholderText(/至少 8 位/), { target: { value: password } });
}

describe('RegisterClient stage 1 validation & copy', () => {
  beforeEach(() => {
    turnstileResetSignals.length = 0;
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

  it('uses unified step indicator without duplicate numeric prefixes and allows any >= 8 char password without confirm input', async () => {
    render(<RegisterClient />);

    await waitFor(() => expect(screen.getByRole('heading', { name: '创建账户' })).toBeInTheDocument());
    expect(screen.queryByText('1. 验证邮箱并创建账号')).not.toBeInTheDocument();
    expect(screen.getByText('创建账户', { selector: 'li span' })).toBeInTheDocument();
    expect(screen.getByText('完善机构资料', { selector: 'li span' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('再次输入密码')).not.toBeInTheDocument();

    fillBaseFields('abc12345');
    fireEvent.click(screen.getByRole('button', { name: '完成人机验证' }));
    fireEvent.click(screen.getByRole('button', { name: '同意全部协议' }));

    const submitBtn = screen.getByRole('button', { name: '下一步：完善机构资料' });
    expect(submitBtn).toBeEnabled();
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

  it('resets Turnstile token and increments resetSignal when registration fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/auth/register/oauth-context') {
          return Response.json({ pending: null });
        }
        if (url === '/api/auth/register') {
          return Response.json({ error: '邮箱验证码错误或已过期' }, { status: 400 });
        }
        return Response.json({});
      }),
    );

    render(<RegisterClient />);
    fillBaseFields('Test1234!');
    fireEvent.click(screen.getByRole('button', { name: '完成人机验证' }));
    fireEvent.click(screen.getByRole('button', { name: '同意全部协议' }));

    fireEvent.click(screen.getByRole('button', { name: '下一步：完善机构资料' }));

    await waitFor(() => expect(screen.getByText('邮箱验证码错误或已过期')).toBeInTheDocument());
    expect(Math.max(...turnstileResetSignals)).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: '下一步：完善机构资料' })).toBeDisabled();
    expect(screen.getByText('请先完成人机验证')).toBeInTheDocument();
  });

  it('does not prefill WeChat nickname or show the contradictory nickname hint on unlinked WeChat registration', async () => {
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
    expect(screen.queryByText(/已为您填入微信昵称/)).not.toBeInTheDocument();
  });
});
