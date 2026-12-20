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
        <main className="flex-1 flex items-center justify-center px-4 pt-12 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:py-12">
          <div className="w-full max-w-md text-center">
            <AlertCircle className="w-12 h-12 text-[var(--brand-color-text-secondary)] mx-auto mb-4" />
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-2 libereal-heading-balance">无效的重置链接</h2>
            <p className="text-[var(--brand-color-text-secondary)] mb-6">该重置链接无效或已过期，请重新申请</p>
            <Link href="/login" className="text-[var(--brand-color-text-interactive)] hover:text-[var(--brand-color-text-interactive-hover)] font-medium min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] inline-flex items-center text-[length:var(--type-button)]">返回登录</Link>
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
        <main className="flex-1 flex items-center justify-center px-4 pt-12 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:py-12">
          <div className="w-full max-w-md text-center">
            <StepIndicator steps={['设置新密码', '重置完成']} currentStep={1} label="重置密码进度" className="mb-5" />
            <CheckCircle className="w-14 h-14 text-[var(--brand-color-text-interactive)] mx-auto mb-4" />
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-2 libereal-heading-balance">密码重置成功</h2>
            <p className="text-[var(--brand-color-text-secondary)] mb-6">请使用新密码登录您的账户</p>
            <Link href="/login" className="inline-flex items-center justify-center gap-2 bg-[var(--brand-color-primary)] hover:bg-[var(--brand-color-primary-active)]! text-[var(--brand-color-primary-text)] px-6 py-3 rounded-lg font-medium transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]">
              前往登录
            </Link>
          </div>
        </main>
        <MobileBottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="flex-1 flex items-center justify-center px-4 pt-12 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:py-12">
        <div className="w-full max-w-md">
          <div className="libereal-panel rounded-brand-lg p-8">
            <StepIndicator steps={['设置新密码', '重置完成']} currentStep={0} label="重置密码进度" className="mb-5" />
            <div className="text-center mb-8">
              <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-1 libereal-heading-balance">设置新密码</h1>
              <p className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)]">请输入您的新密码</p>
            </div>

            {error && (
              <div role="alert" className="mb-5 flex items-center gap-2 bg-[var(--brand-color-error-bg)] border border-[var(--brand-color-error-border)] text-[var(--brand-color-error-text)] dark:text-red-200 rounded-lg px-4 py-3 text-[length:var(--type-body)]">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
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
                <label htmlFor="reset-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">新密码</label>
                <PasswordInput id="reset-password" label="新密码" autoComplete="new-password" required
                    placeholder={`至少 ${PASSWORD_MIN_LENGTH} 位`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)} />
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">确认密码</label>
                <PasswordInput id="reset-confirm-password" label="确认密码" autoComplete="new-password" required
                    placeholder="再次输入新密码"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)} />
              </div>

              <LoadingButton type="submit" loading={loading} loadingLabel="正在重置密码" disabled={!turnstileToken} className={`w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>确认重置</LoadingButton>
            </form>
          </div>

          <div className="mt-4 text-center">
            <Link href="/login" className="text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] flex items-center justify-center gap-1 min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]">
              <ArrowLeft className="w-4 h-4" /> 返回登录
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
