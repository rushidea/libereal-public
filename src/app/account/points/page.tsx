'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { Coins, Package, FileText, AlertCircle, Info, Wallet } from 'lucide-react';
import {
  formatBluePointsFromCents,
  formatPoints,
  WALLET_TYPE_LABELS,
  type WalletType,
} from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { EmptyState, RelativeTime, StatusDot } from '@/components/ui';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
import Breadcrumb from '@/components/Breadcrumb';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import PointsProductCard from '@/components/points/PointsProductCard';
import PointsHistoryTable from '@/components/points/PointsHistoryTable';
import GroupPointsHistoryTable, { type GroupPointsLog } from '@/components/points/GroupPointsHistoryTable';
import RedemptionForm from '@/components/points/RedemptionForm';
import PointsTopupSection, { type PointsBalanceView } from '@/components/points/PointsTopupSection';
import { useRouter } from 'next/navigation';

interface Product {
  id: string;
  name: string;
  description: string | null;
  category: string;
  imageUrl: string | null;
  pointsCost: number;
  stock: number;
  metadata: string | null;
}

interface LogEntry {
  id: string;
  delta: number;
  type: string;
  walletType?: string | null;
  expiresAt?: string | null;
  expiredAt?: string | null;
  reason: string | null;
  adminEmail: string | null;
  createdAt: string;
}

interface Redemption {
  id: string;
  productName: string;
  pointsCost: number;
  status: string;
  shippingInfo: string | null;
  trackingNumber: string | null;
  variantName: string | null;
  createdAt: string;
}

const REDEMPTION_STATUS_LABELS = {
  pending: { label: '待处理', tone: 'warning' },
  shipped: { label: '已发货', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
} as const;

function MyPointsPage() {
  const { data: session, status } = useSession();
  useEffect(() => {
    if (status === 'unauthenticated') window.location.replace('/login?callbackUrl=/account/points');
  }, [status]);

  const viewerId = status === 'authenticated' ? session?.user?.id : null;
  if (!viewerId) return <AccountRecordLoading shape="detail" message="正在读取积分账户…" />;
  return <PointsPageContent key={viewerId} />;
}

function PointsPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  useMarkNotificationModuleRead('points');
  const tabParam = searchParams.get('tab');
  const topupId = searchParams.get('topup');
  const initialTab = topupId ? 'topup' : (
    tabParam === 'history' || tabParam === 'redemptions' || tabParam === 'topup' || tabParam === 'shop'
      ? tabParam
      : 'shop'
  ) as 'shop' | 'history' | 'redemptions' | 'topup';

  const [tab, setTab] = useState<'shop' | 'history' | 'redemptions' | 'topup'>(initialTab);
  const [currentPoints, setCurrentPoints] = useState(0);
  const [currentTier, setCurrentTier] = useState('standard');
  const [pointsBalance, setPointsBalance] = useState<PointsBalanceView | null>(null);
  const [lastTopupId, setLastTopupId] = useState(topupId);
  const [showTopupNotice, setShowTopupNotice] = useState(Boolean(topupId));
  if (lastTopupId !== topupId) {
    setLastTopupId(topupId);
    if (topupId) {
      setShowTopupNotice(true);
      setTab('topup');
    }
  }

  const [products, setProducts] = useState<Product[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [loadingProducts, setLoadingProducts] = useState(true);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [groupLogs, setGroupLogs] = useState<GroupPointsLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [walletFilter, setWalletFilter] = useState<WalletType>('all');

  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [loadingRedemptions, setLoadingRedemptions] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedVariantIndex, setSelectedVariantIndex] = useState<number | undefined>(undefined);
  const [redeemError, setRedeemError] = useState('');
  const spendableGreenPoints = pointsBalance?.dualWallet?.personal.rebatePoints ?? 0;


  function switchTab(next: typeof tab) {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    params.delete('topup');
    router.replace(`/account/points?${params.toString()}`, { scroll: false });
  }

  const fetchBalance = useCallback(async () => {
    try {
      const res = await fetch('/api/points/balance');
      if (res.ok) {
        const data = await res.json();
        setPointsBalance({
          personalPoints: data.personalPoints ?? 0,
          group: data.group ?? null,
          dualWallet: data.dualWallet ?? null,
        });
        setCurrentPoints(data.personalPoints ?? 0);
      }
    } catch {}
  }, []);

  const fetchPoints = useCallback(async () => {
    try {
      const res = await fetch('/api/points/logs');
      if (res.ok) {
        const data = await res.json();
        setCurrentPoints(data.currentPoints ?? 0);
        setCurrentTier(data.currentTier ?? 'standard');
        setGroupLogs(data.groupLogs || []);
      }
    } catch {}
    await fetchBalance();
  }, [fetchBalance]);

  const fetchProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const res = await fetch('/api/points/products');
      if (res.ok) {
        const data = await res.json();
        setProducts(data.products || []);
      }
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  const fetchLogs = useCallback(async (activeWallet: WalletType = walletFilter) => {
    setLoadingLogs(true);
    try {
      const qs = activeWallet !== 'all' ? `?walletType=${encodeURIComponent(activeWallet)}` : '';
      const res = await fetch(`/api/points/logs${qs}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
        setGroupLogs(data.groupLogs || []);
      }
    } finally {
      setLoadingLogs(false);
    }
  }, [walletFilter]);

  const fetchRedemptions = useCallback(async () => {
    setLoadingRedemptions(true);
    try {
      const res = await fetch('/api/points/my-redemptions');
      if (res.ok) {
        const data = await res.json();
        setRedemptions(data.redemptions || []);
      }
    } finally {
      setLoadingRedemptions(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void fetchPoints(); });
    return () => { active = false; };
  }, [fetchPoints]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (tab === 'shop') void fetchProducts();
      if (tab === 'history') void fetchLogs(walletFilter);
      if (tab === 'redemptions') void fetchRedemptions();
    });
    return () => { active = false; };
  }, [tab, walletFilter, fetchProducts, fetchLogs, fetchRedemptions]);

  async function handleRedeem(shippingInfo?: { name: string; phone: string; address: string }, variantIndex?: number) {
    if (!selectedProduct) return;
    setRedeemError('');
    const res = await fetch('/api/points/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: selectedProduct.id, shippingInfo, variantIndex }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '兑换失败');
    }
    setSelectedProduct(null);
    setSelectedVariantIndex(undefined);
    await fetchPoints();
    switchTab('redemptions');
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="tabular-nums mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '积分与双钱包' },
        ]} />

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="points" />
          <div className="min-w-0 flex-1">
        <header className="mb-4 pt-1">
          <h1 className="libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">
            双钱包与积分账户
          </h1>
        </header>

        <div className={`mb-5 flex items-center gap-2 rounded-brand px-4 py-2.5 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] ${uiSurfaces.panel}`}>
          <Info className="h-3.5 w-3.5 shrink-0" />
          <p>
            <span className="font-medium text-[var(--brand-color-text)]">温馨提示：</span>
            实物会员礼不指定具体品牌和款式，具体发货商品以当时合作供应商实际供货为准。
          </p>
        </div>

        {showTopupNotice && (
          <div role="status" className={`mb-4 rounded-brand p-3 ${uiSurfaces.statusSuccess}`}>
            已返回账户钱包页；在线现金充值通道已关闭，历史余额可继续在订单结算页使用。
          </div>
        )}

        <section className={`mb-6 overflow-hidden rounded-brand-lg ${uiSurfaces.panelStrong} ${uiSurfaces.text}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-border)] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <Coins className={`h-4 w-4 ${uiSurfaces.textInteractive}`} />
              <span className="text-[length:var(--type-body)] font-medium">我的双钱包与积分账户</span>
            </div>
            <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">当前等级：{currentTier}</span>
          </div>
          {pointsBalance?.dualWallet ? (
            <>
              <div className="grid grid-cols-1 divide-y divide-[var(--brand-color-border)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="px-5 py-5">
                  <div className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">蓝色积分</div>
                  <div className="mt-1.5 text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.02em] tabular-nums">
                    {formatBluePointsFromCents(pointsBalance.dualWallet.personal.cashWalletCents)} 蓝分
                  </div>
                  <div className="mt-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">无比例限制 · 永不过期</div>
                  {(pointsBalance.dualWallet.personal.lockedCashWalletCents ?? 0) > 0 && (
                    <div className="mt-1 text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)] tabular-nums">
                      账期担保冻结 {formatBluePointsFromCents(pointsBalance.dualWallet.personal.lockedCashWalletCents ?? 0)} 蓝分 · 可抵扣 {formatBluePointsFromCents(pointsBalance.dualWallet.personal.spendableCashWalletCents ?? Math.max(0, pointsBalance.dualWallet.personal.cashWalletCents - (pointsBalance.dualWallet.personal.lockedCashWalletCents ?? 0)))} 蓝分
                    </div>
                  )}
                </div>
                <div className="px-5 py-5">
                  <div className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">可用绿色积分</div>
                  <div className={`mt-1.5 text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.02em] tabular-nums ${uiSurfaces.textInteractive}`}>
                    {formatPoints(pointsBalance.dualWallet.personal.rebatePoints)} 绿分
                  </div>
                  <div className="mt-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">100 绿色积分 = 1 元 · 次年底清零</div>
                </div>
                <div className="px-5 py-5">
                  <div className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">待解冻绿色积分</div>
                  <div className="mt-1.5 text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.02em] tabular-nums">
                    {formatPoints(pointsBalance.dualWallet.personal.pendingRebatePoints)} 绿分
                  </div>
                  <div className="mt-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">确认收货满 30 天后自动入账</div>
                </div>
              </div>
              {pointsBalance.dualWallet.group && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--brand-color-border)] bg-[var(--surface-muted)] px-5 py-3 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] tabular-nums">
                  <div className="space-y-1">
                    <p>
                      {pointsBalance.dualWallet.group.status === 'pending'
                        ? `课题组「${pointsBalance.dualWallet.group.name}」待审核`
                        : `课题组「${pointsBalance.dualWallet.group.name}」：蓝色积分 ${formatBluePointsFromCents(pointsBalance.dualWallet.group.cashWalletCents)} 蓝分 · 可用绿色积分 ${formatPoints(pointsBalance.dualWallet.group.rebatePoints)} 绿分`}
                    </p>
                    {pointsBalance.dualWallet.group.status === 'active' && (pointsBalance.dualWallet.group.lockedCashWalletCents ?? 0) > 0 && (
                      <p className="text-[var(--brand-color-warning-text)]">
                        其中 {formatBluePointsFromCents(pointsBalance.dualWallet.group.lockedCashWalletCents ?? 0)} 蓝分正用于未结账期授信担保 · 当前可抵扣 {formatBluePointsFromCents(pointsBalance.dualWallet.group.spendableCashWalletCents ?? Math.max(0, pointsBalance.dualWallet.group.cashWalletCents - (pointsBalance.dualWallet.group.lockedCashWalletCents ?? 0)))} 蓝分
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="px-5 py-5">
              <div className="flex items-baseline gap-2">
                <span className="text-[length:var(--type-display)] font-medium tabular-nums">{formatPoints(currentPoints)}</span>
                <span className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">积分</span>
              </div>
              {pointsBalance?.group && (
                <p className="mt-2 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                  {pointsBalance.group.status === 'pending'
                    ? `课题组「${pointsBalance.group.name}」待审核`
                    : `课题组「${pointsBalance.group.name}」共享 ${formatPoints(pointsBalance.group.points)} 分`}
                </p>
              )}
            </div>
          )}
        </section>

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className={`inline-flex w-fit flex-wrap items-center gap-1 rounded-brand p-1 ${uiSurfaces.panel}`}>
            {[
              { key: 'shop' as const, label: '积分商城', icon: Package },
              { key: 'topup' as const, label: '钱包与课题组', icon: Wallet },
              { key: 'history' as const, label: '积分历史', icon: FileText },
              { key: 'redemptions' as const, label: '兑换记录', icon: Coins },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => switchTab(t.key)}
                  className={`flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-brand px-4 py-2 text-[length:var(--type-meta)] font-medium transition-colors ${
                    tab === t.key
                      ? uiSurfaces.buttonPrimary
                      : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                  } ${uiSurfaces.focusRing}`}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          {tab === 'shop' && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="兑换商品分类">
              {[
                { value: 'all', label: '全部' },
                { value: 'tool', label: '实用工具' },
                { value: 'digital', label: '数字商品' },
                { value: 'physical', label: '实物商品' },
              ].map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setCategoryFilter(f.value)}
                  aria-pressed={categoryFilter === f.value}
                  className={`min-h-[44px] min-w-[44px] rounded-brand border px-3.5 py-1.5 text-[length:var(--type-meta)] font-medium transition-colors ${
                    categoryFilter === f.value
                      ? uiSurfaces.buttonPrimary
                      : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                  } ${uiSurfaces.focusRing}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === 'topup' && (
          <PointsTopupSection balance={pointsBalance} onBalanceChange={fetchBalance} />
        )}

        {tab === 'shop' && (
          <div>
            {loadingProducts ? (
              <AccountRecordLoading inline shape="list" message="正在读取兑换商品…" />
            ) : products.length === 0 ? (
              <EmptyState icon={<Package />} title="暂无可兑换商品" className={`rounded-brand-lg ${uiSurfaces.panel}`} />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {products
                  .filter((p) => categoryFilter === 'all' || p.category === categoryFilter)
                  .map((p) => (
                    <PointsProductCard
                      key={p.id}
                      product={p}
                      userPoints={spendableGreenPoints}
                      onRedeem={(product, variantIndex) => {
                        setSelectedProduct(product);
                        setSelectedVariantIndex(variantIndex);
                      }}
                    />
                  ))}
              </div>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'cash_wallet', 'rebate_points', 'legacy'] as WalletType[]).map((wt) => (
                <button
                  key={wt}
                  type="button"
                  onClick={() => setWalletFilter(wt)}
                  aria-pressed={walletFilter === wt}
                  className={`min-h-[44px] min-w-[44px] rounded-brand border px-4 py-2 text-[length:var(--type-meta)] font-medium transition-colors ${
                    walletFilter === wt
                      ? uiSurfaces.buttonPrimary
                      : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                  } ${uiSurfaces.focusRing}`}
                >
                  {WALLET_TYPE_LABELS[wt]}
                </button>
              ))}
            </div>
            {loadingLogs ? (
              <AccountRecordLoading inline shape="table" message="正在读取钱包流水…" />
            ) : (
              <>
                <section className="space-y-3">
                  <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>个人账户流水</h2>
                  <PointsHistoryTable logs={logs} />
                </section>
                {pointsBalance?.group && (
                  <section className="space-y-3">
                    <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>课题组流水 · {pointsBalance.group.name}</h2>
                    <GroupPointsHistoryTable logs={groupLogs} />
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'redemptions' && (
          <div>
            {loadingRedemptions ? (
              <AccountRecordLoading inline shape="list" message="正在读取兑换记录…" />
            ) : redemptions.length === 0 ? (
              <EmptyState icon={<Package />} title="暂无兑换记录" secondaryAction={{ label: '浏览兑换商品', onClick: () => switchTab('shop') }} className={`rounded-brand-lg ${uiSurfaces.panel}`} />
            ) : (
              <div className={`divide-y divide-[var(--brand-color-border)] overflow-hidden rounded-brand-lg ${uiSurfaces.panel}`}>
                {redemptions.map((r) => {
                  const statusInfo = REDEMPTION_STATUS_LABELS[r.status as keyof typeof REDEMPTION_STATUS_LABELS] || REDEMPTION_STATUS_LABELS.pending;
                  const shipping = r.shippingInfo ? JSON.parse(r.shippingInfo) : null;
                  return (
                    <div key={r.id} className="p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="libereal-heading-balance text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                            {r.productName}
                            {r.variantName && (
                              <span className="ml-2 rounded border border-[var(--brand-color-border)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--brand-color-text-secondary)]">
                                {r.variantName}
                              </span>
                            )}
                          </h3>
                          <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                            <RelativeTime value={r.createdAt} />
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className={`text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                            -{formatPoints(r.pointsCost)} 绿分
                          </div>
                          <div className="mt-0.5 flex justify-end">
                            <StatusDot label={statusInfo.label} tone={statusInfo.tone} />
                          </div>
                        </div>
                      </div>
                      {shipping && (
                        <div className="mt-2 border-t border-[var(--brand-color-border)] pt-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          <p>收件人：{shipping.name} · {shipping.phone}</p>
                          <p className="mt-0.5">{shipping.address}</p>
                        </div>
                      )}
                      {r.trackingNumber && (
                        <p className="mt-1 font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          物流：{r.trackingNumber}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
          </div>
        </div>
      </main>

      {selectedProduct && (
        <RedemptionForm
          product={selectedProduct}
          variantIndex={selectedVariantIndex}
          onConfirm={handleRedeem}
          onCancel={() => { setSelectedProduct(null); setSelectedVariantIndex(undefined); }}
        />
      )}

      {redeemError && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)] dark:text-red-200 text-[length:var(--type-body)] rounded-lg px-4 py-2 flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          {redeemError}
        </div>
      )}

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <MyPointsPage />
    </Suspense>
  );
}
