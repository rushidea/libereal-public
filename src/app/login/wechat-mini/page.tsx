'use client';

import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading, useAccountNotice } from '@/components/account/AccountRecordState';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, Copy, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { sanitizeAuthCallbackUrl } from '@/lib/auth-callback-url';

type ChallengeResponse = {
  challengeId: string;
  expiresAt: string;
  miniProgram: {
    appId: string | null;
    path: string;
    query: string;
    scheme: string | null;
    schemeError?: string | null;
  };
};

type StatusResponse = {
  status: 'pending' | 'linked' | 'unlinked' | 'expired' | 'consumed';
  expiresAt: string;
  linked?: boolean;
  needsRegistration?: boolean;
  error?: string;
};

type CompleteResponse = {
  ok?: boolean;
  redirectUrl?: string;
  error?: string;
};

function WeChatMiniLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '/account');
  const [challenge, setChallenge] = useState<ChallengeResponse | null>(null);
  const [statusText, setStatusText] = useState('正在创建微信小程序登录请求...');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [manualCopyValue, setManualCopyValue] = useState<string | null>(null);
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const [completing, setCompleting] = useState(false);
  const completedRef = useRef(false);

  const copyText = useMemo(() => {
    if (!challenge) return '';
    return [
      'LIBEREAL 微信小程序登录',
      `AppID: ${challenge.miniProgram.appId ?? '请先配置 NEXT_PUBLIC_WECHAT_MINI_APP_ID'}`,
      `路径: ${challenge.miniProgram.path}`,
      `参数: ${challenge.miniProgram.query}`,
      `challengeId: ${challenge.challengeId}`,
    ].join('\n');
  }, [challenge]);

  const createChallenge = useCallback(async () => {
    completedRef.current = false;
    setCompleting(false);
    setError(null);
    setChallenge(null);
    setManualCopyValue(null);
    setStatusText('正在创建微信小程序登录请求...');

    const response = await fetch('/api/auth/wechat-mini/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
    });
    const data = (await response.json()) as ChallengeResponse & { error?: string };
    if (!response.ok) throw new Error(data.error || '创建登录请求失败');

    setChallenge(data);
    setStatusText(data.miniProgram.scheme
      ? '请打开微信小程序完成授权，完成后回到本页。'
      : '小程序直达链接暂不可用，请复制参数后在小程序里粘贴。');
  }, []);

  const completeLogin = useCallback(async (challengeId: string) => {
    if (completedRef.current) return;
    completedRef.current = true;
    setCompleting(true);
    setStatusText('微信授权完成，正在登录...');

    const response = await fetch('/api/auth/wechat-mini/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ challengeId, callbackUrl }),
    });
    const data = (await response.json()) as CompleteResponse;
    if (!response.ok || !data.redirectUrl) {
      completedRef.current = false;
      throw new Error(data.error || '完成登录失败');
    }
    router.replace(data.redirectUrl);
  }, [callbackUrl, router]);

  useEffect(() => {
    createChallenge().catch((err) => {
      setError(err instanceof Error ? err.message : '创建登录请求失败');
      setStatusText('创建失败，请重试。');
    });
  }, [createChallenge]);

  useEffect(() => {
    if (!challenge) return;

    const poll = async () => {
      try {
        const response = await fetch(`/api/auth/wechat-mini/status?challengeId=${encodeURIComponent(challenge.challengeId)}`, {
          cache: 'no-store',
        });
        const data = (await response.json()) as StatusResponse;
        if (!response.ok) throw new Error(data.error || '读取登录状态失败');

        if (data.status === 'pending') {
          setStatusText('等待小程序授权中。完成后请返回本页，本页会自动登录。');
          return;
        }
        if (data.status === 'linked' || data.status === 'unlinked') {
          await completeLogin(challenge.challengeId);
          return;
        }
        if (data.status === 'expired') {
          setError('登录请求已过期，请重新发起。');
          setStatusText('请求已过期。');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '读取登录状态失败');
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 2500);
    return () => window.clearInterval(timer);
  }, [challenge, completeLogin]);

  const handleOpenMiniProgram = () => {
    if (!challenge?.miniProgram.scheme) {
      void handleCopy();
      return;
    }
    window.location.href = challenge.miniProgram.scheme;
  };

  const handleCopy = async () => {
    if (!copyText) return;
    clearNotice();
    setManualCopyValue(null);
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setManualCopyValue(copyText);
      showNotice('请复制小程序登录参数。', 'info');
    }
  };

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
        <div className="mb-4 flex w-full max-w-[440px] items-center justify-between gap-2">
          <Link href="/" className={`inline-flex min-h-[44px] items-center text-[length:var(--type-body)] font-medium tracking-[0.06em] ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}>
            LIBEREAL
          </Link>
          <Link
            href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            返回登录
          </Link>
        </div>

        <section className={`w-full max-w-[440px] rounded-brand-lg p-6 sm:p-8 ${uiSurfaces.panelStrong}`}>
          <div className="mb-6">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-brand border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)]">
              <Image src="/images/wechat-logo.svg" alt="" width={28} height={28} className="h-7 w-7" />
            </div>
            <h1 className={`mb-2 libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>使用微信小程序登录</h1>
            <p className={`text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
              保持本页打开，前往微信小程序授权后返回，本页会自动完成登录。
            </p>
          </div>

          {!challenge && !error && <div className="mb-5"><AccountRecordLoading inline shape="detail" message={statusText} /></div>}
          {(challenge || error) && (
            <div
              className={`mb-5 rounded-brand border p-4 text-[length:var(--type-body)] text-[var(--brand-color-text)] ${
                error && !challenge
                  ? 'border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)]'
                  : 'border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium text-[var(--brand-color-text)]">
                {completing ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />}
                <span>{statusText}</span>
              </div>
              {challenge && (
                <p className="mt-2 break-all text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                  登录参数：{challenge.miniProgram.query}
                </p>
              )}
              {challenge?.miniProgram.schemeError && (
                <p className="mt-2 break-all text-[length:var(--type-meta)] text-[var(--brand-color-text)]">
                  小程序直达链接未生成：{challenge.miniProgram.schemeError}
                </p>
              )}
              {error && <p role="alert" className="mt-2 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">{error}</p>}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleOpenMiniProgram}
              disabled={!challenge || completing}
              className={`flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-brand bg-[var(--brand-color-primary)] py-3 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-active)]! disabled:cursor-not-allowed disabled:opacity-60 ${uiSurfaces.focusRing}`}
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              {challenge?.miniProgram.scheme ? '打开微信小程序授权' : '复制小程序登录参数'}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!challenge || completing}
              className={`flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] py-3 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text)] transition-colors hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-60 ${uiSurfaces.focusRing}`}
            >
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? '已复制' : '复制参数备用'}
            </button>
            <button
              type="button"
              onClick={() => void createChallenge().catch((err) => setError(err instanceof Error ? err.message : '重试失败'))}
              disabled={completing}
              className={`flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-brand py-2 text-[length:var(--type-button)] text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] ${uiSurfaces.focusRing}`}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              重新生成登录请求
            </button>
          </div>

          {notice && <div className="mt-4">{notice}</div>}
          {manualCopyValue && manualCopyValue === copyText && (
            <div className="mt-4">
              <label htmlFor="wechat-mini-manual-copy" className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>小程序登录参数</label>
              <textarea
                id="wechat-mini-manual-copy"
                value={manualCopyValue}
                readOnly
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                rows={3}
                className={`mt-1 min-h-[44px] w-full resize-y px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input}`}
              />
            </div>
          )}

          <div className="mt-5 rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
            <p className="mb-2 font-medium text-[var(--brand-color-text)]">使用步骤</p>
            <ol className="list-inside list-decimal space-y-1.5">
              <li>点击打开微信小程序，或复制参数后在小程序里粘贴。</li>
              <li>小程序显示授权成功后，回到本页。</li>
              <li>本页检测到授权结果后会自动跳转。</li>
            </ol>
          </div>
        </section>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function WeChatMiniLoginPage() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载微信登录…" />}>
      <WeChatMiniLoginContent />
    </Suspense>
  );
}
