'use client';

import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';

import {
  Package, MapPin, Bell, ChevronRight, User, FileText,
  Check, Truck,
  CheckCheck, Heart, Trash2,
} from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import QuickOrderModal from '@/components/QuickOrderModal';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';

import SpectrumViewer from '@/components/spectra/SpectrumViewer';
import { AccountRecordLoading, AccountRecordState, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { EmptyState, LoadingButton, RelativeTime, StatusDot } from '@/components/ui';
import { useOptionalToast } from '@/context/ToastContext';
import { useWishlist } from '@/context/WishlistContext';
import { ProtocolsPanel, RecipesPanel } from '@/components/community/Panels';
import OrdersPanel from '@/components/account/OrdersPanel';
import InquiriesPanel from '@/components/account/InquiriesPanel';
import AccountSidebar from '@/components/account/AccountSidebar';
import { useCustomerNotifications, useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import { dashboardTabNotificationModule } from '@/lib/customer-notification-modules';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { InquiryIdText } from '@/components/InquiryIdDisplay';

interface Order {
  id: string;
  name: string;
  email: string;
  phone: string;
  institution: string;
  department?: string;
  items: unknown[];
  subtotal: number;
  total: number;
  status: string;
  createdAt: string;
  paymentMethod?: string;
  notes?: string;
  userName?: string;
  userInstitution?: string;
  userDepartment?: string;
  userPhone?: string;
  shipments?: Array<{ id: string; method: string; carrier?: string; trackingNumber?: string }>;
}

interface Notification {
  id: string;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  linkUrl?: string;
  metadata?: string;
  createdAt: string;
}

const TIER_CONFIG: Record<string, { color: string }> = { standard: { color: uiSurfaces.badgeInfo } };

const DASHBOARD_TAB_KEYS = ['overview', 'orders', 'inquiries', 'wishlist', 'protocols', 'recipes', 'notifications', 'addresses', 'spectra'];

export default function AccountPage() {
  const { data: session, status } = useSession();
  const viewerId = status === 'authenticated' ? session?.user?.id ?? null : null;
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const [profile, setProfile] = useState<{ viewerId: string; name: string } | null>(null);
  const [membership, setMembership] = useState<{ viewerId: string; tier: string; points: number } | null>(null);
  const currentMembership = membership?.viewerId === viewerId ? membership : null;

  function getGreeting() {
    const now = new Date();
    const hour = now.getHours();
    const month = now.getMonth() + 1;
    const day = now.getDate();

    if (month === 1 && day === 1) return { icon: '🎆', text: '新年快乐' };
    if (month === 1 && day >= 21 && day <= 27) return { icon: '🧧', text: '春节快乐' };
    if (month === 2 && day === 14) return { icon: '💕', text: '情人节快乐' };
    if (month === 3 && day === 8) return { icon: '🌸', text: '妇女节快乐' };
    if (month === 3 && day === 15) return { icon: '🏮', text: '消费者日快乐' };
    if (month === 4 && day === 1) return { icon: '🤡', text: '愚人节快乐' };
    if (month === 4 && day === 5) return { icon: '🕯️', text: '清明节安康' };
    if (month === 5 && day === 1) return { icon: '🔧', text: '劳动节快乐' };
    if (month === 5 && day === 4) return { icon: '🌱', text: '青年节快乐' };
    if (month === 5 && day === 20) return { icon: '🌹', text: '520快乐' };
    if (month === 6 && day === 1) return { icon: '🎈', text: '儿童节快乐' };
    if (month === 6 && day === 10) return { icon: '🐲', text: '端午节安康' };
    if (month === 6 && day === 18) return { icon: '👨', text: '父亲节快乐' };
    if (month === 7 && day === 1) return { icon: '🏳️', text: '建党节快乐' };
    if (month === 8 && day === 1) return { icon: '🪖', text: '建军节快乐' };
    if (month === 9 && day === 10) return { icon: '📚', text: '教师节快乐' };
    if (month === 9 && day === 28) return { icon: '🌕', text: '中秋节快乐' };
    if (month === 10 && day === 1) return { icon: '🎉', text: '国庆节快乐' };
    if (month === 10 && day === 11) return { icon: '🌻', text: '重阳节安康' };
    if (month === 11 && day === 11) return { icon: '🛒', text: '双十一快乐' };
    if (month === 12 && day === 25) return { icon: '🎄', text: '圣诞节快乐' };
    if (month === 12 && day === 24) return { icon: '🎅', text: '平安夜快乐' };

    if (hour < 6) return { icon: '🌙', text: '夜深了' };
    if (hour < 9) return { icon: '🌅', text: '早上好' };
    if (hour < 12) return { icon: '☀️', text: '上午好' };
    if (hour < 14) return { icon: '🌞', text: '中午好' };
    if (hour < 18) return { icon: '🌤️', text: '下午好' };
    if (hour < 21) return { icon: '🌆', text: '晚上好' };
    return { icon: '🌙', text: '夜深了' };
  }

  useEffect(() => {
    if (!viewerId) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/profile', { signal }).then(r => r.json()).then(data => {
      if (!signal.aborted && data.profile) setProfile({ viewerId, name: data.profile.name || '' });
    }).catch(() => {});
    fetch('/api/profile/points', { signal }).then(r => r.json()).then(data => {
      if (!signal.aborted) setMembership({ viewerId, tier: data.tier || 'standard', points: data.points || 0 });
    }).catch(() => {});
    return () => controller.abort();
  }, [viewerId]);

  const [userSubTab, setUserSubTab] = useState(
    requestedTab && DASHBOARD_TAB_KEYS.includes(requestedTab) ? requestedTab : 'overview',
  );
  useMarkNotificationModuleRead(dashboardTabNotificationModule(userSubTab));

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showQuickOrder={showQuickOrder} onQuickOrderToggle={() => setShowQuickOrder(v => !v)} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 pb-24 sm:px-6 sm:py-8 lg:pb-8">
        <div className="hidden sm:block">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '我的账户' }
          ]} />
        </div>
        <div className={`mb-4 rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panelStrong}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0">
              <h1 className={`flex items-center gap-2 whitespace-nowrap text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
                <User className="text-[var(--brand-color-text-interactive)]" size={22} />
                我的账户
              </h1>
              <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                管理订单、地址和积分
              </p>
            </div>
            <p className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-body)] font-medium sm:justify-end sm:text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>
              <span>{(() => { const g = getGreeting(); return `${g.icon} ${g.text}`; })()}，{(profile?.viewerId === viewerId && profile.name) || '用户'}</span>
              {currentMembership && (
                <span className={`inline-flex rounded-full px-2 py-0.5 text-[length:var(--type-meta)] font-medium tabular-nums ${TIER_CONFIG[currentMembership.tier]?.color || uiSurfaces.textSecondary}`}>
                  {currentMembership.tier} · {currentMembership.points}积分
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:gap-6">
          <AccountSidebar activeKey={userSubTab} onTabChange={setUserSubTab} />

          <div className="min-w-0 flex-1 space-y-6">
            <UserDashboard key={viewerId ?? status} viewerId={viewerId} activeTab={userSubTab} setActiveTab={setUserSubTab} />
          </div>
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
      {showQuickOrder && <QuickOrderModal onClose={() => setShowQuickOrder(false)} />}
    </div>
  );
}

type Address = {
  id: string;
  name: string;
  phone: string;
  address: string;
  institution: string | null;
  label: string | null;
  isDefault: number;
  createdAt: string;
  updatedAt: string;
};

function UserDashboard({ activeTab, setActiveTab, viewerId }: { activeTab: string; setActiveTab: (tab: string) => void; viewerId: string | null }) {
  const [wishlist, setWishlist] = useState<WishlistItem[] | null>(null);
  const [wishlistFailed, setWishlistFailed] = useState(false);
  const [wishlistReadAttempt, setWishlistReadAttempt] = useState(0);
  const updateWishlist = useCallback((update: (items: WishlistItem[]) => WishlistItem[]) => {
    setWishlist(items => items && update(items));
  }, []);
  const shouldReadWishlist = activeTab === 'wishlist' || activeTab === 'overview';
  useEffect(() => {
    if (!viewerId || !shouldReadWishlist) return;
    const controller = new AbortController();
    const { signal } = controller;
    // The storefront provider's wishlist can still include an earlier viewer's response.
    // Keep this account view and all its action snapshots tied to this keyed read.
    fetch('/api/wishlist', { cache: 'no-store', signal }).then(async response => {
      if (!response.ok) throw new Error('读取收藏失败');
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) throw new Error('读取收藏失败');
      if (!signal.aborted) {
        setWishlist(rows as WishlistItem[]);
        setWishlistFailed(false);
      }
    }).catch(() => { if (!signal.aborted) setWishlistFailed(true); });
    return () => controller.abort();
  }, [viewerId, shouldReadWishlist, wishlistReadAttempt]);

  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const [formData, setFormData] = useState({ id: '', name: '', phone: '', address: '', institution: '' });
  const [addressesLoading, setAddressesLoading] = useState(true);
  const [savingAddress, setSavingAddress] = useState(false);
  const [deletingAddress, setDeletingAddress] = useState(false);
  const addressSaving = useRef(false);
  const addressView = useRef<object | null>(null);
  const addressNotice = useAccountNotice();
  const addressVersion = JSON.stringify(addresses.map(({ id, updatedAt, isDefault }) => [id, updatedAt, isDefault]));
  const { requestConfirmation, confirmation } = useAccountConfirmation(
    viewerId && activeTab === 'addresses' && !savingAddress ? JSON.stringify([viewerId, addressVersion]) : null,
  );

  useLayoutEffect(() => {
    addressView.current = {};
    return () => { addressView.current = null; };
  }, [activeTab]);

  async function readAddresses() {
    const response = await fetch('/api/addresses');
    if (!response.ok) throw new Error('读取地址失败');
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) throw new Error('读取地址失败');
    return rows as Address[];
  }

  async function saveQuickAddress(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!viewerId || addressSaving.current || deletingAddress) return;
    addressNotice.clearNotice();
    if (!formData.name || !formData.phone || !formData.address) {
      addressNotice.showNotice('请填写收货人、手机和收货地址');
      return;
    }
    const view = addressView.current;
    addressSaving.current = true;
    setSavingAddress(true);
    try {
      const response = await fetch(editingAddr ? `/api/addresses/${editingAddr}` : '/api/addresses', {
        method: editingAddr ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingAddr ? formData : { ...formData, isDefault: addresses.length === 0 }),
      });
      if (!response.ok) throw new Error('保存地址失败');
      if (addressView.current !== view) return;
      const rows = await readAddresses();
      if (addressView.current === view) {
        setAddresses(rows);
        setShowForm(false);
        setEditingAddr(null);
      }
    } catch {
      if (addressView.current === view) addressNotice.showNotice('保存地址失败，请重试。');
    } finally {
      addressSaving.current = false;
      setSavingAddress(false);
    }
  }

  function deleteQuickAddress(address: Address) {
    requestConfirmation({
      title: '删除收货地址？',
      description: `将移除「${address.name}」的这条收货地址。`,
      confirmLabel: '删除地址',
      variant: 'destructive',
      failureMessage: '删除地址失败，请重试。',
      perform: async (isCurrent) => {
        if (!isCurrent() || addressSaving.current) return;
        addressNotice.clearNotice();
        setDeletingAddress(true);
        try {
          const response = await fetch(`/api/addresses/${address.id}`, { method: 'DELETE' });
          if (!response.ok) throw new Error('删除地址失败');
          if (!isCurrent()) return;
          setAddresses(current => current.filter(row => row.id !== address.id));
          if (editingAddr === address.id) {
            setShowForm(false);
            setEditingAddr(null);
          }
          addressNotice.showNotice('已删除收货地址。', 'success');
        } finally {
          setDeletingAddress(false);
        }
      },
    });
  }


  useEffect(() => {
    if (!viewerId) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/addresses', { signal }).then(r => r.json()).then(data => {
      if (!signal.aborted && Array.isArray(data)) setAddresses(data);
    }).catch(() => {}).finally(() => {
      if (!signal.aborted) setAddressesLoading(false);
    });
    fetch('/api/my-orders', { signal }).then(r => r.json()).then(data => {
      if (!signal.aborted) setMyOrders(data.orders || []);
    }).catch(() => {});
    return () => controller.abort();
  }, [viewerId]);

  if (activeTab === 'overview') {
    return (
      <>
        <div className="grid grid-cols-3 gap-4 mb-4">
          <div className={`rounded-brand-lg p-5 text-center ${uiSurfaces.panel}`}>
            <div className="text-[length:var(--type-display)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">{myOrders.length}</div>
            <div className="text-[length:var(--type-meta)] mt-1 text-[var(--brand-color-text-secondary)]">总订单数</div>
          </div>
          <button onClick={() => setActiveTab('wishlist')} className={`cursor-pointer rounded-brand-lg p-5 text-center transition-colors hover:bg-white/86 ${uiSurfaces.panel} min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>
            <div className="text-[length:var(--type-display)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">{wishlist?.length ?? '—'}</div>
            <div className="text-[length:var(--type-meta)] mt-1 text-[var(--brand-color-text-secondary)]">收藏产品</div>
          </button>
          <div className={`rounded-brand-lg p-5 text-center ${uiSurfaces.panel}`}>
            <div className="text-[length:var(--type-display)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">{addresses.length}</div>
            <div className="text-[length:var(--type-meta)] mt-1 text-[var(--brand-color-text-secondary)]">收货地址</div>
          </div>
        </div>
        <div className={`rounded-brand-lg p-6 ${uiSurfaces.panelStrong}`}>
          <div className="flex items-center justify-between mb-4">
            <h3 className={`font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>最近订单</h3>
            <button onClick={() => setActiveTab('orders')} className="text-[length:var(--type-body)] text-[var(--brand-color-text-interactive)] hover:text-[var(--brand-color-text-interactive-hover)] flex items-center gap-1 dark:hover:text-brand-300 min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">
              查看全部 <ChevronRight size={14} />
            </button>
          </div>
          <div className="space-y-3">
            {myOrders.slice(0, 2).map(order => {
              const itemCount = order.items.length;
              return (
              <div key={order.id} className="flex items-center justify-between border-b border-gray-50 py-3 last:border-0 dark:border-slate-300">
                <div>
                  <p className="max-w-[180px] truncate text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{order.id}</p>
                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text)]"><RelativeTime value={order.createdAt} /> · {itemCount}件产品</p>
                </div>
                <div className="text-right">
                  <p className="text-[length:var(--type-body)] font-medium tabular-nums text-[var(--brand-color-text)]">¥{order.subtotal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</p>
                  <StatusDot label={order.status} tone={order.status === '已完成' ? 'success' : 'neutral'} />
                </div>
              </div>
              );
            })}
            {myOrders.length === 0 && <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] text-center py-4 text-[var(--brand-color-text-secondary)]">暂无订单</p>}
          </div>
        </div>
      </>
    );
  }

  if (activeTab === 'orders') {
    return <OrdersPanel />;
  }

  if (activeTab === 'inquiries') {
    return <InquiriesPanel />;
  }

  if (activeTab === 'wishlist') {
    if (wishlistFailed) return <AccountRecordState message="读取收藏失败" onRetry={() => {
      setWishlist(null);
      setWishlistFailed(false);
      setWishlistReadAttempt(attempt => attempt + 1);
    }} />;
    if (!wishlist) return <AccountRecordLoading inline message="正在读取收藏…" />;
    return <WishlistPanel viewerId={viewerId} wishlist={wishlist} updateWishlist={updateWishlist} />;
  }

  if (activeTab === 'protocols') {
    return <ProtocolsPanel />;
  }

  if (activeTab === 'recipes') {
    return <RecipesPanel />;
  }

  if (activeTab === 'notifications') {
    return <NotificationsPanel />;
  }

  if (activeTab === 'addresses') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className={`font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>收货地址</h3>
          <button type="button" disabled={!viewerId || addressesLoading || savingAddress || deletingAddress} onClick={() => { addressNotice.clearNotice(); setEditingAddr(null); setShowForm(true); setFormData({ id: '', name: '', phone: '', address: '', institution: '' }); }} className={`min-h-[44px] ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing} hover:bg-[var(--brand-color-primary-active)]! min-w-[44px]`}>
            + 添加新地址
          </button>
        </div>
        {addressNotice.notice}
        {confirmation}
        {showForm && (
          <form onSubmit={saveQuickAddress} className={`rounded-brand-lg p-4 sm:p-6 ${uiSurfaces.panelStrong}`}>
            <h4 className={`mb-4 font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>{editingAddr ? '编辑地址' : '新增地址'}</h4>
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <label className={`grid gap-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>收货人
                <input name="name" value={formData.name} onChange={e => setFormData(f => ({ ...f, name: e.target.value }))} placeholder="姓名" className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`} />
              </label>
              <label className={`grid gap-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>手机
                <input name="phone" type="tel" value={formData.phone} onChange={e => setFormData(f => ({ ...f, phone: e.target.value }))} placeholder="手机号码" className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`} />
              </label>
              <label className={`grid gap-1 text-[length:var(--type-meta)] sm:col-span-2 ${uiSurfaces.textSecondary}`}>收货地址
                <input name="address" value={formData.address} onChange={e => setFormData(f => ({ ...f, address: e.target.value }))} placeholder="详细收货地址" className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`} />
              </label>
              <label className={`grid gap-1 text-[length:var(--type-meta)] sm:col-span-2 ${uiSurfaces.textSecondary}`}>单位/实验室
                <input name="institution" value={formData.institution} onChange={e => setFormData(f => ({ ...f, institution: e.target.value }))} placeholder="单位名称或实验室名称" className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`} />
              </label>
            </div>
            <div className="flex flex-wrap gap-3">
              <LoadingButton type="submit" loading={savingAddress} disabled={deletingAddress} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>保存地址</LoadingButton>
              <button type="button" disabled={savingAddress || deletingAddress} onClick={() => { setShowForm(false); addressNotice.clearNotice(); }} className={`min-h-[44px] ${uiSurfaces.button} ${uiSurfaces.focusRing} min-w-[44px]`}>取消</button>
            </div>
          </form>
        )}
        {addressesLoading && viewerId && <AccountRecordLoading inline message="正在读取收货地址…" />}
        {!addressesLoading && addresses.length === 0 && !showForm && <EmptyState icon={<MapPin />} title="暂无收货地址" />}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {addresses.map(addr => (
            <div key={addr.id} className={`relative rounded-brand-lg p-5 ${uiSurfaces.panel} ${addr.isDefault ? 'border-brand-300' : ''}`}>
              {addr.isDefault === 1 && <span className="absolute top-3 right-3 text-[length:var(--type-meta)] px-2 py-0.5 bg-brand-50 text-[var(--brand-color-text-interactive)] rounded dark:bg-brand-100">默认</span>}
              <div className="flex items-start gap-3">
                <MapPin size={18} className={`mt-0.5 flex-shrink-0 ${addr.isDefault === 1 ? 'text-[var(--brand-color-text-interactive)]' : 'text-[var(--brand-color-text-secondary)]'}`} />
                <div>
                  <div className="flex items-center gap-2 mb-1"><span className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{addr.name}</span><span className="text-[length:var(--type-body)] text-[var(--brand-color-text)]">{addr.phone}</span></div>
                  <p className="text-[length:var(--type-body)] text-[var(--brand-color-text)]">{addr.institution && <span>{addr.institution} · </span>}{addr.address}</p>
                </div>
              </div>
              <div className="mt-3 flex gap-3">
                <button type="button" disabled={savingAddress || deletingAddress} onClick={() => { addressNotice.clearNotice(); setEditingAddr(addr.id); setFormData({ id: addr.id, name: addr.name, phone: addr.phone, address: addr.address, institution: addr.institution || '' }); setShowForm(true); }} className={`min-h-[44px] ${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing} min-w-[44px]`}>编辑</button>
                <button type="button" disabled={savingAddress || deletingAddress} onClick={() => deleteQuickAddress(addr)} className={`min-h-[44px] ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! ${uiSurfaces.focusRing} min-w-[44px]`}>删除</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeTab === 'spectra') {
    return <SpectrumViewer />;
  }

  return null;
}

function NotificationsPanel() {
  const { markIdsRead, markAllRead, unreadByModule } = useCustomerNotifications();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const previousNotificationUnread = useRef(unreadByModule.notifications);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetch('/api/notifications').then(r => r.json()).then(data => {
        if (cancelled) return;
        setNotifications(data.notifications || []);
        setLoading(false);
      }).catch(() => {
        if (!cancelled) setLoading(false);
      });
    };
    load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const previousCount = previousNotificationUnread.current;
    previousNotificationUnread.current = unreadByModule.notifications;
    if (previousCount <= 0 || unreadByModule.notifications !== 0) return;
    fetch('/api/notifications').then(r => r.json()).then(data => {
      setNotifications(data.notifications || []);
    }).catch(() => undefined);
  }, [unreadByModule.notifications]);

  async function markAsRead(id: string) {
    await markIdsRead([id]);
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
  }

  async function markAllAsRead() {
    await markAllRead();
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
  }

  const filtered = filter === 'unread' ? notifications.filter(n => !n.isRead) : notifications;
  const unreadCount = notifications.filter(n => !n.isRead).length;

  if (loading) {
    return <AccountRecordLoading inline message="正在读取消息…" />;
  }

  return (
    <div className="space-y-4">
      <div className={`rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Bell className="text-[var(--brand-color-text-interactive)]" size={22} />
            <div>
              <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>消息中心</h2>
              <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>查看您的所有消息</p>
            </div>
          </div>
          {unreadCount > 0 && <button onClick={markAllAsRead} className="flex items-center gap-1 text-[length:var(--type-body)] text-[var(--brand-color-text-interactive)] hover:text-[var(--brand-color-text-interactive-hover)] dark:hover:text-brand-400 min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]"><CheckCheck className="w-4 h-4" />全部已读</button>}
        </div>
      </div>

      <div className="flex gap-2">
        {[{ key: 'all', label: '全部', count: notifications.length }, { key: 'unread', label: '未读', count: unreadCount }].map(f => (
          <button key={f.key} onClick={() => setFilter(f.key as 'all' | 'unread')} aria-pressed={filter === f.key} className={`rounded-full px-4 py-2 text-[length:var(--type-body)] font-medium transition-colors ${filter === f.key ? `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!` : uiSurfaces.button} min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>{f.label}</button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className={`rounded-brand-lg p-12 text-center ${uiSurfaces.panel}`}>
          <EmptyState title={filter === 'unread' ? '暂无未读消息' : '暂无消息'} icon={<Bell />} />
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(notif => {
            const cfg = { quote_received: { icon: FileText, color: 'bg-brand-50 text-[var(--brand-color-text-interactive)] dark:bg-brand-500/20', label: '报价通知' }, order_created: { icon: Package, color: 'bg-blue-50 text-blue-600 dark:bg-blue-500/20 dark:text-blue-500', label: '订单生成' }, order_status_changed: { icon: Truck, color: 'bg-purple-50 text-purple-600 dark:bg-purple-500/20 dark:text-purple-500', label: '状态更新' }, default: { icon: Bell, color: 'bg-gray-50 text-[var(--brand-color-text-secondary)] dark:bg-gray-500/20 text-[var(--brand-color-text-secondary)]', label: '通知' } }[notif.type] || { icon: Bell, color: 'bg-gray-50 text-[var(--brand-color-text-secondary)] dark:bg-gray-500/20 text-[var(--brand-color-text-secondary)]', label: '通知' };
            const Icon = cfg.icon;
            return (
              <div key={notif.id} className={`rounded-brand-lg transition-all ${uiSurfaces.panel} ${notif.isRead ? 'border-gray-100' : 'border-brand-200 dark:border-brand-200'}`}>
                <div className="p-4 flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-brand flex items-center justify-center flex-shrink-0 ${cfg.color}`}><Icon className="w-5 h-5" /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className={`text-[length:var(--type-body)] font-medium ${notif.isRead ? 'text-[var(--brand-color-text)]' : 'text-[var(--brand-color-text)]'}`}>{notif.title}</p>
                        <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">{cfg.label} · <RelativeTime value={notif.createdAt} /></p>
                      </div>
                      {!notif.isRead && <div className="w-2 h-2 rounded-full bg-brand-500 flex-shrink-0 mt-1.5" />}
                    </div>
                    <InquiryIdText
                      as="p"
                      text={notif.content}
                      className={`mt-1 text-[length:var(--type-body)] leading-relaxed ${notif.isRead ? 'text-[var(--brand-color-text)]' : 'text-[var(--brand-color-text)]'}`}
                    />
                  </div>
                  {!notif.isRead && <button onClick={() => markAsRead(notif.id)} className="p-1.5 text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] rounded-lg transition-colors flex-shrink-0 min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]" title="标记为已读"><Check className="w-4 h-4" /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type WishlistItem = ReturnType<typeof useWishlist>['wishlist'][number];
type WishlistRemoval = {
  item: WishlistItem;
  absentFromProvider: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

const wishlistUndoDuration = 5000;

function WishlistPanel({ viewerId, wishlist, updateWishlist }: {
  viewerId: string | null;
  wishlist: WishlistItem[];
  updateWishlist: (update: (items: WishlistItem[]) => WishlistItem[]) => void;
}) {
  const { wishlist: providerRows, isSyncing, removeFromWishlist, addToWishlist } = useWishlist();
  const toast = useOptionalToast();
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const [clearing, setClearing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoringNow = useRef(false);
  const mounted = useRef(false);
  const entries = useRef(new Map<string, WishlistRemoval>());
  const clearingNow = useRef(false);
  const currentWishlist = useRef(wishlist);
  const currentAdd = useRef(addToWishlist);
  const version = JSON.stringify(wishlist.map(({ id, wishlistId, addedAt }) => [id, wishlistId, addedAt]));
  const { confirmation, requestConfirmation } = useAccountConfirmation(
    viewerId && !clearing && !restoring ? JSON.stringify([viewerId, version]) : null,
  );

  function forgetRemoval(entry: WishlistRemoval) {
    if (entries.current.get(entry.item.id) !== entry) return;
    clearTimeout(entry.timer);
    entries.current.delete(entry.item.id);
  }

  useLayoutEffect(() => {
    const pending = entries.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const entry of pending.values()) clearTimeout(entry.timer);
      pending.clear();
    };
  }, [viewerId]);

  useLayoutEffect(() => {
    currentWishlist.current = wishlist;
    currentAdd.current = addToWishlist;
    for (const entry of entries.current.values()) {
      // The provider may invalidate an undo, but it never supplies its target data.
      if (!providerRows.some(item => item.id === entry.item.id)) {
        entry.absentFromProvider = true;
      } else if (entry.absentFromProvider) {
        forgetRemoval(entry);
      }
    }
  }, [wishlist, providerRows, addToWishlist]);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  async function handleRemove(item: WishlistItem) {
    if (!viewerId || clearingNow.current || restoringNow.current || entries.current.has(item.id)) return;
    if (!currentWishlist.current.includes(item)) return;
    clearNotice();
    const entry: WishlistRemoval = { item, absentFromProvider: false };
    entries.current.set(item.id, entry);
    updateWishlist(items => items.filter(current => current.id !== item.id));
    try {
      await removeFromWishlist(item.id);
      if (entries.current.get(item.id) !== entry) return;
      if (!toast) {
        forgetRemoval(entry);
        return;
      }
      entry.timer = setTimeout(() => forgetRemoval(entry), wishlistUndoDuration);
      toast.showUndo({
        message: '已移除收藏',
        durationMs: wishlistUndoDuration,
        onUndo: () => {
          if (entries.current.get(item.id) !== entry || clearingNow.current || restoringNow.current) return;
          if (currentWishlist.current.some(current => current.id === item.id)) return;
          forgetRemoval(entry);
          restoringNow.current = true;
          setRestoring(true);
          void currentAdd.current(item).then(() => {
            if (mounted.current) updateWishlist(items => items.some(current => current.id === item.id) ? items : [...items, item]);
          }).catch(() => {
            if (mounted.current) showNotice('恢复收藏失败，请重试。');
          }).finally(() => {
            restoringNow.current = false;
            if (mounted.current) setRestoring(false);
          });
        },
      });
    } catch {
      if (entries.current.get(item.id) !== entry) return;
      forgetRemoval(entry);
      updateWishlist(items => items.some(current => current.id === item.id) ? items : [...items, item]);
      showNotice('移除收藏失败，请重试。');
    }
  }

  function handleClear() {
    requestConfirmation({
      title: '清空收藏？',
      description: '将移除所有收藏的商品。',
      confirmLabel: '清空收藏',
      variant: 'destructive',
      failureMessage: '清空收藏失败，请重试。',
      perform: async (isCurrent) => {
        if (!isCurrent() || clearingNow.current || restoringNow.current) return;
        for (const entry of entries.current.values()) forgetRemoval(entry);
        clearNotice();
        clearingNow.current = true;
        setClearing(true);
        updateWishlist(() => []);
        try {
          // Apply the existing removal operation to the verified snapshot only.
          const results = await Promise.allSettled(wishlist.map(item => removeFromWishlist(item.id)));
          const failed = wishlist.filter((_, index) => results[index].status === 'rejected');
          if (failed.length && mounted.current) {
            updateWishlist(() => failed);
            showNotice('部分收藏未能移除，请重试。');
          }
        } finally {
          clearingNow.current = false;
          setClearing(false);
        }
      },
    });
  }

  return (
    <div className="space-y-4">
      <div className={`rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Heart className="text-[var(--brand-color-text-interactive)]" size={22} />
            <div>
              <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>我的收藏</h2>
              {isSyncing && <p role="status" className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>同步中…</p>}
            </div>
          </div>
          {wishlist.length > 0 && (
            <button
              onClick={handleClear}
              disabled={clearing || restoring || !viewerId}
              className={`min-h-[44px] ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! ${uiSurfaces.focusRing} disabled:opacity-50 min-w-[44px]`}
            >
              <Trash2 size={14} className="inline mr-1" />清空收藏
            </button>
          )}
        </div>
      </div>

      {notice}
      {confirmation}
      {wishlist.length === 0 ? (
        <EmptyState
          title="暂无收藏产品"
          icon={<Heart />}
          secondaryAction={{ href: '/products', label: '浏览商品' }}
          className={`rounded-brand-lg ${uiSurfaces.panel}`}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {wishlist.map(item => (
            <div key={item.id} className={`overflow-hidden rounded-brand-lg transition-shadow hover:shadow-md ${uiSurfaces.panel}`}>
              <Link href={`/products/${item.id}`} className="block min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">
                <div className="flex h-32 items-center justify-center bg-gradient-to-br from-gray-200 to-gray-300 dark:from-slate-200 dark:to-slate-300">
                  <Package size={36} className="text-[var(--brand-color-text)]" />
                </div>
              </Link>
              <div className="p-4">
                <Link href={`/products/${item.id}`} className="block min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">
                  <p className="mb-1 line-clamp-2 text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] hover:text-[var(--brand-color-text-interactive-hover)] text-[var(--brand-color-text)]">{item.name}</p>
                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-2">{item.brand} · {item.catalogNumber}</p>
                </Link>
                <div className="flex items-center justify-between">
                  <span className="text-[length:var(--type-card-title)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                    {item.displayPrice ? formatPrice(item.displayPrice.salePrice) : (item.promotionalPrice ? formatPrice(item.promotionalPrice) : item.price != null ? formatPrice(item.price) : '待报价')}
                  </span>
                  <button
                    onClick={() => void handleRemove(item)}
                    disabled={clearing || restoring || !viewerId}
                    className={`flex min-h-[44px] items-center gap-1 ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! ${uiSurfaces.focusRing} min-w-[44px]`}
                    aria-label={`移除收藏 ${item.name}`}
                  >
                    <Trash2 size={12} /> 移除
                  </button>
                </div>
                {item.inStock === false && (
                  <p className="text-[length:var(--type-meta)] text-orange-600 dark:text-orange-500 mt-2">⚠️ 缺货</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
