'use client';

import { StepIndicator } from '@/components/ui/StepIndicator';
import OtpCodeInput from '@/components/security/OtpCodeInput';
import { PasswordInput } from '@/components/security/SecurityStepUpDialog';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { signIn, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Mail, User, AlertCircle, Check, X, CheckCircle2, ArrowLeft } from 'lucide-react';
import TurnstileWidget from '@/components/TurnstileWidget';
import { isGoogleLoginEnabled } from '@/lib/auth-helpers';
import LegalConsentChecklist from '@/components/legal/LegalConsentChecklist';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { getWeChatLinkHint, getWeChatSignInButtonLabel, isWeChatMobileLoginAvailable } from '@/lib/wechat-auth';
import { signInWithWeChat, WeChatMobileUnavailableError } from '@/lib/wechat-sign-in';
import { appendAuthCallbackUrl, sanitizeAuthCallbackUrl, withAuthCallback } from '@/lib/auth-callback-url';
import { isPasswordMinLength, PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT_MESSAGE } from '@/lib/password-policy';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type RegisterOAuthContext = {
  provider: 'google' | 'wechat';
  oauthEmail: string | null;
  oauthName: string | null;
  oauthImage: string | null;
  emailVerifiedByProvider: boolean;
} | null;

const REGISTRATION_STEPS = ['创建账户', '完善机构资料', '完成'] as const;

function RegisterForm() {
  const router = useRouter();
  const { status: sessionStatus } = useSession();
  const searchParams = useSearchParams();
  const wechat = searchParams.get('wechat');
  const oauth = searchParams.get('oauth');
  const oauthEmailParam = searchParams.get('email') ?? '';
  const inviteToken = searchParams.get('invite')?.trim() ?? '';
  const returnPath = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '');
  const arrivedLoggedOut = useRef(false);

  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const wechatLoginAvailable = useMemo(
    () => isWeChatMobileLoginAvailable(userAgent),
    [userAgent],
  );
  const wechatHint = useMemo(
    () => getWeChatLinkHint(userAgent),
    [userAgent],
  );
  const wechatButtonLabel = useMemo(
    () => getWeChatSignInButtonLabel(userAgent).replace(/登录/g, '注册'),
    [userAgent],
  );

  const [oauthContext, setOauthContext] = useState<RegisterOAuthContext>(null);
  const [inviteInfo, setInviteInfo] = useState<{
    valid: boolean;
    inviterDisplayName?: string;
    inviterInstitutionName?: string | null;
    rewardPoints?: number;
    error?: string;
  } | null>(null);

  const [form, setForm] = useState({
    name: '',
    email: oauthEmailParam,
    emailCode: '',
    password: '',
  });
  const [loading, setLoading] = useState(false);
  const [linkingProvider, setLinkingProvider] = useState<'google' | 'wechat' | null>(null);
  const [error, setError] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [acceptedLegalIds, setAcceptedLegalIds] = useState<string[]>([]);
  const [requiredLegalIds, setRequiredLegalIds] = useState<string[]>([]);
  const [emailSending, setEmailSending] = useState(false);
  const [emailCountdown, setEmailCountdown] = useState(0);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') arrivedLoggedOut.current = true;
  }, [sessionStatus]);

  useEffect(() => {
    if (sessionStatus !== 'authenticated' || arrivedLoggedOut.current) return;
    if (returnPath) {
      router.replace(returnPath);
      return;
    }
    if (wechat === 'unlinked') {
      router.replace('/account');
    }
  }, [returnPath, router, sessionStatus, wechat]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/register/oauth-context')
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const pending = (data?.pending ?? null) as RegisterOAuthContext;
        if (!pending) return;
        setOauthContext(pending);
        setForm((prev) => ({
          ...prev,
          name: prev.name.trim()
            ? prev.name
            : (pending.provider === 'wechat' ? '' : (pending.oauthName ?? '')),
          email: pending.emailVerifiedByProvider && pending.oauthEmail
            ? pending.oauthEmail
            : (prev.email.trim() ? prev.email : (pending.oauthEmail ?? '')),
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    fetch(`/api/invitations/${encodeURIComponent(inviteToken)}`, { cache: 'no-store' })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok || !data?.valid) {
          setInviteInfo({
            valid: false,
            error: typeof data?.error === 'string' ? data.error : '该邀请链接已失效，您仍可直接完成常规注册。',
          });
          return;
        }
        setInviteInfo({
          valid: true,
          inviterDisplayName: data.inviterDisplayName,
          inviterInstitutionName: data.inviterInstitutionName ?? null,
          rewardPoints: typeof data.rewardPoints === 'number' ? data.rewardPoints : 2000,
        });
        const prefill = data.prefill ?? {};
        setForm((prev) => ({
          ...prev,
          name: prev.name.trim() ? prev.name : (typeof prefill.name === 'string' ? prefill.name : ''),
          email: prev.email.trim() ? prev.email : (typeof prefill.email === 'string' ? prefill.email : ''),
        }));
      })
      .catch(() => {
        if (!cancelled) {
          setInviteInfo({ valid: false, error: '邀请信息加载失败，您仍可直接完成常规注册。' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileReset((prev) => prev + 1);
  };

  const isGoogleVerifiedEmail = Boolean(
    oauthContext?.emailVerifiedByProvider
    && oauthContext.oauthEmail
    && form.email.trim().toLowerCase() === oauthContext.oauthEmail.trim().toLowerCase(),
  );
  const isWeChatPending = oauthContext?.provider === 'wechat' || wechat === 'unlinked';

  const notice = useMemo(() => {
    if (isWeChatPending) {
      return '该微信尚未绑定账户。请填写真实姓名并验证邮箱（提交后将自动绑定当前微信）；若该邮箱已注册，提交后将引导您输入密码绑定微信。';
    }
    if (oauthContext?.provider === 'google' || oauth === 'google') {
      return '该 Google 账号尚未注册，已自动带入您的 Google 邮箱与姓名。设置密码并同意协议后即可继续完善机构资料；若该邮箱已注册，提交后将引导绑定。';
    }
    return '';
  }, [isWeChatPending, oauth, oauthContext?.provider]);

  const passwordChecks = useMemo(() => ({
    length: isPasswordMinLength(form.password),
    uppercase: /[A-Z]/.test(form.password),
    lowercase: /[a-z]/.test(form.password),
    digit: /\d/.test(form.password),
    special: /[^A-Za-z0-9\s]/.test(form.password),
  }), [form.password]);

  const passwordStrength = useMemo(() => {
    const count = Object.values(passwordChecks).filter(Boolean).length;
    if (count <= 2) return { level: 'weak', text: '弱', color: 'bg-[var(--brand-color-error)]' };
    if (count <= 4) return { level: 'medium', text: '中等', color: 'bg-[var(--brand-color-warning)]' };
    return { level: 'strong', text: '强', color: 'bg-[var(--brand-color-success)]' };
  }, [passwordChecks]);

  const isPasswordValid = isPasswordMinLength(form.password);
  const legalAccepted =
    requiredLegalIds.length === 0 || requiredLegalIds.every((id) => acceptedLegalIds.includes(id));
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const emailCodeValid = isGoogleVerifiedEmail || /^\d{6}$/.test(form.emailCode.trim());
  const hasInteracted = Boolean(
    form.name
    || form.email
    || form.emailCode
    || form.password
    || acceptedLegalIds.length > 0,
  );
  const submitBlockReason = useMemo(() => {
    if (!hasInteracted) return '';
    if (!form.name.trim()) return '请填写姓名';
    if (!emailValid) return '请输入有效的邮箱地址';
    if (!emailCodeValid) return '请输入 6 位邮箱验证码';
    if (!isPasswordValid) return PASSWORD_TOO_SHORT_MESSAGE;
    if (!turnstileToken) return '请先完成人机验证';
    if (!legalAccepted) return '请先阅读并同意全部协议';
    return '';
  }, [
    emailCodeValid,
    emailValid,
    form.name,
    hasInteracted,
    isPasswordValid,
    legalAccepted,
    turnstileToken,
  ]);
  const canSubmit = Boolean(
    form.name.trim()
    && emailValid
    && emailCodeValid
    && isPasswordValid
    && turnstileToken
    && legalAccepted,
  );

  useEffect(() => {
    if (emailCountdown <= 0) return;
    const timer = window.setTimeout(() => setEmailCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [emailCountdown]);

  const sendEmailCode = async () => {
    setError('');
    if (!emailValid) {
      setError('请先输入有效的邮箱地址');
      return;
    }
    setEmailSending(true);
    try {
      const res = await fetch('/api/auth/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '邮箱验证码发送失败，请稍后重试');
        return;
      }
      setEmailCountdown(60);
    } catch {
      setError('邮箱验证码发送失败，请稍后重试');
    } finally {
      setEmailSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isPasswordValid) {
      setError(PASSWORD_TOO_SHORT_MESSAGE);
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          emailCode: isGoogleVerifiedEmail ? undefined : form.emailCode,
          password: form.password,
          turnstileToken,
          inviteToken: inviteToken && inviteInfo?.valid ? inviteToken : undefined,
          acceptedLegalIds,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.code === 'merge_required' && data.redirect) {
          window.location.href = withAuthCallback(data.redirect, returnPath);
          return;
        }
        resetTurnstile();
        setError(data.error || '注册失败，请重试。');
        setLoading(false);
        return;
      }

      if (data.merged && data.email) {
        const mergeTarget = data.registrationStage === 'email_verified'
          ? withAuthCallback('/register/complete', returnPath)
          : (returnPath || '/account');
        const signInResult = await signIn('credentials', {
          email: data.email,
          password: form.password,
          callbackUrl: mergeTarget,
          redirect: false,
        });
        if (signInResult?.error) {
          resetTurnstile();
          setError('账号已合并，但自动登录失败，请使用已有密码手动登录');
          setLoading(false);
          return;
        }
        window.location.href = signInResult?.url?.includes('/login/mfa')
          ? appendAuthCallbackUrl(signInResult.url, mergeTarget)
          : mergeTarget;
        return;
      }

      const completeTarget = withAuthCallback('/register/complete', returnPath);
      const signInResult = await signIn('credentials', {
        email: data.email ?? form.email,
        password: form.password,
        callbackUrl: completeTarget,
        redirect: false,
      });

      if (signInResult?.error) {
        resetTurnstile();
        setError('账号已创建但自动登录失败，请手动登录后继续完善资料');
        setLoading(false);
        return;
      }

      window.location.href = signInResult?.url?.includes('/login/mfa')
        ? appendAuthCallbackUrl(signInResult.url, completeTarget)
        : completeTarget;
    } catch {
      resetTurnstile();
      setError('注册失败，请重试。');
      setLoading(false);
    }
  };

  const handleOAuthRegister = async (provider: 'google' | 'wechat') => {
    setError('');
    setLinkingProvider(provider);
    try {
      const callbackUrl = withAuthCallback(
        `/register?${provider === 'google' ? 'oauth=google' : 'wechat=unlinked'}`,
        returnPath,
      );
      if (provider === 'wechat') {
        await signInWithWeChat(callbackUrl);
      } else {
        await signIn(provider, { callbackUrl });
      }
    } catch (oauthError) {
      if (oauthError instanceof WeChatMobileUnavailableError) {
        setError('手机/微信内注册需配置公众号授权。配置完成前请使用邮箱注册，或在电脑端扫码。');
      } else {
        setError(`${provider === 'google' ? 'Google' : '微信'} 注册启动失败，请重试`);
      }
      setLinkingProvider(null);
    }
  };

  const showGoogleButton = isGoogleLoginEnabled();
  const inputClass = `w-full min-h-[44px] rounded-brand pl-10 pr-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`;

  if (sessionStatus === 'authenticated' && !arrivedLoggedOut.current && (returnPath || wechat === 'unlinked')) {
    return <AccountRecordLoading shape="detail" message="正在进入账户…" />;
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 items-center justify-center px-4 pt-8 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:py-8 lg:pb-16">
        <div className="w-full max-w-md mx-auto">
      <div className="libereal-panel rounded-brand-lg p-5 sm:p-8">
        <StepIndicator
          steps={REGISTRATION_STEPS}
          currentStep={0}
          label="注册进度"
          className="mb-5"
        />

        <div className="text-center mb-6">
          <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-1 libereal-heading-balance">
            创建账户
          </h1>
        </div>

        {inviteToken && inviteInfo?.valid && (
          <div className="mb-5 flex items-start gap-2 rounded-brand border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-text)]">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--brand-color-success-text)]" />
            <span className="tabular-nums">
              {inviteInfo.inviterDisplayName}
              {inviteInfo.inviterInstitutionName ? `（${inviteInfo.inviterInstitutionName}）` : ''}
              邀请您注册 LIBEREAL。完成注册并通过身份认证后，双方将各获得 {(inviteInfo.rewardPoints ?? 2000).toLocaleString('zh-CN')} 绿色积分。
            </span>
          </div>
        )}
        {inviteToken && inviteInfo && !inviteInfo.valid && (
          <div className="mb-5 flex items-start gap-2 rounded-brand border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-text)]">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--brand-color-warning-text)]" />
            <span>{inviteInfo.error}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-5 flex items-center gap-2 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="mb-5 flex items-start gap-2 rounded-brand border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-text)]">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--brand-color-warning-text)]" />
            <span>{notice}</span>
          </div>
        )}

        <div className="mb-6 flex flex-col gap-3">
          {wechatHint && (
            <p className="rounded-brand border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-3 py-2 text-[length:var(--type-meta)] text-[var(--brand-color-text)]">
              {wechatHint}
            </p>
          )}
          {showGoogleButton && (
            <LoadingButton
              type="button"
              onClick={() => handleOAuthRegister('google')}
              disabled={linkingProvider === 'wechat'}
              loading={linkingProvider === 'google'}
              loadingLabel="正在跳转"
              className={`w-full ${uiSurfaces.buttonSecondary}`}
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              使用 Google 注册
            </LoadingButton>
          )}
          <LoadingButton
            type="button"
            onClick={() => handleOAuthRegister('wechat')}
            disabled={linkingProvider === 'google' || !wechatLoginAvailable}
            loading={linkingProvider === 'wechat'}
            loadingLabel="正在跳转"
            className={`w-full ${uiSurfaces.buttonSecondary}`}
          >
            <Image src="/images/wechat-logo.svg" alt="" width={28} height={28} className="h-5 w-5 shrink-0" />
            {wechatButtonLabel}
          </LoadingButton>
        </div>

        <div className="relative mb-6">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[var(--surface-border)]" />
          </div>
          <div className="relative flex justify-center text-[length:var(--type-meta)]">
            <span className="bg-[var(--brand-color-bg-container)] px-3 text-[var(--brand-color-text-secondary)]">
              或填写邮箱信息注册
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-name" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
              姓名 <span className="text-[var(--brand-color-error-text)]">*</span>
            </label>
            <div className="relative">
              <User className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${uiSurfaces.mutedText}`} />
              <input
                id="register-name"
                type="text"
                autoComplete="name"
                required
                placeholder="张三"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label htmlFor="register-email" className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                邮箱 <span className="text-[var(--brand-color-error-text)]">*</span>
              </label>
              {isGoogleVerifiedEmail && (
                <span className={`inline-flex items-center gap-1 text-xs font-medium ${uiSurfaces.statusSuccess}`}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Google 已验证，免邮箱验证码
                </span>
              )}
            </div>
            <div className="relative">
              <Mail className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${uiSurfaces.mutedText}`} />
              <input
                id="register-email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@institution.edu.cn"
                value={form.email}
                onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                readOnly={isGoogleVerifiedEmail || oauth === 'google'}
                className={inputClass}
              />
            </div>
          </div>

          {!isGoogleVerifiedEmail && (
            <div>
              <label htmlFor="register-email-code" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                邮箱验证码 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative min-w-0 flex-1">
                  <OtpCodeInput
                    id="register-email-code"
                    value={form.emailCode}
                    onChange={(code) => setForm((prev) => ({ ...prev, emailCode: code }))}
                    required
                    maxLength={6}
                    pattern={null}
                    className="min-w-0 flex-1 tabular-nums"
                  />
                </div>
                <LoadingButton
                  type="button"
                  onClick={sendEmailCode}
                  loading={emailSending}
                  loadingLabel="正在发送验证码"
                  disabled={emailCountdown > 0 || !emailValid}
                  className={`w-full sm:w-auto shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}
                >
                  {emailCountdown > 0 ? `${emailCountdown}s` : '获取验证码'}
                </LoadingButton>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="register-password" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
              设置密码 <span className="text-[var(--brand-color-error-text)]">*</span>
            </label>
            <PasswordInput
              id="register-password"
              label="设置密码"
              autoComplete="new-password"
              required
              placeholder={`至少 ${PASSWORD_MIN_LENGTH} 位（建议包含大小写、数字和符号）`}
              value={form.password}
              onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
            />
            {form.password.length > 0 && (
              <div className="mt-2">
                <div className="flex items-center gap-1.5 mb-2">
                  <div className="flex-1 h-1.5 bg-[var(--brand-color-bg-muted)] rounded-full overflow-hidden">
                    <div className={`h-full transition-all ${passwordStrength.color}`} style={{ width: `${(Object.values(passwordChecks).filter(Boolean).length / 5) * 100}%` }} />
                  </div>
                  <span className={`text-xs font-medium tabular-nums ${uiSurfaces.mutedText}`}>{passwordStrength.text}</span>
                </div>
                <div className="grid grid-cols-2 gap-1 text-xs">
                  <div className={`flex items-center gap-1 ${passwordChecks.length ? uiSurfaces.statusSuccess : uiSurfaces.mutedText}`}>
                    {passwordChecks.length ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} {PASSWORD_MIN_LENGTH}位以上（必填）
                  </div>
                  <div className={`flex items-center gap-1 ${passwordChecks.uppercase ? uiSurfaces.statusSuccess : uiSurfaces.mutedText}`}>
                    {passwordChecks.uppercase ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} 大写字母
                  </div>
                  <div className={`flex items-center gap-1 ${passwordChecks.lowercase ? uiSurfaces.statusSuccess : uiSurfaces.mutedText}`}>
                    {passwordChecks.lowercase ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} 小写字母
                  </div>
                  <div className={`flex items-center gap-1 ${passwordChecks.digit ? uiSurfaces.statusSuccess : uiSurfaces.mutedText}`}>
                    {passwordChecks.digit ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} 数字
                  </div>
                  <div className={`flex items-center gap-1 ${passwordChecks.special ? uiSurfaces.statusSuccess : uiSurfaces.mutedText}`}>
                    {passwordChecks.special ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} 符号（建议）
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4">
            <TurnstileWidget
              onVerify={(token) => setTurnstileToken(token)}
              onExpire={() => setTurnstileToken('')}
              theme="auto"
              resetSignal={turnstileReset}
            />
          </div>

          <p className={`mt-3 text-xs leading-relaxed ${uiSurfaces.mutedText}`}>
            本网站仅面向高校、医院、科研院所及企业实验室采购人员（不向 18 岁以下未成年人提供服务）。请勿提交患者临床隐私、人类遗传资源或涉密科研数据。
          </p>

          <LegalConsentChecklist
            context="register"
            acceptedIds={acceptedLegalIds}
            onChange={setAcceptedLegalIds}
            onRequiredIdsChange={setRequiredLegalIds}
            className="mt-4"
          />

          <LoadingButton
            type="submit"
            loading={loading}
            loadingLabel="正在创建账户"
            disabled={!canSubmit}
            className={`w-full mt-2 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
          >
            下一步：完善机构资料
          </LoadingButton>
          {!canSubmit && submitBlockReason && (
            <p className={`text-xs text-center mt-1.5 ${uiSurfaces.mutedText}`}>{submitBlockReason}</p>
          )}
        </form>

        <div className="mt-5 text-center">
          <Link
            href={returnPath ? `/login?callbackUrl=${encodeURIComponent(returnPath)}` : '/login'}
            className={`min-h-[44px] inline-flex items-center text-[length:var(--type-button)] text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] ${uiSurfaces.focusRing}`}
          >
            已有账户？<span className="ml-1 font-medium text-[var(--brand-color-text-interactive)]">立即登录</span>
          </Link>
        </div>
      </div>

      <div className="mt-4 text-center">
        <Link
          href="/"
          className={`min-h-[44px] inline-flex items-center justify-center gap-1 text-[length:var(--type-button)] text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] ${uiSurfaces.focusRing}`}
        >
          <ArrowLeft className="w-4 h-4" /> 返回首页
        </Link>
      </div>
    </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function RegisterClient() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载表单…" />}>
      <RegisterForm />
    </Suspense>
  );
}
