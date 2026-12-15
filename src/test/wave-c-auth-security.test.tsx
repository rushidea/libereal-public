import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AccountSecurityPage from '@/app/account/security/page';
import AccountSettingsPage from '@/app/account/settings/page';
import ForgotPasswordClient from '@/app/forgot-password/ForgotPasswordClient';
import RegisterClient from '@/app/register/RegisterClient';
import RegisterLinkClient from '@/app/register/link/RegisterLinkClient';
import { PasswordInput } from '@/components/security/SecurityStepUpDialog';

const testAuth = vi.hoisted(() => ({
  session: { user: { id: 'viewer-a', sessionId: 'session-a', role: 'customer' } },
  signOut: vi.fn(),
  signIn: vi.fn(),
  replace: vi.fn(),
  search: new URLSearchParams(),
  startRegistration: vi.fn(),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: testAuth.session }),
  signOut: testAuth.signOut,
  signIn: testAuth.signIn,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => testAuth.search,
  useRouter: () => ({ replace: testAuth.replace, push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: testAuth.startRegistration }));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/AccountSidebar', () => ({ default: () => null }));
vi.mock('@/components/TurnstileWidget', () => ({ default: () => null }));
vi.mock('@/components/legal/LegalConsentChecklist', () => ({ default: () => null }));
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,dGVzdA==' } }));

const date = '2026-01-01T13:00:00Z';
const oldViewer = { user: { id: 'viewer-a', sessionId: 'session-a', role: 'customer' } };
const newViewer = { user: { id: 'viewer-b', sessionId: 'session-b', role: 'customer' } };
const sessionUrl = '/api/account/security/sessions';
const devicesUrl = '/api/account/security/devices';
const stepUpUrl = '/api/auth/security/step-up';
const recoveryCodes = ['SYN-01-RECOVERY-ABC', 'SYN-02-RECOVERY-DEF'];

type Request = { path: string; method: string; body: Record<string, string> };
type ResponseOverride = (request: Request) => Response | Promise<Response> | undefined;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function mockFetch(override?: ResponseOverride) {
  const requests: Request[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const request = { path: url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : {} };
    requests.push(request);
    const decision = override?.(request);
    if (decision) return decision;
    const primaryViewer = testAuth.session.user.id === 'viewer-a';
    if (request.method === 'GET') {
      if (url === '/api/auth/mfa/status') return Response.json({ enabled: true, confirmedAt: date, lastVerifiedAt: date });
      if (url === '/api/authenticator/passkey') return Response.json({ enabled: true, passkeys: primaryViewer ? [{ id: 'key-synthetic', name: 'Chrome fixture', createdAt: date, lastUsedAt: null }] : [] });
      if (url === sessionUrl) {
        return Response.json({ sessions: [
          { id: 'session-current', current: true, lastSeenAt: date, createdAt: date, device: { name: 'Current fixture' } },
          ...(primaryViewer ? [{ id: 'session-other', current: false, lastSeenAt: date, createdAt: date, device: { name: 'Other fixture' } }] : []),
        ] });
      }
      if (url === devicesUrl) return Response.json({ devices: primaryViewer ? [{ id: 'device-synthetic', name: 'Device fixture', createdAt: date, lastSeenAt: date, sessionCount: 2 }] : [] });
      if (url === '/api/account/security/events') return Response.json({ events: [] });
      if (url.startsWith(stepUpUrl + '?')) return Response.json({ methods: ['email'], preferredMethod: 'email' });
      if (url === '/api/profile') return Response.json({ profile: { email: 'fixture@example.test', phone: '13800000000', hasPassword: true } });
    }
    if (url === stepUpUrl) {
      return Response.json(request.body.challengeId ? { grantToken: 'synthetic-grant' } : { challengeId: 'synthetic-challenge' });
    }
    if ([sessionUrl, devicesUrl].includes(url) && !request.body.stepUpToken && request.method !== 'PATCH') {
      return Response.json({ error: 'SECURITY_STEP_UP_REQUIRED' }, { status: 403 });
    }
    if (url === '/api/auth/mfa/recovery-codes') return Response.json({ recoveryCodes });
    if (url === '/api/account/link-provider') return Response.json({ error: '该测试账号无法绑定' }, { status: 409 });
    return Response.json({ ok: true });
  });
  vi.stubGlobal('fetch', fetch);
  return requests;
}

async function loadedSecurity() {
  await screen.findByRole('button', { name: '删除通行密钥 Chrome fixture' });
  await screen.findByText('Other fixture');
}

async function verifyStepUp(dialogName: string) {
  const dialog = await screen.findByRole('dialog', { name: dialogName });
  fireEvent.click(await within(dialog).findByRole('button', { name: '发送邮箱验证码' }));
  const code = await within(dialog).findByRole('textbox', { name: '邮箱验证码' });
  expect(code).toHaveFocus();
  fireEvent.paste(code, { clipboardData: { getData: () => '012 345' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '验证并继续' }));
}

beforeEach(() => {
  testAuth.session = oldViewer;
  testAuth.search = new URLSearchParams();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('account security client', () => {
  it.each([
    ['关闭双因素认证', '关闭双因素认证？'],
    ['删除通行密钥 Chrome fixture', '删除通行密钥？'],
    ['退出', '退出这个会话？'],
    ['退出其他设备', '退出其他设备？'],
    ['退出全部设备', '退出全部设备？'],
    ['移除', '移除这个设备？'],
  ])('cancels %s without sending an action', async (button, title) => {
    const requests = mockFetch();
    render(<AccountSecurityPage />);
    await loadedSecurity();

    expect(screen.getAllByRole('button', { name: '退出' })).toHaveLength(1);
    const trigger = screen.getByRole('button', { name: button });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: title });
    expect(within(dialog).getByRole('button', { name: '取消' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: button })).toHaveFocus());
    expect(requests.every(request => request.method === 'GET' && !request.path.includes(stepUpUrl))).toBe(true);
  });

  it('retains the session action → server challenge → retry → sign-out order', async () => {
    const requests = mockFetch();
    render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.click(screen.getByRole('button', { name: '退出全部设备' }));
    const confirmation = screen.getByRole('dialog', { name: '退出全部设备？' });
    fireEvent.click(within(confirmation).getByRole('button', { name: '退出全部设备' }));
    await verifyStepUp('确认身份后退出会话');
    await waitFor(() => expect(testAuth.signOut).toHaveBeenCalledExactlyOnceWith({ callbackUrl: '/login?security=sessions-revoked' }));
    expect(requests.filter(({ method }) => method !== 'GET')).toEqual([
      { path: sessionUrl, method: 'POST', body: { action: 'revoke-all' } },
      { path: stepUpUrl, method: 'POST', body: { action: 'security_session_revoke', method: 'email' } },
      { path: stepUpUrl, method: 'POST', body: { action: 'security_session_revoke', method: 'email', challengeId: 'synthetic-challenge', code: '012345' } },
      { path: sessionUrl, method: 'POST', body: { action: 'revoke-all', stepUpToken: 'synthetic-grant' } },
    ]);
  });

  it('keeps another viewer free of previous devices, sessions, keys and confirmation callbacks', async () => {
    const request = deferred<Response>();
    const requests = mockFetch(input => input.path === devicesUrl && input.method === 'DELETE' ? request.promise : undefined);
    const view = render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '移除这个设备？' })).getByRole('button', { name: '移除设备' }));
    expect(requests.filter(({ method }) => method === 'DELETE')).toHaveLength(1);

    testAuth.session = newViewer;
    view.rerender(<AccountSecurityPage />);
    await screen.findByText('Current fixture');
    expect(screen.queryByText('Device fixture')).toBeNull();
    expect(screen.queryByText('Other fixture')).toBeNull();
    expect(screen.queryByRole('button', { name: '删除通行密钥 Chrome fixture' })).toBeNull();
    expect(screen.queryByRole('button', { name: '移除' })).toBeNull();

    testAuth.session = oldViewer;
    view.rerender(<AccountSecurityPage />);
    await loadedSecurity();
    await act(async () => request.resolve(Response.json({ error: 'SECURITY_STEP_UP_REQUIRED' }, { status: 403 })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(requests.filter(({ path }) => path.startsWith(stepUpUrl))).toHaveLength(0);
    expect(requests.filter(({ method }) => method === 'DELETE')).toHaveLength(1);
  });

  it('discards a delayed grant on a same-account session change', async () => {
    const grant = deferred<Response>();
    const requests = mockFetch(input => input.path === stepUpUrl && input.body.challengeId ? grant.promise : undefined);
    const view = render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.click(screen.getByRole('button', { name: '删除通行密钥 Chrome fixture' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '删除通行密钥？' })).getByRole('button', { name: '验证身份后删除' }));
    await verifyStepUp('确认身份后删除通行密钥');
    expect(requests.filter(({ path }) => path.startsWith('/api/authenticator/passkey/key-synthetic'))).toHaveLength(0);

    testAuth.session = { user: { ...oldViewer.user, sessionId: 'new-session-for-viewer-a' } };
    view.rerender(<AccountSecurityPage />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => grant.resolve(Response.json({ grantToken: 'late-grant' })));
    expect(requests.filter(({ method }) => method === 'DELETE')).toHaveLength(0);
  });

  it('discards a delayed browser Passkey result instead of submitting verification with the previous viewer', async () => {
    const passkeyResult = deferred<unknown>();
    testAuth.startRegistration.mockReturnValue(passkeyResult.promise);
    const requests = mockFetch();
    const view = render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.click(screen.getByRole('button', { name: '添加通行密钥' }));
    await verifyStepUp('确认身份后添加通行密钥');
    await waitFor(() => expect(testAuth.startRegistration).toHaveBeenCalledOnce());
    testAuth.session = newViewer;
    view.rerender(<AccountSecurityPage />);
    await act(async () => passkeyResult.resolve({ id: 'synthetic-credential' }));
    expect(requests.filter(({ path }) => path === '/api/authenticator/passkey/register/verify')).toHaveLength(0);
  });

  it('masks the authorized setup secret and shows it only after the user reveals it', async () => {
    const secret = 'SYNTHETICSETUPSECRET';
    const uri = 'otpauth://totp/synthetic?secret=SYNTHETICSETUPSECRET';
    const requests = mockFetch(input => {
      if (input.path === '/api/auth/mfa/status') return Response.json({ enabled: false });
      if (input.path === '/api/auth/mfa/setup') return Response.json({ secret, otpauthUrl: uri });
      if (input.path === '/api/auth/mfa/confirm') return Response.json({ recoveryCodes });
    });
    render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.change(screen.getByLabelText('当前账户密码'), { target: { value: 'synthetic-password' } });
    fireEvent.click(screen.getByRole('button', { name: '开始设置' }));
    const secretGroup = await screen.findByRole('group', { name: '手动设置密钥' });
    const uriGroup = screen.getByRole('group', { name: '设置链接（可选）' });
    expect(secretGroup).not.toHaveTextContent(secret);
    expect(uriGroup).not.toHaveTextContent(uri);
    fireEvent.click(within(secretGroup).getByRole('button', { name: '显示手动设置密钥' }));
    expect(secretGroup).toHaveTextContent(secret);

    const code = screen.getByRole('textbox', { name: '验证器验证码' });
    fireEvent.paste(code, { clipboardData: { getData: () => '012-345' } });
    fireEvent.click(screen.getByRole('button', { name: '确认并启用' }));
    expect(await screen.findByRole('group', { name: '恢复码 1' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '手动设置密钥' })).toBeNull();
    expect(requests.filter(({ method }) => method !== 'GET')).toEqual([
      { path: '/api/auth/mfa/setup', method: 'POST', body: { password: 'synthetic-password' } },
      { path: '/api/auth/mfa/confirm', method: 'POST', body: { code: '012345' } },
    ]);
  });

  it('delivers a successful recovery-code result even when a passkey read finishes while the POST is pending', async () => {
    const passkeys = deferred<Response>();
    const result = deferred<Response>();
    const requests = mockFetch(input => {
      if (input.path === '/api/authenticator/passkey') return passkeys.promise;
      if (input.path === '/api/auth/mfa/recovery-codes') return result.promise;
    });
    render(<AccountSecurityPage />);
    await screen.findByText('Other fixture');
    fireEvent.click(await screen.findByRole('button', { name: '重新生成恢复码' }));
    await verifyStepUp('确认身份后重新生成恢复码');
    await waitFor(() => expect(screen.getByRole('button', { name: '重新生成恢复码' })).toBeDisabled());

    // The unrelated read changes the security page's record version after dispatch.
    await act(async () => passkeys.resolve(Response.json({
      enabled: true,
      passkeys: [{ id: 'unrelated-key', name: 'Late passkey fixture', createdAt: date, lastUsedAt: null }],
    })));
    expect(screen.getByText('Late passkey fixture')).toBeInTheDocument();
    const regenerate = screen.getByRole('button', { name: '重新生成恢复码' });
    expect(regenerate).toBeDisabled();
    fireEvent.click(regenerate);
    expect(requests.filter(({ path }) => path === '/api/auth/mfa/recovery-codes')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: '恢复码 1' })).toBeNull();

    await act(async () => result.resolve(Response.json({ recoveryCodes })));
    expect(screen.getByText('新恢复码已生成，旧恢复码已全部失效。')).toHaveAttribute('role', 'status');
    const item = screen.getByRole('group', { name: '恢复码 1' });
    expect(item).not.toHaveTextContent(recoveryCodes[0]);
    fireEvent.click(within(item).getByRole('button', { name: '显示恢复码 1' }));
    expect(item).toHaveTextContent(recoveryCodes[0]);
    expect(regenerate).toBeEnabled();
  });

  it.each([
    ['a different viewer', newViewer],
    ['a replacement session for the same viewer', { user: { ...oldViewer.user, sessionId: 'replacement-session-a' } }],
  ] as const)('discards an in-flight recovery response after switching to %s and back', async (_case, replacement) => {
    const result = deferred<Response>();
    const requests = mockFetch(input => input.path === '/api/auth/mfa/recovery-codes' ? result.promise : undefined);
    const view = render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.click(screen.getByRole('button', { name: '重新生成恢复码' }));
    await verifyStepUp('确认身份后重新生成恢复码');
    await waitFor(() => expect(requests.filter(({ path }) => path === '/api/auth/mfa/recovery-codes')).toHaveLength(1));

    testAuth.session = replacement;
    view.rerender(<AccountSecurityPage />);
    await screen.findByText('Current fixture');
    testAuth.session = oldViewer;
    view.rerender(<AccountSecurityPage />);
    await loadedSecurity();
    await act(async () => result.resolve(Response.json({ recoveryCodes })));

    expect(screen.queryByRole('group', { name: '恢复码 1' })).toBeNull();
    expect(screen.queryByRole('button', { name: '复制全部恢复码' })).toBeNull();
    expect(screen.queryByText('新恢复码已生成，旧恢复码已全部失效。')).toBeNull();
  });

  it('masks already-authorized recovery codes, copies the exact list and removes it on viewer change', async () => {
    const clipboard = { writeText: vi.fn(async () => undefined) };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    const requests = mockFetch();
    const view = render(<AccountSecurityPage />);
    await loadedSecurity();
    fireEvent.click(screen.getByRole('button', { name: '重新生成恢复码' }));
    await verifyStepUp('确认身份后重新生成恢复码');
    const item = await screen.findByRole('group', { name: '恢复码 1' });
    expect(item).not.toHaveTextContent(recoveryCodes[0]);
    expect(item).toHaveTextContent('••••');
    fireEvent.click(within(item).getByRole('button', { name: '显示恢复码 1' }));
    expect(item).toHaveTextContent(recoveryCodes[0]);
    fireEvent.click(screen.getByRole('button', { name: '复制全部恢复码' }));
    expect(clipboard.writeText).toHaveBeenCalledExactlyOnceWith(recoveryCodes.join('\n'));
    expect(requests.filter(({ path }) => path === '/api/auth/mfa/recovery-codes')).toEqual([
      { path: '/api/auth/mfa/recovery-codes', method: 'POST', body: { stepUpToken: 'synthetic-grant' } },
    ]);

    testAuth.session = newViewer;
    view.rerender(<AccountSecurityPage />);
    expect(screen.queryByRole('group', { name: '恢复码 1' })).toBeNull();
    expect(screen.queryByRole('button', { name: '复制全部恢复码' })).toBeNull();
    await waitFor(() => expect(screen.getByText('Current fixture')).toBeInTheDocument());
  });
});

describe('auth form input and warnings', () => {
  it('keeps a password visibility control linked to one field with preserved value and focus', () => {
    render(<><label htmlFor="password-example">密码</label><PasswordInput id="password-example" label="密码" defaultValue="synthetic-password" /></>);
    const field = screen.getByLabelText('密码');
    const toggle = screen.getByRole('button', { name: '显示密码' });
    expect(field).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAttribute('aria-controls', field.id);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(field).toHaveAttribute('type', 'text');
    expect(field).toHaveValue('synthetic-password');
  });

  it('lets native validation block an empty SMS code and still sends a short or valid code to the existing reset endpoint', async () => {
    const requests = mockFetch(input => {
      if (input.path !== '/api/auth/forgot-password') return;
      if (input.body.smsCode.length < 6) return Response.json({ error: '验证码格式不正确' }, { status: 400 });
      return Response.json({ resetToken: 'synthetic-reset-token' });
    });
    render(<ForgotPasswordClient />);
    fireEvent.click(screen.getByRole('button', { name: '手机找回' }));
    fireEvent.change(screen.getByRole('textbox', { name: '已验证手机号' }), { target: { value: '13800000000' } });
    const code = screen.getByRole<HTMLInputElement>('textbox', { name: '短信验证码' });
    const form = code.form!;
    expect(code).toBeRequired();
    expect(code).toHaveAttribute('maxlength', '6');
    expect(code).not.toHaveAttribute('pattern');
    act(() => form.requestSubmit());
    expect(requests).toHaveLength(0);

    fireEvent.change(code, { target: { value: '012' } });
    expect(code.checkValidity()).toBe(true);
    act(() => form.requestSubmit());
    expect(await screen.findByRole('alert')).toHaveTextContent('验证码格式不正确');

    code.focus();
    fireEvent.paste(code, { clipboardData: { getData: () => '012-345' } });
    expect(code).toHaveValue('012345');
    expect(code).toHaveFocus();
    act(() => form.requestSubmit());
    await waitFor(() => expect(testAuth.replace).toHaveBeenCalledExactlyOnceWith('/reset-password?token=synthetic-reset-token'));
    expect(requests.map(({ body }) => body)).toEqual([
      { method: 'phone', phone: '13800000000', smsCode: '012' },
      { method: 'phone', phone: '13800000000', smsCode: '012345' },
    ]);
  });

  it('gives registration two distinct required inputs and keeps the existing submit guard', () => {
    const requests = mockFetch();
    render(<RegisterClient />);
    const email = screen.getByRole('textbox', { name: '邮箱验证码' });
    const sms = screen.getByRole('textbox', { name: '短信验证码' });
    expect(email).toBeRequired();
    expect(sms).toBeRequired();
    expect(email).not.toHaveAttribute('pattern');
    fireEvent.paste(email, { clipboardData: { getData: () => '001 234' } });
    fireEvent.change(sms, { target: { value: '00123' } });
    expect(email).toHaveValue('001234');
    expect(sms).toHaveValue('00123');
    expect(screen.getByRole('button', { name: '创建账户' })).toBeDisabled();
    expect(requests).toHaveLength(0);
  });

  it('sends the settings email OTP unchanged and displays a provider-link warning inline', async () => {
    const requests = mockFetch();
    render(<AccountSettingsPage />);
    await screen.findByDisplayValue('fixture@example.test');
    const code = screen.getByRole('textbox', { name: '当前邮箱验证码' });
    expect(code).not.toBeRequired();
    fireEvent.change(code, { target: { value: '012' } });
    expect(screen.getByRole('button', { name: '验证邮箱' })).toBeDisabled();
    fireEvent.paste(code, { clipboardData: { getData: () => '012-345' } });
    fireEvent.click(screen.getByRole('button', { name: '验证邮箱' }));
    await waitFor(() => expect(requests).toContainEqual({ path: '/api/account/email/confirm', method: 'POST', body: { emailCode: '012345' } }));
    fireEvent.click(screen.getByRole('button', { name: '绑定微信' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该测试账号无法绑定');
  });

  it('shows a register link error without opening the provider sign-in', async () => {
    const requests = mockFetch();
    render(<RegisterLinkClient />);
    const wechat = screen.getByText('微信登录').parentElement!.parentElement!.parentElement!;
    fireEvent.click(within(wechat).getByRole('button', { name: '绑定' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该测试账号无法绑定');
    expect(requests).toContainEqual({ path: '/api/account/link-provider', method: 'POST', body: { provider: 'wechat', source: 'register' } });
    expect(testAuth.signIn).not.toHaveBeenCalled();
  });
});
