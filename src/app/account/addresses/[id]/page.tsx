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
import AccountSidebar from '@/components/account/AccountSidebar';
import Breadcrumb from '@/components/Breadcrumb';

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

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '收货地址', href: '/account/addresses' },
          { label: '地址详情' },
        ]} />
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="addresses" />
          <div className="min-w-0 max-w-3xl flex-1 space-y-5">
        {confirmation}
        {notice}
        <div className="flex items-center gap-3">
          <Link href="/account/addresses" aria-label="返回收货地址" className={`grid min-h-[44px] min-w-[44px] place-items-center rounded-brand border border-[var(--brand-color-border)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}>
            <ArrowLeft className={`h-4 w-4 ${uiSurfaces.textSecondary}`} />
          </Link>
          <div>
            <h1 className={`libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>收货地址</h1>
            <p className={`mt-0.5 text-[length:var(--type-meta)] font-mono ${uiSurfaces.mutedText}`}>{address.id}</p>
          </div>
          {address.isDefault === 1 && (
            <StatusDot label="默认地址" tone="success" className="ml-auto" />
          )}
        </div>

        <div className={`rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
          <div className="mb-6 flex items-start gap-4">
            <div className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-brand border ${address.isDefault ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]' : `border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] ${uiSurfaces.mutedText}`}`}>
              <MapPin className="h-5 w-5" />
            </div>
            <KeyValueList className={`min-w-0 flex-1 ${uiSurfaces.text}`} items={[
              { label: '收货人', value: address.name },
              { label: '手机', value: <span className="tabular-nums">{address.phone}</span> },
              { label: '收货地址', value: address.address },
              ...(address.institution ? [{ label: '单位/实验室', value: address.institution }] : []),
            ]} />
          </div>

          {!showEdit ? (
            <div className="flex flex-wrap gap-3 border-t border-[var(--brand-color-hairline)] pt-4">
              {address.isDefault !== 1 && (
                <button
                  type="button" onClick={handleSetDefault} disabled={saving || deleting}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                >
                  <Star className="h-4 w-4" /> 设为默认
                </button>
              )}
              <button
                type="button" onClick={() => setShowEdit(true)} disabled={saving || deleting}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
              >
                <Edit2 className="h-4 w-4" /> 编辑
              </button>
              <button
                type="button" onClick={handleDelete} disabled={saving || deleting}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! ${uiSurfaces.focusRing}`}
              >
                <Trash2 className="h-4 w-4" /> 删除
              </button>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4 border-t border-[var(--brand-color-hairline)] pt-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="detail-name" className={`mb-1 block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>收货人 <span className="text-[var(--brand-color-error-text)]">*</span></label>
                  <input
                    id="detail-name"
                    type="text"
                    value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                  />
                </div>
                <div>
                  <label htmlFor="detail-phone" className={`mb-1 block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>手机 <span className="text-[var(--brand-color-error-text)]">*</span></label>
                  <input
                    id="detail-phone"
                    type="tel"
                    value={form.phone}
                    onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                    className={`min-h-[44px] w-full tabular-nums ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="detail-institution" className={`mb-1 block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>单位/实验室</label>
                <input
                  id="detail-institution"
                  type="text"
                  value={form.institution}
                  onChange={e => setForm(f => ({ ...f, institution: e.target.value }))}
                  className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                />
              </div>
              <div>
                <label htmlFor="detail-address" className={`mb-1 block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>收货地址 <span className="text-[var(--brand-color-error-text)]">*</span></label>
                <input
                  id="detail-address"
                  type="text"
                  value={form.address}
                  onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                  className={`min-h-[44px] w-full ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                />
              </div>
              <div className="flex justify-end gap-3 border-t border-[var(--brand-color-hairline)] pt-4">
                <button
                  type="button" onClick={() => { setShowEdit(false); clearNotice(); }}
                  className={`min-h-[44px] min-w-[44px] ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                >
                  取消
                </button>
                <LoadingButton type="submit" loading={saving} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>保存</LoadingButton>
              </div>
            </form>
          )}
        </div>
          </div>
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
