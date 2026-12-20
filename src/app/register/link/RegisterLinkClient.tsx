'use client';

import { uiSurfaces } from '@/lib/ui-surfaces';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { StepIndicator } from '@/components/ui/StepIndicator';
import { AccountRecordLoading, useAccountNotice } from '@/components/account/AccountRecordState';
import { useState, useEffect, useLayoutEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { signIn, useSession } from 'next-auth/react';
import { signInWithWeChat } from '@/lib/wechat-sign-in';
import { useSearchParams } from 'next/navigation';
import { CheckCircle, AlertCircle, Link2 } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { isGoogleLoginEnabled } from '@/lib/auth-helpers';
import { sanitizeAuthCallbackUrl } from '@/lib/auth-callback-url';

function RegisterLinkForm() {
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();
  if (status === 'loading') return <AccountRecordLoading shape="detail" message="正在读取注册结果…" />;
  const scope = JSON.stringify([status, session?.user?.id, session?.user?.sessionId, searchParams.toString()]);
  return <RegistrationLinkOptions key={scope} searchParams={searchParams} />;
}

function RegistrationLinkOptions({ searchParams }: { searchParams: ReturnType<typeof useSearchParams> }) {
  const returnPath = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '');
  const [googleLinked, setGoogleLinked] = useState(false);
  const [wechatLinked, setWechatLinked] = useState(false);
  const [linkingProvider, setLinkingProvider] = useState<'google' | 'wechat' | null>(null);
  const googleStatus = searchParams.get('oauthLink');
  const wechatStatus = searchParams.get('wechatLink');
  const oauthLinkMsg = googleStatus === 'conflict' || wechatStatus === 'conflict'
    ? '该第三方账号已绑定其他账户'
    : wechatStatus === 'success' ? '微信账号绑定成功' : googleStatus === 'success' ? 'Google 账号绑定成功' : '';
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const activeViewer = useRef(false);
  useLayoutEffect(() => {
    activeViewer.current = true;
    return () => { activeViewer.current = false; };
  }, []);

  useEffect(() => {
    fetch('/api/profile')
      .then((r) => r.json())
      .then((data) => {
        if (activeViewer.current && data.profile) {
          setGoogleLinked(!!data.profile.googleLinked);
          setWechatLinked(!!data.profile.wechatLinked);
        }
      });
  }, [searchParams]);

  const handleLinkProvider = async (provider: 'google' | 'wechat') => {
    clearNotice();
    setLinkingProvider(provider);
    try {
      const res = await fetch('/api/account/link-provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, source: 'register' }),
      });
      const data = await res.json();
      if (!activeViewer.current) return;
      if (!res.ok) {
        showNotice(data.error || '绑定失败');
        return;
      }
      if (provider === 'wechat') {
        await signInWithWeChat(data.callbackUrl);
      } else {
        await signIn(provider, { callbackUrl: data.callbackUrl });
      }
    } catch {
      if (activeViewer.current) showNotice('绑定启动失败，请重试');
    } finally {
      setLinkingProvider(null);
    }
  };

  const allLinked = googleLinked && wechatLinked;

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
        <div className="w-full max-w-md">
          <div className="libereal-panel rounded-brand-lg p-5 sm:p-8">
            <StepIndicator steps={['创建账户', '注册完成']} currentStep={1} label="注册进度" className="mb-5" />
            <div className="text-center mb-6">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-color-success-bg)]">
                <CheckCircle className="h-6 w-6 text-[var(--brand-color-success-text)]" />
              </div>
              <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-1 libereal-heading-balance">注册成功</h1>
              <p className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)]">绑定更多登录方式，下次登录更方便</p>
            </div>

            {notice && <div className="mb-5">{notice}</div>}
            {oauthLinkMsg && (
              <div className={`mb-5 flex items-center gap-2 rounded-xl px-4 py-3 text-[length:var(--type-body)] ${
 oauthLinkMsg.includes('成功')
 ? 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
 : 'border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)] dark:text-red-200'
 }`}>
                {oauthLinkMsg.includes('成功')
                  ? <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  : <AlertCircle className="w-4 h-4 flex-shrink-0" />}
                <span>{oauthLinkMsg}</span>
              </div>
            )}

            <div className="mb-4 rounded-xl border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-[length:var(--type-meta)] text-[var(--brand-color-text)]">
              <p className="font-medium text-[length:var(--type-body)] mb-1">⚠️ 您的注册资料已锁定</p>
              <p>单位/实验室、身份、导师信息注册后不可修改。<br />手机号一年内仅可更改一次。<br />如需修改请联系客服：<a href="/support" className="text-[var(--brand-color-text)] underline font-medium min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] inline-flex items-center text-[length:var(--type-button)]">帮助中心 →</a></p>
            </div>

            <div className="mb-4 flex items-center gap-2 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
              <Link2 className="w-4 h-4" />
              <span>可选：绑定第三方登录</span>
            </div>

            <div className="space-y-3 mb-6">
              {isGoogleLoginEnabled() && (
              <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--brand-color-bg-container)] border border-[var(--surface-border)]">
                    <svg className="h-4 w-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.02.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                    </svg>
                  </span>
                  <div>
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">Google 登录</p>
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{googleLinked ? '已绑定' : '绑定后可使用 Google 登录'}</p>
                  </div>
                </div>
                <LoadingButton onClick={() => handleLinkProvider('google')} disabled={googleLinked} loading={linkingProvider === 'google'} loadingLabel="正在打开授权" className={uiSurfaces.buttonSecondary}>{googleLinked ? '已绑定' : '绑定'}</LoadingButton>
              </div>
              )}

              <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                <div className="flex items-center gap-3">
                  <Image src="/images/wechat-logo.svg" alt="" width={28} height={28} className="h-9 w-9" />
                  <div>
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">微信登录</p>
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{wechatLinked ? '已绑定' : '绑定后可使用微信授权登录'}</p>
                  </div>
                </div>
                <LoadingButton onClick={() => handleLinkProvider('wechat')} disabled={wechatLinked} loading={linkingProvider === 'wechat'} loadingLabel="正在打开授权" className={uiSurfaces.buttonSecondary}>{wechatLinked ? '已绑定' : '绑定'}</LoadingButton>
              </div>
            </div>

            <Link
              href={returnPath || '/account'}
              className="w-full text-center bg-[var(--brand-color-primary)] hover:bg-[var(--brand-color-primary-active)]! text-[var(--brand-color-primary-text)] py-3 rounded-xl font-medium transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] inline-flex items-center text-[length:var(--type-button)]"
            >
              {allLinked ? '进入账户' : '跳过，稍后绑定'}
            </Link>

            <p className="mt-4 text-center text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
              也可稍后在「账户设置 → 登录方式」中绑定
            </p>
          </div>
        </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function RegisterLinkClient() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载注册结果…" />}>
      <RegisterLinkForm />
    </Suspense>
  );
}
