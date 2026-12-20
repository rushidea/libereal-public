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
      <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
        <div className="w-full max-w-md">
          <div className="libereal-panel rounded-brand-lg p-5 sm:p-8">
            <StepIndicator
              steps={method === 'email' ? ['提交邮箱', '查收邮件'] : ['验证手机号', '设置新密码']}
              currentStep={sent && method === 'email' ? 1 : 0}
              label="找回密码进度"
              className="mb-5"
            />
            {sent ? (
              <div className="text-center">
                <CheckCircle className="w-12 h-12 text-[var(--brand-color-text-interactive)] mx-auto mb-4" />
                <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-2 libereal-heading-balance">请查收邮件</h1>
                <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
                  如果该邮箱已注册，重置链接已发送至您的邮箱。链接 24 小时内有效，请检查收件箱与垃圾邮件文件夹。
                </p>
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center gap-2 mt-6 text-[var(--brand-color-text-interactive)] hover:text-[var(--brand-color-text-interactive-hover)] font-medium min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  返回登录
                </Link>
              </div>
            ) : (
              <>
                <div className="text-center mb-8">
                  <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-1 libereal-heading-balance">忘记密码</h1>
                  <p className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)]">选择邮箱链接或已验证手机号完成找回</p>
                </div>

                {error && (
                  <div role="alert" className="mb-5 flex items-center gap-2 bg-[var(--brand-color-error-bg)] backdrop-blur-sm border border-[var(--brand-color-error-border)] text-[var(--brand-color-error-text)] dark:text-red-200 rounded-xl px-4 py-3 text-[length:var(--type-body)]">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="mb-5 grid grid-cols-2 rounded-xl bg-[var(--surface-muted)] p-1">
                  <button
                    type="button"
                    aria-pressed={method === 'email'}
                    onClick={() => { setMethod('email'); setError(''); }}
                    className={`min-h-[44px] rounded-lg px-3 py-2 text-[length:var(--type-body)] font-medium transition ${uiSurfaces.focusRing} ${method === 'email' ? 'bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-interactive)] shadow-sm' : 'text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)]'}`}
                  >
                    邮箱找回
                  </button>
                  <button
                    type="button"
                    aria-pressed={method === 'phone'}
                    onClick={() => { setMethod('phone'); setError(''); }}
                    className={`min-h-[44px] rounded-lg px-3 py-2 text-[length:var(--type-body)] font-medium transition ${uiSurfaces.focusRing} ${method === 'phone' ? 'bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-interactive)] shadow-sm' : 'text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)]'}`}
                  >
                    手机找回
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  {method === 'email' ? (
                    <div>
                    <label htmlFor="forgot-email" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">邮箱</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand-color-text-secondary)]" />
                      <input
                        id="forgot-email"
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="you@institution.edu.cn"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full border rounded-xl pl-10 pr-3.5 py-2.5 text-[var(--brand-color-text)] backdrop-blur-sm transition-all min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                      />
                    </div>
                    </div>
                  ) : (
                    <>

                      <div>
                    <label htmlFor="forgot-phone" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">已验证手机号</label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand-color-text-secondary)]" />
                      <input
                        id="forgot-phone"
                        type="tel"
                        required
                        inputMode="tel"
                        placeholder="注册账户绑定的手机号"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full border rounded-xl pl-10 pr-3.5 py-2.5 text-[var(--brand-color-text)] backdrop-blur-sm transition-all min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                      />
                    </div>
                      </div>

                      <div>
                    <label htmlFor="forgot-sms-code" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">短信验证码</label>
                    <div className="flex gap-2">
                      <div className="relative min-w-0 flex-1">
                        <OtpCodeInput id="forgot-sms-code" value={smsCode} onChange={setSmsCode} required maxLength={6} pattern={null} describedBy="forgot-sms-limit" className="min-w-0 flex-1 tabular-nums" />
                      </div>
                      <LoadingButton onClick={sendSmsCode} loading={smsSending} loadingLabel="正在发送验证码" disabled={smsCountdown > 0} className={`shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}>{smsCountdown > 0 ? `${smsCountdown}s` : '获取验证码'}</LoadingButton>
                    </div>
                    <p id="forgot-sms-limit" className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">安全验证码每天最多发送 3 次。</p>
                      </div>
                    </>
                  )}

                  <LoadingButton type="submit" loading={loading} loadingLabel="正在处理找回请求" className={`w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>{method === 'email' ? '发送重置链接' : '验证并设置新密码'}</LoadingButton>
                </form>
              </>
            )}
          </div>

          {!sent && (
            <div className="mt-4 text-center">
              <Link
                href="/login"
                className="text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] flex items-center justify-center gap-1 min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]"
              >
                <ArrowLeft className="w-4 h-4" /> 返回登录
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
