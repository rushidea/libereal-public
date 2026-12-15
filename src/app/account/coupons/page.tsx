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
          <section className="min-w-0 flex-1 space-y-4">
            <div className={`rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panelStrong}`}>
              <h1 className={`flex items-center gap-2 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
                <Ticket className="text-[var(--brand-color-text-interactive)]" size={22} /> 我的优惠券
              </h1>
              <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>下单时选择券码，抵扣仅作用于券的适用范围。</p>
            </div>
            {unauthorized && <p className={`text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>请先 <Link href="/login" className="text-[var(--brand-color-text-interactive)] min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">登录</Link> 后查看优惠券。</p>}
            {error && <p role="alert" className="text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{error}</p>}
            {loading && <AccountRecordLoading inline message="正在读取优惠券…" />}
            {!loading && !unauthorized && coupons.length === 0 && !error && (
              <EmptyState title="暂无可用优惠券" icon={<Ticket />} className={`rounded-brand-lg ${uiSurfaces.panel}`} />
            )}
            <ul className="space-y-3">
              {coupons.map((coupon) => (
                <li key={coupon.instanceId} className={`rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className={`font-medium ${uiSurfaces.titleText}`}>{coupon.name}</p>
                      <p className={`mt-1 text-[length:var(--type-body)] tabular-nums ${uiSurfaces.mutedText}`}>
                        {coupon.type === 'threshold' ? `满 ${coupon.threshold} 减 ${coupon.discount}` : `无门槛减 ${coupon.discount}`}
                      </p>
                      <p className={`mt-1 text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>{coupon.scopeLabel || '全站商品'}</p>
                    </div>
                    <p className={`break-all ${uiSurfaces.inlineCode}`}>{coupon.code}</p>
                  </div>
                  {coupon.expiresAt && (
                    <p className={`mt-2 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>有效期至 {formatDate(coupon.expiresAt)}</p>
                  )}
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
