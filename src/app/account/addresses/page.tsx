'use client';

import { useCallback, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { AccountRecordLoading, AccountRecordState, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { EmptyState, LoadingButton, StatusDot } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { MapPin, Plus, Trash2, Star, Edit2 } from 'lucide-react';
import Breadcrumb from '@/components/Breadcrumb';

interface Address {
  id: string;
  name: string;
  phone: string;
  address: string;
  institution: string | null;
  label: string | null;
  isDefault: number;
  updatedAt?: string;
}

// 抽取成 uncontrolled form component —— 完全绕开 React state 绑定 input
// 用 FormData 在 submit 时读 input 值，避免 React 任何 value/onChange 同步问题
function AddressForm({
  defaultValues,
  saving,
  onSave,
  onCancel,
}: {
  defaultValues: { name: string; phone: string; address: string; institution: string };
  saving: boolean;
  onSave: (data: { name: string; phone: string; address: string; institution: string }) => void;
  onCancel: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { showNotice, clearNotice, notice } = useAccountNotice();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData(formRef.current!);
    const name = String(fd.get('name') || '').trim();
    const phone = String(fd.get('phone') || '').trim();
    const address = String(fd.get('address') || '').trim();
    const institution = String(fd.get('institution') || '').trim();
    clearNotice();
    if (!name || !phone || !address) {
      showNotice('请填写收货人、手机和收货地址');
      return;
    }
    onSave({ name, phone, address, institution });
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} className={`rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
      {notice}
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="address-name" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">收货人 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
            <input
              id="address-name"
              name="name"
              type="text"
              defaultValue={defaultValues.name}
              placeholder="姓名"
              autoComplete="off"
              className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
          </div>
          <div>
            <label htmlFor="address-phone" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">手机 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
            <input
              id="address-phone"
              name="phone"
              type="tel"
              defaultValue={defaultValues.phone}
              placeholder="手机号码"
              autoComplete="off"
              className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
          </div>
        </div>
        <div>
          <label htmlFor="address-address" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">收货地址 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
          <input
            id="address-address"
            name="address"
            type="text"
            defaultValue={defaultValues.address}
            placeholder="详细收货地址"
            autoComplete="off"
            className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
          />
        </div>
        <div>
          <label htmlFor="address-institution" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">单位/实验室 <span className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-meta)]">(选填)</span></label>
          <input
            id="address-institution"
            name="institution"
            type="text"
            defaultValue={defaultValues.institution}
            placeholder="单位名称或实验室名称"
            autoComplete="off"
            className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
          />
        </div>
      </div>
      <div className="flex gap-3 mt-5">
        <LoadingButton type="submit" loading={saving} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>
          保存地址
        </LoadingButton>
        <button
          type="button"
          onClick={onCancel}
          className="px-5 py-2.5 bg-gray-100 dark:bg-gray-700/50 text-[var(--brand-color-text)] rounded-lg text-[length:var(--type-body)] font-medium hover:bg-gray-200 dark:hover:bg-gray-600/50 transition-colors min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]"
        >
          取消
        </button>
      </div>
    </form>
  );
}

export default function AccountAddressesPage() {
  const { data: session, status } = useSession();
  const viewerId = status === 'authenticated' ? session?.user?.id ?? null : null;
  if (status === 'loading') return <AccountRecordLoading message="正在读取收货地址…" />;
  return <AddressList key={viewerId ?? status} viewerId={viewerId} />;
}

function AddressList({ viewerId }: { viewerId: string | null }) {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(Boolean(viewerId));
  const [loadError, setLoadError] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDefaults, setEditDefaults] = useState({ name: '', phone: '', address: '', institution: '' });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const live = useRef(false);
  const readVersion = useRef(0);
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const addressVersion = JSON.stringify(addresses.map(({ id, updatedAt, isDefault }) => [id, updatedAt, isDefault]));
  const { requestConfirmation, confirmation } = useAccountConfirmation(
    viewerId && !loading && !saving ? JSON.stringify([viewerId, addressVersion]) : null,
  );

  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; readVersion.current += 1; };
  }, []);

  const fetchAddresses = useCallback(async () => {
    const version = ++readVersion.current;
    try {
      const response = await fetch('/api/addresses');
      if (!response.ok) throw new Error('读取地址失败');
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error('读取地址失败');
      if (live.current && version === readVersion.current) {
        setLoadError(false);
        setAddresses(data as Address[]);
      }
    } catch (error) {
      if (live.current && version === readVersion.current) setLoadError(true);
      throw error;
    } finally {
      if (live.current && version === readVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (viewerId) void fetchAddresses().catch(() => {});
  }, [fetchAddresses, viewerId]);

  const handleSave = async (data: { name: string; phone: string; address: string; institution: string }) => {
    if (!viewerId || saving || deleting) return;
    clearNotice();
    setSaving(true);
    try {
      if (editingId) {
        const res = await fetch(`/api/addresses/${editingId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        if (!res.ok) throw new Error('更新失败');
      } else {
        const res = await fetch('/api/addresses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...data, isDefault: addresses.length === 0 }),
        });
        if (!res.ok) throw new Error('创建失败');
      }
      if (!live.current) return;
      setShowForm(false);
      setEditingId(null);
      setEditDefaults({ name: '', phone: '', address: '', institution: '' });
      await fetchAddresses();
    } catch {
      if (live.current) showNotice('保存地址失败，请重试。');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (addr: Address) => {
    setEditDefaults({ name: addr.name, phone: addr.phone, address: addr.address, institution: addr.institution || '' });
    setEditingId(addr.id);
    setShowForm(true);
  };

  const handleAdd = () => {
    setEditDefaults({ name: '', phone: '', address: '', institution: '' });
    setEditingId(null);
    setShowForm(true);
  };

  const handleSetDefault = async (id: string) => {
    if (!viewerId || saving || deleting) return;
    clearNotice();
    setSaving(true);
    try {
      const response = await fetch(`/api/addresses/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDefault: true }),
      });
      if (!response.ok) throw new Error('设置默认地址失败');
      if (live.current) await fetchAddresses();
    } catch {
      if (live.current) showNotice('设置默认地址失败，请重试。');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (address: Address) => {
    requestConfirmation({
      title: '删除收货地址？',
      description: `将移除「${address.name}」的这条收货地址。`,
      variant: 'destructive',
      confirmLabel: '删除地址',
      failureMessage: '删除地址失败，请重试。',
      perform: async (isCurrent) => {
        if (!isCurrent() || saving) return;
        clearNotice();
        setDeleting(address.id);
        try {
          const response = await fetch(`/api/addresses/${address.id}`, { method: 'DELETE' });
          if (!response.ok) throw new Error('删除地址失败');
          if (!isCurrent()) return;
          setAddresses(current => current.filter(row => row.id !== address.id));
          if (editingId === address.id) {
            setShowForm(false);
            setEditingId(null);
          }
          showNotice('已删除收货地址。', 'success');
        } finally {
          setDeleting(null);
        }
      },
    });
  };

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 pb-8">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '收货地址' }
        ]} />

        <div className={`mb-4 rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
          <div className="flex items-center gap-2">
            <MapPin className="text-[var(--brand-color-text-interactive)]" size={22} />
            <div>
              <h1 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">收货地址</h1>
              <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">管理您的收货地址</p>
            </div>
          </div>
        </div>

        {notice}
        {confirmation}
        {loading ? (
          <AccountRecordLoading inline message="正在读取收货地址…" />
        ) : loadError ? (
          <AccountRecordState message="读取收货地址失败" onRetry={() => {
            setLoading(true);
            void fetchAddresses().catch(() => {});
          }} />
        ) : (
          <>
            <div className="space-y-3 mb-6">
              {addresses.map(addr => (
                <div key={addr.id} className={`min-w-0 rounded-brand-lg p-4 ${uiSurfaces.panel}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-3">
                      <MapPin className={`w-5 h-5 mt-0.5 flex-shrink-0 ${addr.isDefault ? 'text-[var(--brand-color-text-interactive)]' : 'text-[var(--brand-color-text)]'}`} />
                      <div>
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[var(--brand-color-text)]">{addr.name}</span>
                          <span className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)]">{addr.phone}</span>
                          {addr.isDefault === 1 && (
                            <StatusDot label="默认" tone="success" />
                          )}
                        </div>
                        <p className="text-[length:var(--type-body)] text-[var(--brand-color-text)]">
                          {addr.institution && <span className="text-[var(--brand-color-text)]">{addr.institution} · </span>}
                          {addr.address}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {addr.isDefault !== 1 && (
                        <button
                          onClick={() => handleSetDefault(addr.id)}
                          aria-label="设为默认"
                          disabled={saving || Boolean(deleting)}
                          className={`grid size-[44px] place-items-center ${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing}`}
                        >
                          <Star className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleEdit(addr)}
                        aria-label="编辑地址"
                        disabled={saving || Boolean(deleting)}
                        className={`grid size-[44px] place-items-center ${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(addr)}
                        disabled={saving || Boolean(deleting)} aria-label={`删除 ${addr.name} 的地址`}
                        className={`grid size-[44px] place-items-center ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! ${uiSurfaces.focusRing} disabled:opacity-50`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {addresses.length === 0 && !showForm && (
                <EmptyState title="暂无收货地址" icon={<MapPin />} />
              )}
            </div>

            {/* Add/Edit form — uncontrolled with FormData */}
            {showForm ? (
              <AddressForm
                key={editingId ?? "new-address"}
                defaultValues={editDefaults}
                saving={saving}
                onSave={handleSave}
                onCancel={() => { setShowForm(false); setEditingId(null); }}
              />
            ) : (
              <button
                type="button" onClick={handleAdd} disabled={!viewerId || saving || Boolean(deleting)}
                className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-gray-200 dark:border-slate-400 rounded-brand text-[var(--brand-color-text-secondary)] hover:border-brand-300 hover:text-[var(--brand-color-text-interactive-hover)] dark:hover:border-brand-500 dark:hover:text-brand-400 transition-colors min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]"
              >
                <Plus className="w-5 h-5" /> 新增收货地址
              </button>
            )}
          </>
        )}
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
