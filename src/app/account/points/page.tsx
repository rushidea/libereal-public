'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { Coins, Filter, Package, FileText, AlertCircle, Info, Wallet } from 'lucide-react';
import {
  formatPoints,
  formatBluePointsFromCents,
  WALLET_TYPE_LABELS,
  type WalletType,
} from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';
import AdaptiveHeader from '@/components/AdaptiveHeader';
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

const REDEMPTION_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: '待处理', color: uiSurfaces.semantic.badge.warning },
  shipped: { label: '已发货', color: uiSurfaces.semantic.badge.info },
  completed: { label: '已完成', color: uiSurfaces.semantic.badge.success },
  cancelled: { label: '已取消', color: uiSurfaces.semantic.badge.default },
};

function MyPointsPage() {
  const { data: session, status } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  useMarkNotificationModuleRead('points');
  const tabParam = searchParams.get('tab');
  const initialTab = (
    tabParam === 'history' || tabParam === 'redemptions' || tabParam === 'topup' || tabParam === 'shop'
      ? tabParam
      : 'shop'
  ) as 'shop' | 'history' | 'redemptions' | 'topup';

  const [tab, setTab] = useState<'shop' | 'history' | 'redemptions' | 'topup'>(initialTab);
  const [currentPoints, setCurrentPoints] = useState(0);
  const [currentTier, setCurrentTier] = useState('standard');
  const [pointsBalance, setPointsBalance] = useState<PointsBalanceView | null>(null);
  const [topupNotice, setTopupNotice] = useState('');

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

  useEffect(() => {
    if (status === 'unauthenticated') {
      window.location.replace('/login?callbackUrl=/account/points');
    }
  }, [status]);

  useEffect(() => {
    const topupId = searchParams.get('topup');
    if (topupId) {
      setTopupNotice('充值请求已提交，到账后积分将自动入账。');
      setTab('topup');
    }
  }, [searchParams]);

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
    if (status === 'authenticated') {
      fetchPoints();
    }
  }, [status, fetchPoints]);

  useEffect(() => {
    if (status === 'authenticated') {
      if (tab === 'shop') fetchProducts();
      if (tab === 'history') fetchLogs(walletFilter);
      if (tab === 'redemptions') fetchRedemptions();
    }
  }, [tab, status, walletFilter, fetchProducts, fetchLogs, fetchRedemptions]);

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

  if (status === 'loading') {
    return (
      <div className="min-h-screen libereal-service-page flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen libereal-service-page flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 pb-8">
        <div className={`mb-4 p-3 ${uiSurfaces.statusWarning} rounded-xl flex items-start gap-2 text-sm`}>
          <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <p>
            <span className="font-medium">温馨提示：</span>
            所有实物会员礼均为盲盒形式。
          </p>
        </div>

        {topupNotice && (
          <div className={`mb-4 p-3 ${uiSurfaces.statusSuccess} rounded-xl text-sm`}>
            {topupNotice}
          </div>
        )}

        <div className={`rounded-2xl p-6 mb-6 tabular-nums ${uiSurfaces.panelStrong}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <Coins className="w-6 h-6" />
              <span className="text-sm opacity-90">我的积分账户</span>
            </div>
            <span className="text-xs opacity-85">当前等级：{currentTier}</span>
          </div>
          {pointsBalance?.dualWallet ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className={`rounded-xl ${uiSurfaces.toolbar} px-4 py-3`}>
                  <div className="text-xs opacity-85">蓝色积分</div>
                  <div className="mt-1 text-2xl font-medium tabular-nums">
                    {formatBluePointsFromCents(pointsBalance.dualWallet.personal.cashWalletCents)} 蓝分
                  </div>
                  <div className="mt-1 text-xs opacity-80">无比例限制 · 永不过期</div>
                </div>
                <div className={`rounded-xl ${uiSurfaces.toolbar} px-4 py-3`}>
                  <div className="text-xs opacity-85">可用绿色积分</div>
                  <div className="mt-1 text-2xl font-medium tabular-nums">
                    {formatPoints(pointsBalance.dualWallet.personal.rebatePoints)} 绿分
                  </div>
                  <div className="mt-1 text-xs opacity-80">100 绿色积分 = 1 元 · 次年底清零</div>
                </div>
                <div className={`rounded-xl ${uiSurfaces.toolbar} px-4 py-3`}>
                  <div className="text-xs opacity-85">待解冻绿色积分</div>
                  <div className="mt-1 text-2xl font-medium tabular-nums">
                    {formatPoints(pointsBalance.dualWallet.personal.pendingRebatePoints)} 绿分
                  </div>
                  <div className="mt-1 text-xs opacity-80">收到回款且确认收货满 30 天过投诉期后自动解冻入账</div>
                </div>
              </div>
              {currentPoints > 0 && (
                <p className="text-xs opacity-90 mt-3 tabular-nums">
                  历史积分账户余额：{formatPoints(currentPoints)} 积分（1 积分 = 1 元，结账可选历史积分模式）
                </p>
              )}
              {pointsBalance.dualWallet.group && (
                <p className="text-xs opacity-90 mt-2 tabular-nums">
                  {pointsBalance.dualWallet.group.status === 'pending'
                    ? `课题组「${pointsBalance.dualWallet.group.name}」待审核`
                    : `课题组「${pointsBalance.dualWallet.group.name}」：蓝色积分 ${formatBluePointsFromCents(pointsBalance.dualWallet.group.cashWalletCents)} 蓝分 · 可用绿色积分 ${formatPoints(pointsBalance.dualWallet.group.rebatePoints)} 绿分`}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-baseline gap-2 mb-1">
                <span className="text-4xl font-medium tabular-nums">{formatPoints(currentPoints)}</span>
                <span className="text-sm opacity-80">积分</span>
              </div>
              {pointsBalance?.group && (
                <p className="text-xs opacity-90 mt-2">
                  {pointsBalance.group.status === 'pending'
                    ? `课题组「${pointsBalance.group.name}」待审核`
                    : `课题组「${pointsBalance.group.name}」共享 ${formatPoints(pointsBalance.group.points)} 分`}
                </p>
              )}
            </>
          )}
        </div>

        <div className={`flex items-center gap-2 mb-6 ${uiSurfaces.panel} rounded-xl p-1.5 w-fit flex-wrap`}>
          {[
            { key: 'shop' as const, label: '积分商城', icon: Package },
            { key: 'topup' as const, label: '充值与课题组', icon: Wallet },
            { key: 'history' as const, label: '积分历史', icon: FileText },
            { key: 'redemptions' as const, label: '兑换记录', icon: Coins },
          ].map(t => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                onClick={() => switchTab(t.key)}
                className={`min-h-11 px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors motion-reduce:transition-none ${
                  tab === t.key ? uiSurfaces.buttonPrimary : uiSurfaces.button
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'topup' && (
          <PointsTopupSection balance={pointsBalance} onBalanceChange={fetchBalance} />
        )}

        {tab === 'shop' && (
          <div>
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              <Filter className={`w-4 h-4 ${uiSurfaces.textSecondary}`} />
              <span className={`text-sm ${uiSurfaces.textSecondary}`}>分类：</span>
              {[
                { value: 'all', label: '全部' },
                { value: 'tool', label: '实用工具' },
                { value: 'digital', label: '数字商品' },
                { value: 'physical', label: '实物商品' },
              ].map(f => (
                <button
                  key={f.value}
                  onClick={() => setCategoryFilter(f.value)}
                  className={`min-h-11 px-3 py-1 rounded-full text-xs font-medium transition-colors motion-reduce:transition-none ${
                    categoryFilter === f.value ? uiSurfaces.buttonPrimary : uiSurfaces.button
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {loadingProducts ? (
              <div className={`text-center py-12 ${uiSurfaces.textSecondary}`}>加载中...</div>
            ) : products.length === 0 ? (
              <div className={`${uiSurfaces.panel} rounded-2xl p-12 text-center`}>
                <Package className={`w-12 h-12 ${uiSurfaces.textSecondary} mx-auto mb-4`} />
                <p className={`${uiSurfaces.textSecondary}`}>暂无商品，敬请期待</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {products
                  .filter(p => categoryFilter === 'all' || p.category === categoryFilter)
                  .map(p => (
                    <PointsProductCard
                      key={p.id}
                      product={p}
                      userPoints={currentPoints}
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
                  className={`min-h-11 rounded-full border px-4 py-2 text-xs font-medium transition-colors motion-reduce:transition-none ${
                    walletFilter === wt
                      ? uiSurfaces.buttonPrimary
                      : uiSurfaces.button
                  }`}
                >
                  {WALLET_TYPE_LABELS[wt]}
                </button>
              ))}
            </div>
            {loadingLogs ? (
              <div className={`text-center py-12 ${uiSurfaces.textSecondary}`}>加载中...</div>
            ) : (
              <>
                <section className="space-y-3">
                  <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>个人账户流水</h2>
                  <PointsHistoryTable logs={logs} />
                </section>
                {pointsBalance?.group && (
                  <section className="space-y-3">
                    <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>课题组流水 · {pointsBalance.group.name}</h2>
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
              <div className={`text-center py-12 ${uiSurfaces.textSecondary}`}>加载中...</div>
            ) : redemptions.length === 0 ? (
              <div className={`${uiSurfaces.panel} rounded-2xl p-12 text-center`}>
                <Package className={`w-12 h-12 ${uiSurfaces.textSecondary} mx-auto mb-4`} />
                <p className={`${uiSurfaces.textSecondary}`}>暂无兑换记录</p>
                <button
                  onClick={() => switchTab('shop')}
                  className={`mt-3 text-sm min-h-11 ${uiSurfaces.textInteractive}`}
                >
                  去积分商城逛逛 →
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {redemptions.map(r => {
                  const statusInfo = REDEMPTION_STATUS_LABELS[r.status] || REDEMPTION_STATUS_LABELS.pending;
                  const shipping = r.shippingInfo ? JSON.parse(r.shippingInfo) : null;
                  return (
                    <div key={r.id} className={`${uiSurfaces.panel} rounded-2xl p-4`}>
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <h3 className={`font-medium ${uiSurfaces.titleText}`}>
                            {r.productName}
                            {r.variantName && <span className={`ml-1.5 text-xs font-normal ${uiSurfaces.semantic.badge.info} px-1.5 py-0.5 rounded`}>{r.variantName}</span>}
                          </h3>
                          <p className={`text-xs ${uiSurfaces.textSecondary} mt-0.5`}>
                            {new Date(r.createdAt).toLocaleString('zh-CN')}
                          </p>
                        </div>
                        <div className="text-right">
                          <div className={`text-lg font-medium tabular-nums ${uiSurfaces.textInteractive}`}>-{formatPoints(r.pointsCost)}</div>
                          <span className={`text-xs px-2 py-0.5 rounded font-medium ${statusInfo.color}`}>
                            {statusInfo.label}
                          </span>
                        </div>
                      </div>
                      {shipping && (
                        <div className={`mt-2 pt-2 border-t ${uiSurfaces.border} text-xs ${uiSurfaces.textSecondary}`}>
                          <p><span className={`${uiSurfaces.textSecondary}`}>收件人：</span>{shipping.name} · {shipping.phone}</p>
                          <p className={`${uiSurfaces.textSecondary} mt-0.5`}>{shipping.address}</p>
                        </div>
                      )}
                      {r.trackingNumber && (
                        <p className={`text-xs ${uiSurfaces.textSecondary} mt-1`}>
                          <span className={`${uiSurfaces.textSecondary}`}>物流：</span>{r.trackingNumber}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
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
        <div className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 ${uiSurfaces.statusError} text-sm rounded-lg px-4 py-2 flex items-center gap-2`}>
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
