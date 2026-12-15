'use client';

import { use } from 'react';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, MapPin, Edit2, Star, Trash2 } from 'lucide-react';

import { AccountRecordLoading, AccountRecordState, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { KeyValueList, LoadingButton, StatusDot } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';

import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';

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

export default function AddressDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, status } = useSession();
  const router = useRouter();
  const viewerId = status === 'authenticated' ? session?.user?.id ?? null : null;
  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login?callbackUrl=/account/addresses');
  }, [status, router]);
  if (!viewerId) return <AccountRecordLoading shape="detail" message="正在读取收货地址…" />;
  return <AddressDetail key={JSON.stringify([viewerId, id])} id={id} viewerId={viewerId} />;
}

function AddressDetail({ id, viewerId }: { id: string; viewerId: string }) {
  const router = useRouter();
  const [address, setAddress] = useState<Address | null>(null);
  const [loading, setLoading] = useState(true);
  const [showEdit, setShowEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', address: '', institution: '' });
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const { requestConfirmation, confirmation } = useAccountConfirmation(
    address?.id === id && !loading && !saving ? JSON.stringify([viewerId, id, address.updatedAt, address.isDefault]) : null,
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetch(`/api/addresses/${id}`, { signal })
      .then(response => response.json())
      .then(data => {
        if (signal.aborted) return;
        if (data.error) {
          router.replace('/account/addresses');
          return;
        }
        setAddress(data);
        setForm({
          name: data.name || '',
          phone: data.phone || '',
          address: data.address || '',
          institution: data.institution || '',
        });
      })
      .catch(() => {})
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, router]);

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || deleting) return;
    if (!form.name || !form.phone || !form.address) {
      showNotice('请填写收货人、手机和收货地址');
      return;
    }
    clearNotice();
    setSaving(true);
    try {
      const res = await fetch(`/api/addresses/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        const updated = await res.json();
        setAddress(updated);
        setShowEdit(false);
      } else {
        showNotice('更新失败');
      }
    } catch {
      showNotice('更新失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async () => {
    if (saving || deleting) return;
    clearNotice();
    setSaving(true);
    try {
      const response = await fetch(`/api/addresses/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDefault: 1 }),
      });
      if (!response.ok) throw new Error('设置默认地址失败');
      setAddress(prev => prev ? { ...prev, isDefault: 1 } : null);
    } catch {
      showNotice('设置默认地址失败，请重试。');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!address) return;
    requestConfirmation({
      title: '删除收货地址？',
      description: `将移除「${address.name}」的这条收货地址。`,
      variant: 'destructive',
      confirmLabel: '删除地址',
      failureMessage: '删除地址失败，请重试。',
      perform: async (isCurrent) => {
        if (!isCurrent() || saving) return;
        clearNotice();
        setDeleting(true);
        try {
          const response = await fetch(`/api/addresses/${id}`, { method: 'DELETE' });
          if (!response.ok) throw new Error('删除地址失败');
          if (isCurrent()) router.replace('/account/addresses');
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  if (loading) return <AccountRecordLoading shape="detail" message="正在读取收货地址…" />;

  if (!address) return <AccountRecordState message="地址不存在" back={{ href: '/account/addresses', label: '返回收货地址' }} />;

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <div className="bg-white/65 dark:bg-slate-200/65 backdrop-blur-xl border-b border-gray-100 dark:border-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5">
          <nav className="flex items-center gap-2 text-[length:var(--type-body)] text-[var(--brand-color-text)]">
            <Link href="/" className="hover:text-[var(--brand-color-text-interactive-hover)] dark:hover:text-brand-400 transition-colors min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">首页</Link>
            <span className="text-[var(--brand-color-text)]">/</span>
            <Link href="/account" className="hover:text-[var(--brand-color-text-interactive-hover)] dark:hover:text-brand-400 transition-colors min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">我的账户</Link>
            <span className="text-[var(--brand-color-text)]">/</span>
            <span className="text-[var(--brand-color-text)] font-medium">收货地址</span>
          </nav>
        </div>
      </div>

      <main className="flex-1 max-w-2xl mx-auto w-full px-4 py-8 space-y-5">
        {confirmation}
        {notice}
        <div className="flex items-center gap-3">
          <Link href="/account/addresses" aria-label="返回收货地址" className={`grid size-[44px] place-items-center ${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing}`}>
            <ArrowLeft className="w-5 h-5 text-[var(--brand-color-text)]" />
          </Link>
          <div>
            <h1 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">收货地址</h1>
            <p className="text-[length:var(--type-meta)] font-mono text-[var(--brand-color-text-secondary)]">{address.id}</p>
          </div>
          {address.isDefault === 1 && (
            <StatusDot label="默认地址" tone="success" className="ml-auto" />
          )}
        </div>

        <div className={`rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
          <div className="flex items-start gap-4 mb-6">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 ${address.isDefault ? 'bg-brand-100 dark:bg-brand-500/30 text-[var(--brand-color-text-interactive)]' : 'bg-gray-100 dark:bg-gray-700/50 text-[var(--brand-color-text)]'}`}>
              <MapPin className="w-6 h-6" />
            </div>
            <KeyValueList className={`min-w-0 flex-1 ${uiSurfaces.text}`} items={[
              { label: '收货人', value: address.name },
              { label: '手机', value: address.phone },
              { label: '收货地址', value: address.address },
              ...(address.institution ? [{ label: '单位/实验室', value: address.institution }] : []),
            ]} />
          </div>

          {!showEdit ? (
            <div className="flex flex-wrap gap-3">
              {address.isDefault !== 1 && (
                <button
                  type="button" onClick={handleSetDefault} disabled={saving || deleting}
                  className={`flex min-h-[44px] items-center justify-center gap-2 ${uiSurfaces.button} ${uiSurfaces.focusRing} min-w-[44px]`}
                >
                  <Star className="w-4 h-4" /> 设为默认
                </button>
              )}
              <button
                type="button" onClick={() => setShowEdit(true)} disabled={saving || deleting}
                className={`flex min-h-[44px] items-center justify-center gap-2 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} min-w-[44px]`}
              >
                <Edit2 className="w-4 h-4" /> 编辑
              </button>
              <button
                type="button" onClick={handleDelete} disabled={saving || deleting}
                className={`flex min-h-[44px] items-center justify-center gap-2 ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! ${uiSurfaces.focusRing} min-w-[44px]`}
              >
                <Trash2 className="w-4 h-4" /> 删除
              </button>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="detail-name" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">收货人 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                  <input
                    id="detail-name"
                    type="text"
                    value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                  />
                </div>
                <div>
                  <label htmlFor="detail-phone" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">手机 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                  <input
                    id="detail-phone"
                    type="tel"
                    value={form.phone}
                    onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                    className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="detail-institution" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">单位/实验室</label>
                <input
                  id="detail-institution"
                  type="text"
                  value={form.institution}
                  onChange={e => setForm(f => ({ ...f, institution: e.target.value }))}
                  className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                />
              </div>
              <div>
                <label htmlFor="detail-address" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">收货地址 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                <input
                  id="detail-address"
                  type="text"
                  value={form.address}
                  onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                  className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                />
              </div>
              <div className="flex gap-3">
                <button
                  type="button" onClick={() => { setShowEdit(false); clearNotice(); }}
                  className={`min-h-[44px] ${uiSurfaces.button} ${uiSurfaces.focusRing} min-w-[44px]`}
                >
                  取消
                </button>
                <LoadingButton type="submit" loading={saving} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>保存</LoadingButton>
              </div>
            </form>
          )}
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
