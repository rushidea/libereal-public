'use client';

import { useCallback, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { AccountRecordLoading, AccountRecordState, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { EmptyState, LoadingButton, StatusDot } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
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
  isEditing,
  saving,
  onSave,
  onCancel,
}: {
  defaultValues: { name: string; phone: string; address: string; institution: string };
  isEditing: boolean;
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
    <form ref={formRef} onSubmit={handleSubmit} className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}>
      <div className="border-b border-[var(--brand-color-border)] px-5 py-3.5">
        <h2 className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)]">
          {isEditing ? '编辑收货地址' : '新增收货地址'}
        </h2>
      </div>
      <div className="space-y-4 p-5">
        {notice}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="address-name" className="mb-1 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">收货人 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
            <input
              id="address-name"
              name="name"
              type="text"
              defaultValue={defaultValues.name}
              placeholder="姓名"
              autoComplete="off"
              className={`min-h-[44px] w-full rounded-brand ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
          </div>
          <div>
            <label htmlFor="address-phone" className="mb-1 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">手机 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
            <input
              id="address-phone"
              name="phone"
              type="tel"
              defaultValue={defaultValues.phone}
              placeholder="手机号码"
              autoComplete="off"
              className={`min-h-[44px] w-full rounded-brand tabular-nums ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
          </div>
        </div>
        <div>
          <label htmlFor="address-address" className="mb-1 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">收货地址 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
          <input
            id="address-address"
            name="address"
            type="text"
            defaultValue={defaultValues.address}
            placeholder="详细收货地址"
            autoComplete="off"
            className={`min-h-[44px] w-full rounded-brand ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
          />
        </div>
        <div>
          <label htmlFor="address-institution" className="mb-1 block text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">单位/实验室 <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">(选填)</span></label>
          <input
            id="address-institution"
            name="institution"
            type="text"
            defaultValue={defaultValues.institution}
            placeholder="单位名称或实验室名称"
            autoComplete="off"
            className={`min-h-[44px] w-full rounded-brand ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--brand-color-border)] bg-[var(--surface-muted)] px-5 py-3.5">
        <button
          type="button"
          onClick={onCancel}
          className={`min-h-[44px] min-w-[44px] rounded-brand px-4 py-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
        >
          取消
        </button>
        <LoadingButton type="submit" loading={saving} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>
          保存地址
        </LoadingButton>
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
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '收货地址' }
        ]} />

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="addresses" />
          <div className="min-w-0 flex-1">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[var(--brand-color-border)] pb-4 pt-1">
          <div>
            <h1 className="libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">收货地址</h1>
            <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">管理您的收货地址</p>
          </div>
          {!showForm && !loading && !loadError && (
            <button
              type="button"
              onClick={handleAdd}
              disabled={!viewerId || saving || Boolean(deleting)}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand px-4 py-2 text-[length:var(--type-button)] font-medium disabled:opacity-50 ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
            >
              <Plus className="h-4 w-4" /> 新增地址
            </button>
          )}
        </header>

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
            {addresses.length === 0 && !showForm ? (
              <div className="mb-6">
                <EmptyState title="暂无收货地址" icon={<MapPin />} />
              </div>
            ) : (
              <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                {addresses.map((addr) => (
                  <article key={addr.id} className={`${uiSurfaces.panel} flex min-w-0 flex-col justify-between overflow-hidden rounded-brand-lg`}>
                    <div className="p-5">
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <span className="font-medium text-[var(--brand-color-text)]">{addr.name}</span>
                          <span className="tabular-nums text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">{addr.phone}</span>
                        </div>
                        {addr.isDefault === 1 && (
                          <StatusDot label="默认" tone="success" />
                        )}
                      </div>
                      {addr.institution && (
                        <p className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                          {addr.institution}
                        </p>
                      )}
                      <p className="mt-1 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                        {addr.address}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--brand-color-border)] bg-[var(--surface-muted)] px-4 py-1.5">
                      <div>
                        {addr.isDefault !== 1 ? (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(addr.id)}
                            aria-label="设为默认"
                            disabled={saving || Boolean(deleting)}
                            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-[length:var(--type-card-meta)] font-medium disabled:opacity-50 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                          >
                            <Star className="h-3.5 w-3.5" /> 设为默认
                          </button>
                        ) : (
                          <span className="px-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">默认实验室收货点</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEdit(addr)}
                          aria-label="编辑地址"
                          disabled={saving || Boolean(deleting)}
                          className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-brand px-2 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-50 ${uiSurfaces.focusRing}`}
                        >
                          <Edit2 className="h-3.5 w-3.5" /> 编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(addr)}
                          disabled={saving || Boolean(deleting)}
                          aria-label={`删除 ${addr.name} 的地址`}
                          className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-brand px-2 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-error-text)] hover:bg-[var(--brand-color-error-bg)] disabled:opacity-50 dark:text-red-200 ${uiSurfaces.focusRing}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> 删除
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {showForm ? (
              <AddressForm
                key={editingId ?? 'new-address'}
                defaultValues={editDefaults}
                isEditing={Boolean(editingId)}
                saving={saving}
                onSave={handleSave}
                onCancel={() => { setShowForm(false); setEditingId(null); }}
              />
            ) : (
              <button
                type="button"
                onClick={handleAdd}
                disabled={!viewerId || saving || Boolean(deleting)}
                className={`flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-brand border border-dashed border-[var(--brand-color-border)] py-3 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)] transition-colors hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
              >
                <Plus className="h-4 w-4" /> 新增收货地址
              </button>
            )}
          </>
        )}
          </div>
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
