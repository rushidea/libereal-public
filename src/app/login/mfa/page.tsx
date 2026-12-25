'use client';

import { FormEvent, Suspense, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { sanitizeAuthCallbackUrl } from '@/lib/auth-callback-url';
import OtpCodeInput from '@/components/security/OtpCodeInput';
import { uiSurfaces } from '@/lib/ui-surfaces';

function subscribeToWebAuthn(): () => void {
  return () => undefined;
}

function MfaLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const challengeId = searchParams.get('challengeId') ?? '';
  const provider = searchParams.get('provider') ?? '';
  const callbackUrl = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '/account');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const passkeyAvailable = useSyncExternalStore(subscribeToWebAuthn, browserSupportsWebAuthn, () => false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || (useRecoveryCode ? !recoveryCode : code.length !== 6)) return;
    if (!challengeId) {
      setError('验证请求已失效，请重新登录。');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await signIn('mfa-verify', {
        challengeId,
        code: useRecoveryCode ? '' : code,
        recoveryCode: useRecoveryCode ? recoveryCode : '',
        callbackUrl,
        redirect: false,
      });
      if (result?.error) throw new Error('验证码无效或验证请求已过期，请重试。');
      router.push(callbackUrl);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '验证暂时失败，请重试。');
      setLoading(false);
    }
  }

  async function handlePasskey() {
    if (loading) return;
    if (!challengeId) {
      setError('验证请求已失效，请重新登录。');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const optionsResponse = await fetch('/api/authenticator/passkey/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId }),
      });
      const optionsBody = await optionsResponse.json().catch(() => null) as { error?: string } | null;
      if (!optionsResponse.ok) throw new Error(optionsBody?.error || '无法开始通行密钥验证');
      const assertion = await startAuthentication({
        optionsJSON: optionsBody as Parameters<typeof startAuthentication>[0]['optionsJSON'],
      });
      const verifyResponse = await fetch('/api/authenticator/passkey/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, response: assertion }),
      });
      const verifyBody = await verifyResponse.json().catch(() => null) as { passkeyToken?: string; error?: string } | null;
      if (!verifyResponse.ok || !verifyBody?.passkeyToken) throw new Error(verifyBody?.error || '通行密钥验证失败');
      const result = await signIn('mfa-verify', {
        challengeId,
        passkeyToken: verifyBody.passkeyToken,
        callbackUrl,
        redirect: false,
      });
      if (result?.error) throw new Error('通行密钥登录失败，请重试。');
      router.push(callbackUrl);
      router.refresh();
    } catch (passkeyError) {
      setError(passkeyError instanceof Error ? passkeyError.message : '通行密钥验证失败');
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen libereal-service-page flex flex-col items-center justify-center px-4 py-12">
      <div className="mb-4 flex w-full max-w-[440px] items-center justify-between gap-2">
        <Link href="/" className={`inline-flex min-h-[44px] items-center text-[length:var(--type-body)] font-medium tracking-[0.06em] ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}>
          LIBEREAL
        </Link>
        <Link href="/login" className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          返回登录
        </Link>
      </div>
      <section className={`w-full max-w-[440px] rounded-brand-lg p-6 sm:p-8 ${uiSurfaces.panelStrong}`}>
        <p className={`mb-2 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>{provider ? `${provider} 登录` : '账户登录'}</p>
        <h1 className={`mb-2 libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>验证身份</h1>
        <p id="mfa-login-help" className={`mb-6 text-[length:var(--type-body)] leading-6 ${uiSurfaces.textSecondary}`}>
          {useRecoveryCode ? '输入已保存的恢复码。' : '打开验证器应用，输入其中显示的 6 位验证码。验证码不会被保存。'}
        </p>

        {error && <p id="mfa-login-error" role="alert" className="mb-4 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">{error}</p>}
        <p role="status" className="sr-only">{loading ? '正在验证身份…' : ''}</p>

        <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loading}>
          <label htmlFor={useRecoveryCode ? 'mfa-recovery-code' : 'mfa-login-code'} className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
            {useRecoveryCode ? '恢复码' : '6 位验证码'}
          </label>
          {useRecoveryCode ? (
            <input
              id="mfa-recovery-code"
              autoFocus
              readOnly={loading}
              value={recoveryCode}
              onChange={(event) => setRecoveryCode(event.target.value)}
              placeholder="恢复码"
              autoComplete="one-time-code"
              className={`min-h-[44px] w-full rounded-brand ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
          ) : (
            <OtpCodeInput
              id="mfa-login-code"
              autoFocus
              readOnly={loading}
              invalid={Boolean(error)}
              describedBy={error ? 'mfa-login-help mfa-login-error' : 'mfa-login-help'}
              value={code}
              onChange={setCode}
            />
          )}
          <button
            type="submit"
            disabled={loading || (useRecoveryCode ? !recoveryCode : code.length !== 6)}
            className={`min-h-[44px] w-full rounded-brand px-4 py-2.5 text-[length:var(--type-button)] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
          >
            {loading ? '验证中…' : '完成验证'}
          </button>
        </form>

        {passkeyAvailable && (
          <button
            type="button"
            onClick={() => void handlePasskey()}
            disabled={loading}
            className={`mt-3 min-h-[44px] w-full rounded-brand px-4 py-2.5 text-[length:var(--type-button)] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
          >
            {loading ? '验证中…' : '使用通行密钥（Passkey）'}
          </button>
        )}

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-4">
          <button
            type="button"
            disabled={loading}
            onClick={() => { setUseRecoveryCode((value) => !value); setError(''); }}
            className={`min-h-[44px] rounded-brand text-[length:var(--type-meta)] font-medium disabled:opacity-60 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            {useRecoveryCode ? '使用验证器验证码' : '使用恢复码'}
          </button>
          <Link href="/" className={`inline-flex min-h-[44px] items-center rounded-brand text-[length:var(--type-meta)] ${uiSurfaces.mutedText} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}>
            返回首页
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function MfaLoginPage() {
  return (
    <Suspense fallback={<main className="min-h-screen libereal-service-page" />}>
      <MfaLoginContent />
    </Suspense>
  );
}
