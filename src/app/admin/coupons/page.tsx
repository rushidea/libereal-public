'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Send, Ticket, Trash2, X } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminStatCards,
  adminErrorMessage,
  useAdminMfaAction,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchControl,
  workbenchDanger,
  workbenchPrimaryHover,
  workbenchSelected,
} from '@/components/admin/workbench/workbench-styles';
import {
  stepUpHeaders,
  usePricingPermissions,
} from '@/components/admin/discounts/usePricingPermissions';
import { productCategories } from '@/data/categories';
import {
  formatCouponScopeLabel,
  parseCouponScope,
  type CouponProductTarget,
  type CouponScopeType,
} from '@/lib/coupon-scope';
import { uiSurfaces } from '@/lib/ui-surfaces';

type CouponRow = {
  id: string;
  name: string;
  type: string;
  threshold: number;
  discount: number;
  approvalStatus: string;
  description: string | null;
  maxUses: number;
  usedCount?: number;
  scopeType: string;
  scopeTargets: string;
  _count?: { instances: number };
};

type SearchProduct = {
  id: string;
  name: string;
  catalogNumber: string;
  variants: Array<{ id: string; catalogNumber: string; spec: string }>;
};

type StatFilter = 'all' | 'pending' | 'active' | 'rejected';
type ApprovalConfirmation = {
  coupon: CouponRow;
  action: 'approve' | 'reject';
} | null;

const categoryOptions = (() => {
  const seen = new Set<string>();
  const options: Array<{ name: string; depth: number }> = [];
  for (const category of productCategories) {
    if (!seen.has(category.name)) {
      seen.add(category.name);
      options.push({ name: category.name, depth: 0 });
    }
    for (const sub of category.sub) {
      if (seen.has(sub.name)) continue;
      seen.add(sub.name);
      options.push({ name: sub.name, depth: 1 });
    }
  }
  return options;
})();

function scopeSummary(row: CouponRow): string {
  return formatCouponScopeLabel(parseCouponScope(row.scopeType, row.scopeTargets));
}

function approvalBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'auto':
      return { label: '自动生效', className: uiSurfaces.badgeSuccess };
    case 'approved':
      return { label: '已授权生效', className: uiSurfaces.badgeSuccess };
    case 'pending':
      return { label: '待二次授权', className: uiSurfaces.badgeWarning };
    case 'rejected':
      return { label: '已驳回', className: uiSurfaces.badgeError };
    default:
      return { label: status, className: uiSurfaces.badge };
  }
}

export default function AdminCouponsPage() {
  const formId = useId();
  const { canWrite } = usePricingPermissions();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authenticatorHref, setAuthenticatorHref] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [issuedCodes, setIssuedCodes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [listSearch, setListSearch] = useState('');
  const [statFilter, setStatFilter] = useState<StatFilter>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'threshold' | 'unrestricted'>('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<'threshold' | 'unrestricted'>('threshold');
  const [threshold, setThreshold] = useState('100');
  const [discount, setDiscount] = useState('10');
  const [validDays, setValidDays] = useState('');
  const [maxUses, setMaxUses] = useState('0');
  const [description, setDescription] = useState('');
  const [scopeType, setScopeType] = useState<CouponScopeType>('all');
  const [brands, setBrands] = useState<string[]>([]);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<CouponProductTarget[]>([]);
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<SearchProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);

  const [approvalConfirm, setApprovalConfirm] = useState<ApprovalConfirmation>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CouponRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [issueTarget, setIssueTarget] = useState<CouponRow | null>(null);
  const [issueUserId, setIssueUserId] = useState('');
  const [issueCount, setIssueCount] = useState('1');
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueError, setIssueError] = useState('');

  const inputClass = `w-full px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`;

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/coupons', { cache: 'no-store' });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(adminErrorMessage(data?.error, { status: response.status, fallback: '优惠券加载失败' }));
        return;
      }
      setCoupons(Array.isArray(data) ? data : []);
    } catch {
      setError('优惠券加载失败，请检查网络后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/discount-templates/brands', { cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.brands)) {
          setBrands(data.brands);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (search.trim().length < 2) {
      setProductsLoading(false);
      return;
    }
    setProductsLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/admin/promotions/products?search=${encodeURIComponent(search.trim())}`,
          { signal: controller.signal },
        );
        const data = await response.json().catch(() => ({})) as { products?: SearchProduct[]; error?: unknown };
        if (!response.ok) {
          setError(adminErrorMessage(data.error, { status: response.status, fallback: '商品查询失败' }));
          return;
        }
        setProducts(Array.isArray(data.products) ? data.products : []);
      } catch {
        if (!controller.signal.aborted) setError('商品查询失败，请稍后重试');
      } finally {
        if (!controller.signal.aborted) setProductsLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search]);

  const previewLabel = useMemo(() => {
    if (scopeType === 'brand') return formatCouponScopeLabel({ type: 'brand', brands: selectedBrands });
    if (scopeType === 'category') return formatCouponScopeLabel({ type: 'category', categories: selectedCategories });
    if (scopeType === 'product') return formatCouponScopeLabel({ type: 'product', products: selectedProducts });
    return '全站商品';
  }, [scopeType, selectedBrands, selectedCategories, selectedProducts]);

  const reset = () => {
    setEditing(null);
    setName('');
    setType('threshold');
    setThreshold('100');
    setDiscount('10');
    setValidDays('');
    setMaxUses('0');
    setDescription('');
    setScopeType('all');
    setSelectedBrands([]);
    setSelectedCategories([]);
    setSelectedProducts([]);
    setSearch('');
    setProducts([]);
  };

  const openCreate = () => {
    reset();
    setError('');
    setAuthenticatorHref(null);
    setDrawerOpen(true);
  };

  const edit = (row: CouponRow) => {
    if (!canWrite) return;
    const scope = parseCouponScope(row.scopeType, row.scopeTargets);
    setEditing(row.id);
    setName(row.name);
    setType(row.type === 'unrestricted' ? 'unrestricted' : 'threshold');
    setThreshold(String(row.threshold));
    setDiscount(String(row.discount));
    setValidDays('');
    setMaxUses(String(row.maxUses));
    setDescription(row.description ?? '');
    setScopeType(scope.type);
    setSelectedBrands(scope.type === 'brand' ? scope.brands : []);
    setSelectedCategories(scope.type === 'category' ? scope.categories : []);
    setSelectedProducts(scope.type === 'product' ? scope.products : []);
    setError('');
    setAuthenticatorHref(null);
    setMessage('');
    setDrawerOpen(true);
  };

  const scopePayload = () => {
    if (scopeType === 'brand') return selectedBrands;
    if (scopeType === 'category') return selectedCategories;
    if (scopeType === 'product') return selectedProducts;
    return [];
  };

  const save = async () => {
    if (!canWrite || saving || mfaPending) return;
    setError('');
    setAuthenticatorHref(null);
    setMessage('');
    setIssuedCodes([]);
    setSaving(true);
    try {
      const payload = {
        name,
        type,
        threshold: Number(threshold),
        discount: Number(discount),
        maxUses: Number(maxUses),
        description,
        scopeType,
        scopeTargets: scopePayload(),
        ...(validDays.trim() ? { validDays: Number(validDays) } : {}),
      };
      const result = await runWithMfa(async (grantToken) => {
        const response = await fetch(editing ? `/api/admin/coupons/${editing}` : '/api/admin/coupons', {
          method: editing ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify(
            editing
              ? { action: 'update', ...payload, ...(grantToken ? { stepUpToken: grantToken } : {}) }
              : { ...payload, ...(grantToken ? { stepUpToken: grantToken } : {}) },
          ),
        });
        const data = await response.json().catch(() => ({})) as { error?: unknown; message?: string };
        return { status: response.status, ok: response.ok, error: data.error, data };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        setAuthenticatorHref(result.href);
        return;
      }
      if (!result.response.ok) {
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '保存券模板失败' }));
        return;
      }
      setMessage(result.response.data.message || '券模板已保存');
      reset();
      setDrawerOpen(false);
      await load();
    } catch {
      setError('保存券模板时发生网络错误，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const confirmApproval = async () => {
    if (!approvalConfirm || !canWrite || approvalBusy || mfaPending) return;
    setApprovalBusy(true);
    setError('');
    setAuthenticatorHref(null);
    setMessage('');
    try {
      const { coupon, action } = approvalConfirm;
      const result = await runWithMfa(async (grantToken) => {
        const response = await fetch(`/api/admin/coupons/${coupon.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({
            action,
            ...(grantToken ? { stepUpToken: grantToken } : {}),
          }),
        });
        const data = await response.json().catch(() => ({})) as { error?: unknown; message?: string };
        return { status: response.status, ok: response.ok, error: data.error, data };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        setAuthenticatorHref(result.href);
        setApprovalConfirm(null);
        return;
      }
      if (!result.response.ok) {
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '券模板审批失败' }));
        setApprovalConfirm(null);
        return;
      }
      setApprovalConfirm(null);
      setMessage(result.response.data.message || (action === 'approve' ? '券模板已授权生效' : '券模板已驳回'));
      await load();
    } catch {
      setError('审批时发生网络错误，请稍后重试');
      setApprovalConfirm(null);
    } finally {
      setApprovalBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !canWrite || deleteBusy || mfaPending) return;
    const coupon = deleteTarget;
    setDeleteBusy(true);
    setError('');
    setAuthenticatorHref(null);
    setMessage('');
    try {
      const result = await runWithMfa(async (grantToken) => {
        const response = await fetch(`/api/admin/coupons/${coupon.id}`, {
          method: 'DELETE',
          headers: stepUpHeaders(grantToken),
        });
        const data = await response.json().catch(() => ({})) as { error?: unknown; message?: string };
        return { status: response.status, ok: response.ok, error: data.error, data };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        setAuthenticatorHref(result.href);
        setDeleteTarget(null);
        return;
      }
      if (!result.response.ok) {
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '删除券模板失败' }));
        setDeleteTarget(null);
        return;
      }
      if (editing === coupon.id) {
        reset();
        setDrawerOpen(false);
      }
      setDeleteTarget(null);
      setMessage(result.response.data.message || '券模板已删除');
      await load();
    } catch {
      setError('删除券模板时发生网络错误，请稍后重试');
      setDeleteTarget(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const submitIssue = async () => {
    if (!issueTarget || !canWrite || issueBusy || mfaPending) return;
    setIssueError('');
    const countNum = Number.parseInt(issueCount, 10);
    if (!Number.isFinite(countNum) || countNum < 1 || countNum > 100) {
      setIssueError('单次发放数量必须为 1 到 100 的整数');
      return;
    }

    setIssueBusy(true);
    try {
      const targetId = issueTarget.id;
      const result = await runWithMfa(async (grantToken) => {
        const response = await fetch('/api/admin/coupons', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({
            action: 'issue',
            couponId: targetId,
            userId: issueUserId.trim() || undefined,
            count: countNum,
            ...(grantToken ? { stepUpToken: grantToken } : {}),
          }),
        });
        const data = await response.json().catch(() => ({})) as { error?: unknown; message?: string; codes?: string[] };
        return { status: response.status, ok: response.ok, error: data.error, data };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setIssueError(result.message);
        return;
      }
      if (!result.response.ok) {
        setIssueError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '发放优惠券失败' }));
        return;
      }
      setIssuedCodes(Array.isArray(result.response.data.codes) ? result.response.data.codes : []);
      setMessage(result.response.data.message || '优惠券已发放');
      setIssueTarget(null);
      setIssueUserId('');
      setIssueCount('1');
      await load();
    } catch {
      setIssueError('发放优惠券时发生网络错误，请稍后重试');
    } finally {
      setIssueBusy(false);
    }
  };

  const toggleName = (current: string[], value: string, setter: (next: string[]) => void) => {
    setter(current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  };

  const addProduct = (product: SearchProduct, variant: SearchProduct['variants'][number] | null) => {
    const variantId = variant?.id ?? null;
    setSelectedProducts((current) => {
      if (variantId == null) {
        return [
          ...current.filter((item) => item.productId !== product.id),
          { productId: product.id, variantId: null, label: `${product.catalogNumber} · ${product.name}` },
        ];
      }
      if (!variant || current.some((item) => item.productId === product.id && item.variantId == null)) return current;
      if (current.some((item) => item.productId === product.id && item.variantId === variantId)) return current;
      return [
        ...current,
        {
          productId: product.id,
          variantId,
          label: `${variant.catalogNumber} · ${product.name} · ${variant.spec}`,
        },
      ];
    });
  };

  const stats = useMemo(() => {
    let pending = 0;
    let active = 0;
    let rejected = 0;
    let totalIssued = 0;
    for (const c of coupons) {
      if (c.approvalStatus === 'pending') pending += 1;
      else if (c.approvalStatus === 'rejected') rejected += 1;
      else active += 1;
      totalIssued += c._count?.instances ?? 0;
    }
    return { total: coupons.length, pending, active, rejected, totalIssued };
  }, [coupons]);

  const statCards: AdminStatCard[] = [
    { id: 'all', label: '全部券模板', value: stats.total, active: statFilter === 'all', description: `累计已发 ${stats.totalIssued.toLocaleString('zh-CN')} 张` },
    { id: 'pending', label: '待二次授权', value: stats.pending, active: statFilter === 'pending', tone: 'warning' },
    { id: 'active', label: '已生效模板', value: stats.active, active: statFilter === 'active', tone: 'success' },
    { id: 'rejected', label: '已驳回', value: stats.rejected, active: statFilter === 'rejected', tone: 'error' },
  ];

  const filteredCoupons = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return coupons.filter((coupon) => {
      if (statFilter === 'pending' && coupon.approvalStatus !== 'pending') return false;
      if (statFilter === 'rejected' && coupon.approvalStatus !== 'rejected') return false;
      if (statFilter === 'active' && (coupon.approvalStatus === 'pending' || coupon.approvalStatus === 'rejected')) return false;
      if (typeFilter !== 'all' && coupon.type !== typeFilter) return false;
      if (!q) return true;
      return (
        coupon.name.toLowerCase().includes(q)
        || (coupon.description ?? '').toLowerCase().includes(q)
        || scopeSummary(coupon).toLowerCase().includes(q)
      );
    });
  }, [coupons, statFilter, typeFilter, listSearch]);

  return (
    <>
      {mfaDialog}
      <div className="space-y-3">
        <AdminPageHeader
          title="优惠券"
          titleExtra={<span className={`tabular-nums ${uiSurfaces.badge}`}>共 {coupons.length} 个模板</span>}
          description="创建和编辑券模板，完成无门槛券二次授权并向客户发放券码。"
          primaryAction={canWrite ? { label: '+ 新建券模板', onClick: openCreate } : undefined}
        />

        {!canWrite && (
          <div role="status" className={uiSurfaces.statusInfo}>
            当前账号仅具备定价只读权限，可查看券模板及发放统计，无法创建、编辑、审批或发放优惠券。
          </div>
        )}

        <AdminStatCards
          cards={statCards}
          label="优惠券模板统计筛选"
          onSelect={(next) => setStatFilter((next as StatFilter | null) ?? 'all')}
        />

        {!drawerOpen && error && (
          <p role="alert" className={uiSurfaces.statusError}>
            {error}
            {authenticatorHref && (
              <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                前往绑定验证器
              </Link>
            )}
          </p>
        )}
        {message && (
          <div role="status" className={`space-y-2 ${uiSurfaces.statusSuccess}`}>
            <p className="flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{message}</span>
            </p>
            {issuedCodes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {issuedCodes.map((code) => (
                  <code key={code} className="libereal-inline-code">{code}</code>
                ))}
              </div>
            )}
          </div>
        )}

        <AdminFilterBar
          value={listSearch}
          onSearch={setListSearch}
          searchLabel="搜索券模板"
          placeholder="搜索券名称、说明或适用范围"
          hasActiveFilters={Boolean(listSearch || statFilter !== 'all' || typeFilter !== 'all')}
          groups={[
            {
              id: 'type',
              label: '券类型',
              variant: 'pills',
              value: typeFilter,
              onChange: (next) => setTypeFilter(next as 'all' | 'threshold' | 'unrestricted'),
              options: [
                { value: 'all', label: '全部类型' },
                { value: 'threshold', label: '满减券' },
                { value: 'unrestricted', label: '无门槛券' },
              ],
            },
          ]}
          onReset={listSearch || statFilter !== 'all' || typeFilter !== 'all'
            ? () => { setListSearch(''); setStatFilter('all'); setTypeFilter('all'); }
            : undefined}
        />

        <section className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
          <div className={`flex items-center justify-between border-b px-4 py-2.5 ${uiSurfaces.border}`}>
            <div className="flex items-center gap-2">
              <Ticket className={`h-4 w-4 ${uiSurfaces.textInteractive}`} aria-hidden="true" />
              <h2 className={`text-sm font-medium ${uiSurfaces.titleText}`}>券模板列表</h2>
            </div>
            <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
              当前显示 {filteredCoupons.length} / {coupons.length}
            </span>
          </div>

          {loading ? (
            <p role="status" className={`px-4 py-6 text-sm ${uiSurfaces.textSecondary}`}>加载中…</p>
          ) : filteredCoupons.length === 0 ? (
            <p className={`px-4 py-6 text-sm ${uiSurfaces.mutedText}`}>
              {coupons.length === 0 ? '还没有券模板' : '没有符合条件的券模板'}
            </p>
          ) : (
            <>
              {/* Desktop high-density table */}
              <div className="hidden overflow-x-auto lg:block" role="region" aria-label="券模板表格">
                <table className="w-full text-left text-[13px] tabular-nums">
                  <thead className={`border-b border-[var(--border-subtle)] ${uiSurfaces.toolbar} text-xs ${uiSurfaces.textSecondary}`}>
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">券名称与说明</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">类型与优惠</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">适用范围</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">发放进度</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">审批状态</th>
                      {canWrite && <th scope="col" className="px-4 py-2.5 text-right font-medium">操作</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredCoupons.map((coupon) => {
                      const badge = approvalBadge(coupon.approvalStatus);
                      const canApproveOrReject = canWrite && coupon.approvalStatus === 'pending';
                      const canIssue = canWrite && (coupon.approvalStatus === 'auto' || coupon.approvalStatus === 'approved');
                      return (
                        <tr key={coupon.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-2.5 align-top">
                            <div className={`font-medium ${uiSurfaces.titleText}`}>{coupon.name}</div>
                            {coupon.description && <div className={`mt-0.5 text-xs ${uiSurfaces.textSecondary}`}>{coupon.description}</div>}
                          </td>
                          <td className={`whitespace-nowrap px-3 py-2.5 align-top ${uiSurfaces.text}`}>
                            {coupon.type === 'unrestricted' ? `无门槛 · 减 ¥${coupon.discount}` : `满 ¥${coupon.threshold} 减 ¥${coupon.discount}`}
                          </td>
                          <td className={`px-3 py-2.5 align-top ${uiSurfaces.textSecondary}`}>{scopeSummary(coupon)}</td>
                          <td className={`whitespace-nowrap px-3 py-2.5 text-right align-top ${uiSurfaces.text}`}>
                            已发 {coupon._count?.instances ?? 0}{coupon.maxUses > 0 ? ` / ${coupon.maxUses}` : ''}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 align-top">
                            <span className={badge.className}>{badge.label}</span>
                          </td>
                          {canWrite && (
                            <td className="whitespace-nowrap px-4 py-2.5 text-right align-top">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {canApproveOrReject && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={approvalBusy || mfaPending}
                                      className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1 text-xs`}
                                      onClick={() => setApprovalConfirm({ coupon, action: 'approve' })}
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      授权通过
                                    </button>
                                    <button
                                      type="button"
                                      disabled={approvalBusy || mfaPending}
                                      className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger} gap-1 text-xs`}
                                      onClick={() => setApprovalConfirm({ coupon, action: 'reject' })}
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                      驳回
                                    </button>
                                  </>
                                )}
                                {canIssue && (
                                  <button
                                    type="button"
                                    disabled={issueBusy || mfaPending}
                                    className={`${uiSurfaces.buttonSecondary} ${workbenchControl} gap-1 text-xs`}
                                    onClick={() => {
                                      setIssueTarget(coupon);
                                      setIssueUserId('');
                                      setIssueCount('1');
                                      setIssueError('');
                                    }}
                                  >
                                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                    发券
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={`${uiSurfaces.button} ${workbenchControl} text-xs`}
                                  onClick={() => edit(coupon)}
                                >
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  disabled={deleteBusy || mfaPending || (coupon.usedCount ?? 0) > 0}
                                  title={(coupon.usedCount ?? 0) > 0 ? '已有核销记录，不允许删除' : undefined}
                                  className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger} gap-1 text-xs`}
                                  onClick={() => setDeleteTarget(coupon)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  删除
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile compact cards */}
              <ul className="divide-y divide-[var(--border-subtle)] lg:hidden">
                {filteredCoupons.map((coupon) => {
                  const badge = approvalBadge(coupon.approvalStatus);
                  const canApproveOrReject = canWrite && coupon.approvalStatus === 'pending';
                  const canIssue = canWrite && (coupon.approvalStatus === 'auto' || coupon.approvalStatus === 'approved');
                  return (
                    <li key={coupon.id} className="space-y-2 px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`font-medium ${uiSurfaces.titleText}`}>{coupon.name}</span>
                        <span className={badge.className}>{badge.label}</span>
                      </div>
                      <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                        {coupon.type === 'unrestricted' ? `无门槛 · 减 ¥${coupon.discount}` : `满 ¥${coupon.threshold} 减 ¥${coupon.discount}`}
                        {' · '}{scopeSummary(coupon)}
                        {coupon._count ? ` · 已发 ${coupon._count.instances}` : ''}
                        {coupon.maxUses > 0 ? ` / 上限 ${coupon.maxUses}` : ''}
                      </p>
                      {coupon.description && <p className={`text-xs ${uiSurfaces.textSecondary}`}>{coupon.description}</p>}
                      {canWrite && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {canApproveOrReject && (
                            <>
                              <button
                                type="button"
                                disabled={approvalBusy || mfaPending}
                                className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1 text-xs`}
                                onClick={() => setApprovalConfirm({ coupon, action: 'approve' })}
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                授权通过
                              </button>
                              <button
                                type="button"
                                disabled={approvalBusy || mfaPending}
                                className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger} gap-1 text-xs`}
                                onClick={() => setApprovalConfirm({ coupon, action: 'reject' })}
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                驳回
                              </button>
                            </>
                          )}
                          {canIssue && (
                            <button
                              type="button"
                              disabled={issueBusy || mfaPending}
                              className={`${uiSurfaces.buttonSecondary} ${workbenchControl} gap-1 text-xs`}
                              onClick={() => {
                                setIssueTarget(coupon);
                                setIssueUserId('');
                                setIssueCount('1');
                                setIssueError('');
                              }}
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              发券
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${uiSurfaces.button} ${workbenchControl} text-xs`}
                            onClick={() => edit(coupon)}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            disabled={deleteBusy || mfaPending || (coupon.usedCount ?? 0) > 0}
                            title={(coupon.usedCount ?? 0) > 0 ? '已有核销记录，不允许删除' : undefined}
                            className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger} gap-1 text-xs`}
                            onClick={() => setDeleteTarget(coupon)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            删除
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </div>

      <AdminDrawer
        open={drawerOpen}
        onClose={() => { if (!saving && !mfaPending) { setDrawerOpen(false); reset(); } }}
        title={editing ? '编辑券模板' : '新建券模板'}
        subtitle={previewLabel}
        width="lg"
        footer={canWrite ? (
          <>
            <button
              type="button"
              disabled={saving || mfaPending}
              onClick={() => { setDrawerOpen(false); reset(); }}
              className={`${uiSurfaces.button} ${workbenchControl}`}
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving || mfaPending}
              onClick={() => void save()}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
            >
              {saving ? '保存中…' : editing ? '保存修改' : '创建券模板'}
            </button>
          </>
        ) : undefined}
      >
        <div className="space-y-4">
          {error && (
            <p role="alert" className={uiSurfaces.statusError}>
              {error}
              {authenticatorHref && (
                <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                  前往绑定验证器
                </Link>
              )}
            </p>
          )}
          <fieldset disabled={!canWrite || saving || mfaPending} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                券名称
                <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                券类型
                <select className={inputClass} value={type} disabled={Boolean(editing)} onChange={(event) => setType(event.target.value as 'threshold' | 'unrestricted')}>
                  <option value="threshold">满减券（互斥）</option>
                  <option value="unrestricted">无门槛券（可叠加，需二次授权）</option>
                </select>
              </label>
              {type === 'threshold' && (
                <label className="space-y-1 text-sm">
                  满减门槛（元）
                  <input className={inputClass} inputMode="decimal" value={threshold} onChange={(event) => setThreshold(event.target.value)} />
                </label>
              )}
              <label className="space-y-1 text-sm">
                优惠金额（元）
                <input className={inputClass} inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                有效天数（空则{editing ? '不修改' : '不限'}）
                <input className={inputClass} inputMode="numeric" value={validDays} onChange={(event) => setValidDays(event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                发放上限（0 为不限）
                <input className={inputClass} inputMode="numeric" value={maxUses} onChange={(event) => setMaxUses(event.target.value)} />
              </label>
            </div>
            <label className="block space-y-1 text-sm">
              说明
              <input className={inputClass} value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>

            <fieldset className="space-y-3">
              <legend className={`text-sm font-medium ${uiSurfaces.titleText}`}>适用范围 · {previewLabel}</legend>
              <div className="flex flex-wrap gap-2">
                {([
                  ['all', '全站'],
                  ['brand', '指定品牌'],
                  ['category', '指定品类'],
                  ['product', '指定商品/规格'],
                ] as const).map(([value, label]) => {
                  const active = scopeType === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setScopeType(value)}
                      className={`px-3 text-sm ${uiSurfaces.ghostPill} ${workbenchControl} ${active ? workbenchSelected : ''}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {scopeType === 'brand' && (
                <div className={`max-h-60 space-y-1 overflow-y-auto rounded-[var(--brand-border-radius)] border p-2 ${uiSurfaces.border}`}>
                  {brands.length === 0 && <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无品牌</p>}
                  {brands.map((brand) => (
                    <label key={brand} className="flex min-h-11 items-center gap-2 px-2 text-sm">
                      <input type="checkbox" checked={selectedBrands.includes(brand)} onChange={() => toggleName(selectedBrands, brand, setSelectedBrands)} />
                      {brand}
                    </label>
                  ))}
                </div>
              )}

              {scopeType === 'category' && (
                <div className={`max-h-60 space-y-1 overflow-y-auto rounded-[var(--brand-border-radius)] border p-2 ${uiSurfaces.border}`}>
                  {categoryOptions.map((option) => (
                    <label key={option.name} className="flex min-h-11 items-center gap-2 px-2 text-sm" style={{ paddingLeft: option.depth ? 20 : 8 }}>
                      <input type="checkbox" checked={selectedCategories.includes(option.name)} onChange={() => toggleName(selectedCategories, option.name, setSelectedCategories)} />
                      {option.name}
                    </label>
                  ))}
                </div>
              )}

              {scopeType === 'product' && (
                <div className="space-y-2">
                  <label htmlFor={`${formId}-product-search`} className="block space-y-1 text-sm">
                    搜索货号或商品名称
                    <input
                      id={`${formId}-product-search`}
                      className={inputClass}
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        setProducts([]);
                      }}
                    />
                  </label>
                  {search.trim().length >= 2 && (
                    <div className={`max-h-60 space-y-1 overflow-y-auto rounded-[var(--brand-border-radius)] border p-2 ${uiSurfaces.border}`}>
                      {productsLoading && products.length === 0 ? (
                        <p role="status" className={`p-2 text-sm ${uiSurfaces.textSecondary}`}>正在搜索商品…</p>
                      ) : products.length === 0 ? (
                        <p className={`p-2 text-sm ${uiSurfaces.textSecondary}`}>未找到匹配商品</p>
                      ) : (
                        products.map((product) => (
                          <div key={product.id} className={`border-b py-2 text-sm ${uiSurfaces.border}`}>
                            <button type="button" className={`min-h-11 w-full rounded px-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`} onClick={() => addProduct(product, null)}>
                              {product.catalogNumber} · {product.name} · 全部规格
                            </button>
                            {product.variants.map((variant) => (
                              <button key={variant.id} type="button" className={`block min-h-11 w-full rounded pl-4 pr-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`} onClick={() => addProduct(product, variant)}>
                                {variant.catalogNumber} · {variant.spec}
                              </button>
                            ))}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                  <ul className="space-y-1">
                    {selectedProducts.map((item) => (
                      <li key={`${item.productId}:${item.variantId ?? ''}`} className="flex items-center justify-between gap-2 text-sm">
                        <span>{item.label || item.productId}{item.variantId ? '' : '（全部规格）'}</span>
                        <button
                          type="button"
                          className={`${uiSurfaces.buttonGhost} ${workbenchControl} text-[var(--brand-color-error-text)]`}
                          onClick={() => setSelectedProducts((current) => current.filter((candidate) => !(candidate.productId === item.productId && candidate.variantId === item.variantId)))}
                        >
                          移除
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </fieldset>
          </fieldset>
        </div>
      </AdminDrawer>

      <AdminConfirmDialog
        open={Boolean(approvalConfirm)}
        title={approvalConfirm?.action === 'approve' ? '确认授权启用无门槛券？' : '确认驳回无门槛券模板？'}
        description={approvalConfirm
          ? approvalConfirm.action === 'approve'
            ? `授权通过后，「${approvalConfirm.coupon.name}」可用于发放与订单核销。`
            : `驳回后，「${approvalConfirm.coupon.name}」将被标记为已驳回且不可用于核销。`
          : undefined}
        confirmLabel={approvalConfirm?.action === 'approve' ? '确认授权' : '确认驳回'}
        tone={approvalConfirm?.action === 'reject' ? 'danger' : 'default'}
        loading={approvalBusy || mfaPending}
        onCancel={() => { if (!approvalBusy && !mfaPending) setApprovalConfirm(null); }}
        onConfirm={() => void confirmApproval()}
      />

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="确认删除券模板？"
        description={deleteTarget
          ? (deleteTarget._count?.instances ?? 0) > 0
            ? `删除「${deleteTarget.name}」后将同时移除其已发放但未核销的 ${deleteTarget._count?.instances} 张券码，此操作不可恢复。`
            : `将永久删除券模板「${deleteTarget.name}」，此操作不可恢复。`
          : undefined}
        confirmLabel="确认删除"
        tone="danger"
        loading={deleteBusy || mfaPending}
        onCancel={() => { if (!deleteBusy && !mfaPending) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />

      <AdminDrawer
        open={Boolean(issueTarget)}
        onClose={() => { if (!issueBusy && !mfaPending) setIssueTarget(null); }}
        title={issueTarget ? `发放优惠券 · ${issueTarget.name}` : '发放优惠券'}
        subtitle={issueTarget ? `${issueTarget.type === 'unrestricted' ? `无门槛减 ¥${issueTarget.discount}` : `满 ¥${issueTarget.threshold} 减 ¥${issueTarget.discount}`} · ${scopeSummary(issueTarget)}` : undefined}
        width="md"
        dirty={Boolean(issueUserId.trim()) || issueCount !== '1'}
        footer={
          <>
            <button
              type="button"
              disabled={issueBusy || mfaPending}
              onClick={() => setIssueTarget(null)}
              className={`${uiSurfaces.button} ${workbenchControl}`}
            >
              取消
            </button>
            <button
              type="button"
              disabled={!canWrite || issueBusy || mfaPending}
              onClick={() => void submitIssue()}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {issueBusy ? '发放中…' : '确认发放'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {issueError && <p role="alert" className={uiSurfaces.statusError}>{issueError}</p>}
          {issueTarget?.type === 'unrestricted' && (
            <div role="status" className={uiSurfaces.statusWarning}>
              无门槛券发放后会先生成待授权实例，需另行在券实例授权中确认生效。
            </div>
          )}
          <div>
            <label htmlFor={`${formId}-issue-count`} className={`mb-1.5 block text-sm font-medium ${uiSurfaces.titleText}`}>
              发放张数（1 ~ 100）
            </label>
            <input
              id={`${formId}-issue-count`}
              type="number"
              min="1"
              max="100"
              value={issueCount}
              disabled={issueBusy}
              onChange={(event) => setIssueCount(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-issue-userid`} className={`mb-1.5 block text-sm font-medium ${uiSurfaces.titleText}`}>
              定向客户 ID（选填）
            </label>
            <input
              id={`${formId}-issue-userid`}
              type="text"
              value={issueUserId}
              disabled={issueBusy}
              onChange={(event) => setIssueUserId(event.target.value)}
              placeholder="留空则生成通用券码，手动转发客户兑换"
              className={inputClass}
            />
          </div>
        </div>
      </AdminDrawer>
    </>
  );
}
