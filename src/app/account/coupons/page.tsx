'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Ticket } from 'lucide-react';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { EmptyState } from '@/components/ui';
import { formatDate } from '@/components/ui/formatDate';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';

type CouponCard = {
  instanceId: string;
  code: string;
  name: string;
  type: 'threshold' | 'unrestricted';
  threshold: number;
  discount: number;
  expiresAt: string | null;
  scopeLabel: string;
};

export default function MyCouponsPage() {
  const [coupons, setCoupons] = useState<CouponCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unauthorized, setUnauthorized] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/coupons')
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setUnauthorized(true);
          return [];
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '优惠券加载失败');
        return Array.isArray(data) ? data : [];
      })
      .then((data) => { if (active) setCoupons(data); })
      .catch((failure) => { if (active) setError(failure instanceof Error ? failure.message : '优惠券加载失败'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 pb-24 sm:px-6 sm:py-8 lg:pb-8">
        <div className="hidden sm:block">
          <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '我的账户', href: '/account' }, { label: '我的优惠券' }]} />
        </div>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
          <AccountSidebar activeKey="coupons" />
          <section className="min-w-0 flex-1 space-y-5">
            <header className="border-b border-[var(--brand-color-border)] pb-4 pt-1">
              <h1 className="libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">我的优惠券</h1>
              <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>下单时选择券码，抵扣仅作用于券的适用范围。</p>
            </header>
            {unauthorized && (
              <div className={`${uiSurfaces.panel} rounded-brand-lg px-5 py-4`}>
                <p className={`text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>请先 <Link href="/login" className={`inline-flex min-h-[44px] items-center font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>登录</Link> 后查看优惠券。</p>
              </div>
            )}
            {error && (
              <p role="alert" className="rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{error}</p>
            )}
            {loading && <AccountRecordLoading inline message="正在读取优惠券…" />}
            {!loading && !unauthorized && coupons.length === 0 && !error && (
              <EmptyState title="暂无可用优惠券" icon={<Ticket />} className={`rounded-brand-lg ${uiSurfaces.panel}`} />
            )}
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {coupons.map((coupon) => (
                <li key={coupon.instanceId} className={`${uiSurfaces.panel} flex flex-col overflow-hidden rounded-brand-lg sm:flex-row`}>
                  <div className="flex shrink-0 flex-col items-center justify-center border-b border-[var(--brand-color-border)] bg-[var(--surface-muted)] px-5 py-5 text-center sm:w-36 sm:border-b-0 sm:border-r">
                    <p className="text-[length:var(--type-display)] font-medium leading-none tracking-[-0.02em] text-[var(--brand-color-error-text)] tabular-nums dark:text-red-300">
                      ¥{coupon.discount}
                    </p>
                    <p className={`mt-2 text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                      {coupon.type === 'threshold' ? `满 ¥${coupon.threshold} 可用` : '无门槛'}
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-4 sm:p-5">
                    <div>
                      <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{coupon.name}</p>
                      <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                        <span>适用范围：</span>
                        <span>{coupon.scopeLabel || '全站商品'}</span>
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[length:var(--type-card-meta)]">
                        <span className={uiSurfaces.textSecondary}>券码</span>
                        <span className={`break-all ${uiSurfaces.inlineCode}`}>{coupon.code}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--brand-color-border)] pt-2.5">
                      <p className={`text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                        {coupon.expiresAt ? `有效期至 ${formatDate(coupon.expiresAt)}` : '长期有效'}
                      </p>
                      <Link
                        href="/products/catalog"
                        className={`inline-flex min-h-[44px] shrink-0 items-center text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                      >
                        去使用
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
