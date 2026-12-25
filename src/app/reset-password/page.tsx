'use client';

import { StepIndicator } from '@/components/ui/StepIndicator';
import { PasswordInput } from '@/components/security/SecurityStepUpDialog';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle, AlertCircle, ArrowLeft } from 'lucide-react';
import TurnstileWidget from '@/components/TurnstileWidget';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT_MESSAGE } from '@/lib/password-policy';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(PASSWORD_TOO_SHORT_MESSAGE);
      return;
    }
    if (password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    if (!turnstileToken) {
      setError('请先完成人机验证');
      return;
    }

    setLoading(true);
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password }),
    });
    const data = await res.json();
    setLoading(false);

    if (!res.ok) {
      setError(data.error ?? '重置失败，请重试');
    } else {
      setSuccess(true);
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader />
        <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] pt-6 lg:pb-12">
          <div className="w-full max-w-[440px]">
            <div className={`${uiSurfaces.panel} rounded-brand-lg p-6 text-center sm:p-8`}>
              <AlertCircle className="mx-auto mb-4 h-12 w-12 text-[var(--brand-color-text-secondary)]" />
              <h2 className="libereal-heading-balance mb-2 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)]">无效的重置链接</h2>
              <p className="mb-6 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">该重置链接无效或已过期，请重新申请</p>
              <Link href="/login" className={`inline-flex min-h-[44px] items-center justify-center rounded-brand px-5 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>返回登录</Link>
            </div>
          </div>
        </main>
        <MobileBottomNav />
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader />
        <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] pt-6 lg:pb-12">
          <div className="w-full max-w-[440px]">
            <div className={`${uiSurfaces.panel} rounded-brand-lg p-6 text-center sm:p-8`}>
              <StepIndicator steps={['设置新密码', '重置完成']} currentStep={1} label="重置密码进度" className="mb-6" />
              <CheckCircle className="mx-auto mb-4 h-12 w-12 text-[var(--brand-color-text-interactive)]" />
              <h2 className="libereal-heading-balance mb-2 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)]">密码重置成功</h2>
              <p className="mb-6 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">请使用新密码登录您的账户</p>
              <Link href="/login" className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-brand px-6 py-2.5 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>
                前往登录
              </Link>
            </div>
          </div>
        </main>
        <MobileBottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] pt-6 lg:pb-12">
        <div className="w-full max-w-[440px]">
          <div className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}>
            <div className="p-6 sm:p-8">
              <StepIndicator steps={['设置新密码', '重置完成']} currentStep={0} label="重置密码进度" className="mb-6" />
              <div className="mb-6">
                <h1 className="libereal-heading-balance mb-1 text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">设置新密码</h1>
                <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">请输入至少 {PASSWORD_MIN_LENGTH} 位新密码</p>
              </div>

              {error && (
                <div role="alert" className="mb-5 flex items-center gap-2 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-card-body)] text-[var(--brand-color-error-text)] dark:text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <TurnstileWidget
                    onVerify={(token) => setTurnstileToken(token)}
                    onExpire={() => setTurnstileToken('')}
                  />
                </div>

                <div>
                  <label htmlFor="reset-password" className="mb-1.5 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">新密码</label>
                  <PasswordInput id="reset-password" label="新密码" autoComplete="new-password" required
                      placeholder={`至少 ${PASSWORD_MIN_LENGTH} 位`}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)} />
                </div>

                <div>
                  <label htmlFor="reset-confirm-password" className="mb-1.5 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">确认密码</label>
                  <PasswordInput id="reset-confirm-password" label="确认密码" autoComplete="new-password" required
                      placeholder="再次输入新密码"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)} />
                </div>

                <LoadingButton type="submit" loading={loading} loadingLabel="正在重置密码" disabled={!turnstileToken} className={`min-h-[44px] w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>确认重置</LoadingButton>
              </form>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-[length:var(--type-button)]">
            <Link href="/login" className={`inline-flex min-h-[44px] items-center gap-1 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>
              <ArrowLeft className="h-4 w-4" /> 返回登录
            </Link>
            <Link href="/" className={`inline-flex min-h-[44px] items-center text-[var(--brand-color-text-secondary)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>
              返回首页
            </Link>
          </div>
        </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载表单…" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
