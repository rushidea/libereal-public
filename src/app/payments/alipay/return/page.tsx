'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import SiteFooter from '@/components/SiteFooter';
import AlipayPaymentStatusView from '@/components/payment/AlipayPaymentStatus';
import { LoadingButton } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { AlipayPaymentSummary } from '@/data/alipay-payment';

function AlipayReturnContent() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get('orderId');
  const [payment, setPayment] = useState<AlipayPaymentSummary | null>(null);
  const [checking, setChecking] = useState(Boolean(orderId));
  const [error, setError] = useState('');

  const checkPayment = useCallback(async () => {
    if (!orderId) {
      setChecking(false);
      setError('缺少订单信息');
      return null;
    }
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || '订单状态查询失败');
      setPayment(data.payment || null);
      setError('');
      return data.payment as AlipayPaymentSummary | null;
    } catch (queryError) {
      setError(queryError instanceof Error ? queryError.message : '订单状态查询失败');
      return null;
    } finally {
      setChecking(false);
    }
  }, [orderId]);

  useEffect(() => {
    let active = true;
    let checks = 0;
    void checkPayment();
    const timer = window.setInterval(async () => {
      if (!active || checks >= 60) {
        window.clearInterval(timer);
        return;
      }
      checks += 1;
      const latest = await checkPayment();
      if (latest && ['paid', 'expired', 'closed', 'failed'].includes(latest.status)) {
        window.clearInterval(timer);
      }
    }, 2_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [checkPayment]);

  const paid = payment?.status === 'paid';

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />
      <main className="mx-auto flex w-full max-w-[520px] flex-1 items-center px-4 py-16">
        <section className={`w-full rounded-brand-lg p-6 text-center tabular-nums sm:p-8 ${uiSurfaces.panelStrong}`}>
          <div
            className={`mx-auto flex h-12 w-12 items-center justify-center rounded-brand border ${
              paid
                ? 'border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
                : 'border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
            }`}
          >
            {paid ? <CheckCircle2 className="h-6 w-6" aria-hidden="true" /> : <LoaderCircle className={`h-6 w-6 ${checking || payment?.status === 'processing' || payment?.status === 'pending' ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />}
          </div>
          <h1 className={`mt-4 libereal-heading-balance text-[length:var(--type-section-mobile)] font-medium tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>{paid ? '付款成功' : '支付结果确认中'}</h1>
          <p className={`mt-2 text-[length:var(--type-body)] leading-6 ${uiSurfaces.textSecondary}`}>付款状态以支付宝异步通知为准，本页会自动更新。</p>
          {payment && <div className="mt-5"><AlipayPaymentStatusView payment={payment} /></div>}
          {error && <p role="alert" className="mt-4 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">{error}</p>}
          <div className="mt-6 flex flex-col justify-center gap-2 border-t border-[var(--brand-color-border)] pt-5 sm:flex-row">
            {!paid && (
              <LoadingButton
                onClick={() => { setChecking(true); void checkPayment(); }}
                loading={checking}
                loadingLabel="正在查询支付状态"
                className={`min-h-[44px] rounded-brand px-5 ${uiSurfaces.buttonSecondary}`}
              >
                <span className="inline-flex items-center gap-2"><RefreshCw aria-hidden="true" className="h-4 w-4" /> 刷新状态</span>
              </LoadingButton>
            )}
            <Link href={orderId ? `/account/orders/${encodeURIComponent(orderId)}` : '/account/orders'} className={`inline-flex min-h-[44px] items-center justify-center rounded-brand px-5 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>
              查看订单
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

export default function AlipayReturnPage() {
  return (
    <Suspense fallback={null}>
      <AlipayReturnContent />
    </Suspense>
  );
}
