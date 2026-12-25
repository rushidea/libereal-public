'use client';

import { StepIndicator } from '@/components/ui/StepIndicator';
import OtpCodeInput from '@/components/security/OtpCodeInput';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Mail, AlertCircle, ArrowLeft, CheckCircle, Phone } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';

function ForgotPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetEmail = searchParams.get('email') ?? '';

  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState(presetEmail);
  const [phone, setPhone] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [smsSending, setSmsSending] = useState(false);
  const [smsCountdown, setSmsCountdown] = useState(0);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (smsCountdown <= 0) return;
    const timer = window.setTimeout(() => setSmsCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [smsCountdown]);

  const sendSmsCode = async () => {
    setError('');
    if (!phone.trim()) {
      setError('请先填写已验证手机号');
      return;
    }
    setSmsSending(true);
    try {
      const res = await fetch('/api/auth/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, purpose: 'reset-password' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? '验证码发送失败，请重试');
        return;
      }
      setSmsCountdown(60);
    } catch {
      setError('验证码发送失败，请重试');
    } finally {
      setSmsSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const body = method === 'email'
        ? { method, email: email.trim() }
        : { method, phone, smsCode };
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? '发送失败，请重试');
        return;
      }

      if (method === 'phone' && data.resetToken) {
        router.replace(`/reset-password?token=${encodeURIComponent(data.resetToken)}`);
        return;
      }

      setSent(true);
    } catch {
      setError('网络错误，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] pt-6 lg:pb-12">
        <div className="w-full max-w-[440px]">
          <div className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}>
            <div className="p-6 sm:p-8">
              <StepIndicator
                steps={method === 'email' ? ['验证身份', '查收邮件'] : ['验证手机号', '设置新密码']}
                currentStep={sent && method === 'email' ? 1 : 0}
                label="找回密码进度"
                className="mb-6"
              />
              {sent ? (
                <div className="text-center">
                  <CheckCircle className="mx-auto mb-4 h-12 w-12 text-[var(--brand-color-text-interactive)]" />
                  <h1 className="libereal-heading-balance mb-2 text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">请查收邮件</h1>
                  <p className="text-[length:var(--type-card-body)] leading-relaxed text-[var(--brand-color-text-secondary)]">
                    如果该邮箱已注册，重置链接已发送至您的邮箱。链接 24 小时内有效，请检查收件箱与垃圾邮件文件夹。
                  </p>
                  <Link
                    href="/login"
                    className={`mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    返回登录
                  </Link>
                </div>
              ) : (
                <>
                  <div className="mb-6">
                    <h1 className="libereal-heading-balance mb-1 text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">找回密码</h1>
                    <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">通过已绑定机构邮箱或已验证手机号重置</p>
                  </div>

                  {error && (
                    <div role="alert" className="mb-5 flex items-center gap-2 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-card-body)] text-[var(--brand-color-error-text)] dark:text-red-200">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div
                    role="group"
                    aria-label="找回方式"
                    className="mb-6 grid grid-cols-2 gap-1 rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={method === 'email'}
                      onClick={() => { setMethod('email'); setError(''); }}
                      className={`min-h-[44px] rounded-brand px-3 py-2 text-[length:var(--type-button)] font-medium transition-colors ${
                        method === 'email'
                          ? uiSurfaces.buttonPrimary
                          : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                      } ${uiSurfaces.focusRing}`}
                    >
                      邮箱找回
                    </button>
                    <button
                      type="button"
                      aria-pressed={method === 'phone'}
                      onClick={() => { setMethod('phone'); setError(''); }}
                      className={`min-h-[44px] rounded-brand px-3 py-2 text-[length:var(--type-button)] font-medium transition-colors ${
                        method === 'phone'
                          ? uiSurfaces.buttonPrimary
                          : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                      } ${uiSurfaces.focusRing}`}
                    >
                      手机找回
                    </button>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-4">
                    {method === 'email' ? (
                      <div>
                        <label htmlFor="forgot-email" className="mb-1.5 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">机构邮箱</label>
                        <div className="relative">
                          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]" />
                          <input
                            id="forgot-email"
                            type="email"
                            required
                            autoComplete="email"
                            placeholder="you@institution.edu.cn"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className={`${uiSurfaces.input} min-h-[44px] w-full rounded-brand py-2.5 pl-10 pr-3.5 text-[length:var(--type-body)] text-[var(--brand-color-text)]`}
                          />
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <label htmlFor="forgot-phone" className="mb-1.5 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">已验证手机号</label>
                          <div className="relative">
                            <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]" />
                            <input
                              id="forgot-phone"
                              type="tel"
                              required
                              inputMode="tel"
                              placeholder="注册账户绑定的手机号"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              className={`${uiSurfaces.input} min-h-[44px] w-full rounded-brand py-2.5 pl-10 pr-3.5 text-[length:var(--type-body)] text-[var(--brand-color-text)] tabular-nums`}
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="forgot-sms-code" className="mb-1.5 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">短信验证码</label>
                          <div className="flex gap-2">
                            <div className="relative min-w-0 flex-1">
                              <OtpCodeInput id="forgot-sms-code" value={smsCode} onChange={setSmsCode} required maxLength={6} pattern={null} describedBy="forgot-sms-limit" className="min-w-0 flex-1 tabular-nums" />
                            </div>
                            <LoadingButton onClick={sendSmsCode} loading={smsSending} loadingLabel="正在发送验证码" disabled={smsCountdown > 0} className={`shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}>{smsCountdown > 0 ? `${smsCountdown}s` : '获取验证码'}</LoadingButton>
                          </div>
                          <p id="forgot-sms-limit" className="mt-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">安全验证码每天最多发送 3 次。</p>
                        </div>
                      </>
                    )}

                    <LoadingButton type="submit" loading={loading} loadingLabel="正在处理找回请求" className={`min-h-[44px] w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>{method === 'email' ? '发送重置链接' : '验证并设置新密码'}</LoadingButton>
                  </form>
                </>
              )}
            </div>
          </div>

          {!sent && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-[length:var(--type-button)]">
              <Link
                href="/login"
                className={`inline-flex min-h-[44px] items-center gap-1 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                <ArrowLeft className="h-4 w-4" /> 返回登录
              </Link>
              <Link
                href="/"
                className={`inline-flex min-h-[44px] items-center text-[var(--brand-color-text-secondary)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                返回首页
              </Link>
            </div>
          )}
        </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function ForgotPasswordClient() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载表单…" />}>
      <ForgotPasswordForm />
    </Suspense>
  );
}
