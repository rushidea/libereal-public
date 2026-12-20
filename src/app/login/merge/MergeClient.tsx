'use client';

import { PasswordInput } from '@/components/security/SecurityStepUpDialog';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Shield, ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';

type MergeInfo = {
  provider: string;
  providerLabel: string;
  email: string;
  oauthEmail: string | null;
};

function MergeForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [info, setInfo] = useState<MergeInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/account/merge')
      .then((r) => r.json())
      .then((data) => {
        if (data.pending) {
          setInfo(data.pending);
        } else {
          const provider = searchParams.get('provider');
          const email = searchParams.get('email');
          if (provider && email) {
            setError('合并请求已过期，请重新使用第三方登录');
          }
        }
      })
      .catch(() => setError('无法加载合并信息'))
      .finally(() => setLoading(false));
  }, [searchParams]);

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info) return;

    setSubmitting(true);
    setError('');

    try {
      const res = await fetch('/api/account/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || '合并失败');
        setSubmitting(false);
        return;
      }

      const result = await signIn('credentials', {
        email: info.email,
        password,
        redirect: false,
      });

      if (result?.error) {
        router.push(`/login?callbackUrl=${encodeURIComponent('/account')}`);
        return;
      }

      router.push('/account');
      router.refresh();
    } catch {
      setError('网络错误，请重试');
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen libereal-service-page flex items-center justify-center">
        <div className="w-full max-w-md"><AccountRecordLoading inline shape="detail" message="正在加载合并信息…" /></div>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader />
        <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
          <div className="w-full max-w-md bg-[var(--brand-color-bg-container)] backdrop-blur-md rounded-brand-lg shadow-xl border border-[var(--surface-border)] p-8 text-center">
            <AlertCircle className="w-10 h-10 text-[var(--brand-color-text)] mx-auto mb-4" />
            <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-2 libereal-heading-balance">无法合并账户</h1>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] mb-6">{error || '请重新尝试第三方登录'}</p>
            <Link href="/login" className="text-[var(--brand-color-text-interactive)] font-medium hover:underline min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] inline-flex items-center text-[length:var(--type-button)]">
              返回登录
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
      <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
        <div className="w-full max-w-md">
          <div className="libereal-panel rounded-brand-lg p-5 sm:p-8">
            <div className="text-center mb-6">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-100">
                <Shield className="h-6 w-6 text-[var(--brand-color-text-interactive)]" />
              </div>
              <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-1 libereal-heading-balance">合并账户</h1>
              <p className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)]">验证身份以绑定 {info.providerLabel}</p>
            </div>

            <div className="mb-6 rounded-xl border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-text)]">
              {info.provider === 'wechat' && !info.oauthEmail ? (
                <>
                  <p>
                    您正在通过微信登录，该微信尚未绑定账户。检测到邮箱 <strong>{info.email}</strong> 已有账户。
                  </p>
                  <p className="mt-2">请输入该邮箱账户的密码以绑定微信并合并账户，防止账户被他人接管。</p>
                </>
              ) : (
                <>
                  <p>
                    检测到 <strong>{info.providerLabel}</strong> 账号
                    {info.oauthEmail ? `（${info.oauthEmail}）` : ''} 与已有邮箱账户 <strong>{info.email}</strong> 匹配。
                  </p>
                  <p className="mt-2">请输入该邮箱账户的密码以确认合并，防止账户被他人接管。</p>
                </>
              )}
            </div>

            {error && (
              <div role="alert" className="mb-5 flex items-center gap-2 bg-[var(--brand-color-error-bg)] border border-[var(--brand-color-error-border)] text-[var(--brand-color-error-text)] dark:text-red-200 rounded-xl px-4 py-3 text-[length:var(--type-body)]">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleMerge} className="space-y-4">
              <div>
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">邮箱</label>
                <input
                  type="email"
                  value={info.email}
                  disabled
                  className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]"
                />
              </div>
              <div>
                <label htmlFor="merge-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1.5">账户密码</label>
                <PasswordInput id="merge-password" label="账户密码" autoComplete="current-password" required
                    placeholder="请输入已有账户密码"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)} />
              </div>
              <LoadingButton type="submit" loading={submitting} loadingLabel="正在验证并合并账户" disabled={!password} className={`w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>验证密码并合并账户</LoadingButton>
            </form>

            <div className="mt-5 text-center">
              <Link href="/login" className="text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] inline-flex items-center gap-1 min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]">
                <ArrowLeft className="w-4 h-4" /> 返回登录
              </Link>
            </div>
          </div>
        </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function MergeClient() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载表单…" />}>
      <MergeForm />
    </Suspense>
  );
}
