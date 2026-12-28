'use client';

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Building2, Check, Edit2, ExternalLink, Link2, Loader2, Plus, Save, Star, Trash2, UserPlus, X,
} from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminStatCards,
  adminErrorMessage,
  useAdminMfaAction,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchControl,
  workbenchDanger,
  workbenchPrimaryHover,
} from '@/components/admin/workbench/workbench-styles';
import { formatFoldLabel, stepUpHeaders } from '@/components/admin/discounts/usePricingPermissions';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type SupplierAgreementView = {
  id: string;
  supplierId: string;
  brandKey: string;
  isPrimary: boolean;
  priorityOrder: number;
  status: 'active' | 'inactive';
  supplyScope: 'full' | 'partial';
  procurementMode?: 'quote_outreach' | 'protocol_stock_check' | 'portal_self_service';
  portalOrderUrl?: string | null;
  scopeNote: string | null;
  regularCostDiscountRate?: number | null;
  costTaxBasis?: 'included' | 'excluded';
  costVatRate?: number | null;
  catalogVersion: string | null;
  catalogUrl: string | null;
  validFrom: string | null;
  validUntil: string | null;
  leadTimeNote: string | null;
  paymentTerms: string | null;
  notes: string | null;
  needsSubBrandSplit?: boolean;
};

export type SupplierContactView = {
  id: string;
  supplierId: string | null;
  companyName: string;
  contactName: string;
  salutation: string;
  email: string;
  phone: string;
  qq: string;
  brandIds: string[];
  notes: string;
  sourceReference: string;
  enabled: boolean;
  revision: number;
};

export type SupplierView = {
  id: string;
  name: string;
  code: string | null;
  supplierType: 'manufacturer' | 'authorized_agent' | 'distributor' | 'platform';
  status: 'active' | 'inactive';
  region: string | null;
  websiteUrl: string | null;
  paymentTerms: string | null;
  notes: string | null;
  brandAgreements: SupplierAgreementView[];
  contacts: SupplierContactView[];
};

type SupplierStats = {
  totalSuppliers: number;
  activeSuppliers: number;
  coveredBrandCount: number;
  primaryBrandCount: number;
  unlinkedContactCount: number;
};

type SupplierPermissions = {
  canReadCost: boolean;
  canWrite: boolean;
  canWriteCost: boolean;
};

const TYPE_LABELS: Record<string, string> = {
  manufacturer: '原厂',
  authorized_agent: '授权代理',
  distributor: '经销商',
  platform: '科研平台',
};

const PROCUREMENT_MODE_BADGES: Record<string, string> = {
  protocol_stock_check: '协议核货',
  portal_self_service: '官网直采',
};

const SECRET_QUERY_PARAM_RE = /^(?:token|access_token|refresh_token|api[-_]?key|key|secret|password|pwd|pass|auth|cookie|session|sid|jwt|signature|sig)$/i;

function safePortalHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    for (const [k] of parsed.searchParams.entries()) {
      if (SECRET_QUERY_PARAM_RE.test(k)) return null;
    }
    if (parsed.hash && /(?:^|[#&?])(?:token|access_token|refresh_token|api[-_]?key|secret|password|pwd|auth|cookie|session|jwt)=/i.test(parsed.hash)) {
      return null;
    }
    if (
      parsed.protocol !== 'https:'
      || parsed.username
      || parsed.password
      || !host.includes('.')
      || host.endsWith('.')
      || /^\d+(?:\.\d+){3}$/.test(host)
      || host.startsWith('[')
      || host.includes(':')
      || /^(?:localhost|0\.|127\.|10\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.0\.|192\.168\.|198\.1[89]\.|2(?:2[4-9]|[3-9]\d)\.)/i.test(host)
      || /\.(?:local|internal|localhost|lan|intranet|home|arpa|onion)$/i.test(host)
    ) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function toDateInput(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.slice(0, 10);
}

function SupplierEditDrawer({
  open,
  supplier,
  availableBrands,
  defaultBrandKey,
  permissions,
  onClose,
  onChanged,
  onCreated,
  runWithMfa,
  mfaPending,
}: {
  open: boolean;
  supplier: SupplierView | null;
  availableBrands: string[];
  defaultBrandKey?: string;
  permissions: SupplierPermissions;
  onClose: () => void;
  onChanged: (message: string) => Promise<void>;
  onCreated: (supplierId: string, message: string) => Promise<void>;
  runWithMfa: ReturnType<typeof useAdminMfaAction>['runWithMfa'];
  mfaPending: boolean;
}) {
  const formId = useId();
  const initialBrandKey = defaultBrandKey && availableBrands.includes(defaultBrandKey)
    ? defaultBrandKey
    : (availableBrands[0] ?? '');
  const isEditing = Boolean(supplier?.id);
  const [name, setName] = useState(supplier?.name ?? '');
  const [code, setCode] = useState(supplier?.code ?? '');
  const [supplierType, setSupplierType] = useState<SupplierView['supplierType']>(supplier?.supplierType ?? 'distributor');
  const [status, setStatus] = useState<SupplierView['status']>(supplier?.status ?? 'active');
  const [region, setRegion] = useState(supplier?.region ?? '');
  const [websiteUrl, setWebsiteUrl] = useState(supplier?.websiteUrl ?? '');
  const [paymentTerms, setPaymentTerms] = useState(supplier?.paymentTerms ?? '');
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Agreement editor state
  const boundBrandSet = useMemo(
    () => new Set((supplier?.brandAgreements ?? []).map((a) => a.brandKey)),
    [supplier?.brandAgreements],
  );
  const initialSelectedBrandKeys = useMemo(() => (
    defaultBrandKey && availableBrands.includes(defaultBrandKey) && !boundBrandSet.has(defaultBrandKey)
      ? [defaultBrandKey]
      : []
  ), [availableBrands, boundBrandSet, defaultBrandKey]);
  const [editingAgreementId, setEditingAgreementId] = useState<string | null>(null);
  const [agBrandKey, setAgBrandKey] = useState(initialBrandKey);
  const [agBrandKeys, setAgBrandKeys] = useState<string[]>(initialSelectedBrandKeys);
  const [agBrandFilter, setAgBrandFilter] = useState('');
  const [agIsPrimary, setAgIsPrimary] = useState(true);
  const [agPriority, setAgPriority] = useState('1');
  const [agStatus, setAgStatus] = useState<'active' | 'inactive'>('active');
  const [agScope, setAgScope] = useState<'full' | 'partial'>('full');
  const [agProcurementMode, setAgProcurementMode] = useState<'quote_outreach' | 'protocol_stock_check' | 'portal_self_service'>('quote_outreach');
  const [agPortalOrderUrl, setAgPortalOrderUrl] = useState('');
  const [agScopeNote, setAgScopeNote] = useState('');
  const [agCostRate, setAgCostRate] = useState('');
  const [agTaxBasis, setAgTaxBasis] = useState<'included' | 'excluded'>('included');
  const [agVatRate, setAgVatRate] = useState('0.13');
  const [agCatalogVersion, setAgCatalogVersion] = useState('');
  const [agCatalogUrl, setAgCatalogUrl] = useState('');
  const [agValidFrom, setAgValidFrom] = useState('');
  const [agValidUntil, setAgValidUntil] = useState('');
  const [agLeadTime, setAgLeadTime] = useState('');
  const [agSaving, setAgSaving] = useState(false);

  // Contact editor state
  const [ctName, setCtName] = useState('');
  const [ctEmail, setCtEmail] = useState('');
  const [ctPhone, setCtPhone] = useState('');
  const [ctQq, setCtQq] = useState('');
  const [ctSaving, setCtSaving] = useState(false);

  const startEditAgreement = (agreement: SupplierAgreementView) => {
    setEditingAgreementId(agreement.id);
    setAgBrandKey(agreement.brandKey);
    setAgIsPrimary(agreement.isPrimary);
    setAgPriority(String(agreement.priorityOrder));
    setAgStatus(agreement.status);
    setAgScope(agreement.supplyScope);
    setAgProcurementMode(agreement.procurementMode ?? 'quote_outreach');
    setAgPortalOrderUrl(agreement.portalOrderUrl ?? '');
    setAgScopeNote(agreement.scopeNote ?? '');
    setAgCostRate(agreement.regularCostDiscountRate != null ? String(agreement.regularCostDiscountRate) : '');
    setAgTaxBasis(agreement.costTaxBasis ?? 'included');
    setAgVatRate(agreement.costVatRate != null ? String(agreement.costVatRate) : '0.13');
    setAgCatalogVersion(agreement.catalogVersion ?? '');
    setAgCatalogUrl(agreement.catalogUrl ?? '');
    setAgValidFrom(toDateInput(agreement.validFrom));
    setAgValidUntil(toDateInput(agreement.validUntil));
    setAgLeadTime(agreement.leadTimeNote ?? '');
    setError('');
    setSuccess('');
  };

  const filteredAvailableBrands = useMemo(() => {
    const q = agBrandFilter.trim().toLowerCase();
    if (!q) return availableBrands;
    return availableBrands.filter((b) => b.toLowerCase().includes(q));
  }, [availableBrands, agBrandFilter]);

  const brandGroups = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const key of filteredAvailableBrands) {
      const sepIdx = key.indexOf(' > ');
      const parent = sepIdx > 0 ? key.slice(0, sepIdx) : key;
      const list = groups.get(parent) ?? [];
      list.push(key);
      groups.set(parent, list);
    }
    return [...groups.entries()].map(([parent, keys]) => ({
      parent,
      keys,
      isSubBrandGroup: keys.length > 1 || keys[0]?.includes(' > ') === true,
    }));
  }, [filteredAvailableBrands]);

  const toggleBrandKey = (key: string) => {
    if (boundBrandSet.has(key)) return;
    setAgBrandKeys((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const toggleBrandGroup = (keys: string[]) => {
    const selectable = keys.filter((k) => !boundBrandSet.has(k));
    if (selectable.length === 0) return;
    setAgBrandKeys((prev) => {
      const allSelected = selectable.every((k) => prev.includes(k));
      if (allSelected) {
        return prev.filter((k) => !selectable.includes(k));
      }
      const next = new Set(prev);
      for (const k of selectable) next.add(k);
      return [...next];
    });
  };

  const selectAllFilteredBrands = () => {
    const selectable = filteredAvailableBrands.filter((k) => !boundBrandSet.has(k));
    if (selectable.length === 0) return;
    setAgBrandKeys((prev) => {
      const next = new Set(prev);
      for (const k of selectable) next.add(k);
      return [...next];
    });
  };

  const resetAgreementForm = () => {
    setEditingAgreementId(null);
    setAgBrandKey(initialBrandKey);
    setAgBrandKeys([]);
    setAgBrandFilter('');
    setAgIsPrimary(true);
    setAgPriority('1');
    setAgStatus('active');
    setAgScope('full');
    setAgProcurementMode('quote_outreach');
    setAgPortalOrderUrl('');
    setAgScopeNote('');
    setAgCostRate('');
    setAgTaxBasis('included');
    setAgVatRate('0.13');
    setAgCatalogVersion('');
    setAgCatalogUrl('');
    setAgValidFrom('');
    setAgValidUntil('');
    setAgLeadTime('');
  };

  const handleSaveSupplier = async () => {
    if (!permissions.canWrite || saving || mfaPending) return;
    setError('');
    setSuccess('');
    if (!name.trim()) {
      setError('供应商名称不能为空');
      return;
    }
    setSaving(true);
    try {
      const url = supplier?.id ? `/api/admin/suppliers/${supplier.id}` : '/api/admin/suppliers';
      const method = supplier?.id ? 'PUT' : 'POST';
      const result = await runWithMfa(async (grantToken) => {
        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({
            name: name.trim(),
            code: code.trim() || null,
            supplierType,
            status,
            region: region.trim() || null,
            websiteUrl: websiteUrl.trim() || null,
            paymentTerms: paymentTerms.trim() || null,
            notes: notes.trim() || null,
            ...(grantToken ? { stepUpToken: grantToken } : {}),
          }),
        });
        const data = await res.json().catch(() => ({})) as { error?: unknown; supplier?: { id?: string } };
        return { status: res.status, ok: res.ok, error: data.error, supplierId: data.supplier?.id };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return;
      }
      if (!result.response.ok) {
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '保存供应商失败' }));
        return;
      }
      if (!supplier?.id && result.response.supplierId) {
        await onCreated(result.response.supplierId, `已新增供应商「${name.trim()}」`);
        setSuccess('供应商已创建，可继续绑定品牌供货协议与联系人');
      } else {
        await onChanged(supplier?.id ? `已更新供应商「${name.trim()}」` : `已新增供应商「${name.trim()}」`);
        if (!supplier?.id) onClose();
        else setSuccess('供应商基础信息已保存');
      }
    } catch {
      setError('保存供应商时发生网络错误，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAgreement = async () => {
    if (!supplier?.id || !permissions.canWrite || agSaving || mfaPending) return;
    setError('');
    setSuccess('');
    const targetKeys = editingAgreementId
      ? (agBrandKey.trim() ? [agBrandKey.trim()] : [])
      : agBrandKeys.filter((k) => !boundBrandSet.has(k));
    if (targetKeys.length === 0) {
      setError('请至少选择一个未绑定的品牌或子品牌');
      return;
    }
    setAgSaving(true);
    try {
      const url = editingAgreementId
        ? `/api/admin/suppliers/${supplier.id}/agreements/${editingAgreementId}`
        : `/api/admin/suppliers/${supplier.id}/agreements`;
      const method = editingAgreementId ? 'PUT' : 'POST';

      const baseBody: Record<string, unknown> = {
        ...(editingAgreementId ? { brandKey: targetKeys[0] } : { brandKeys: targetKeys }),
        isPrimary: agIsPrimary,
        priorityOrder: agIsPrimary ? 1 : (Number.parseInt(agPriority, 10) || 2),
        status: agStatus,
        supplyScope: agScope,
        procurementMode: agProcurementMode,
        portalOrderUrl: agProcurementMode === 'portal_self_service' ? (agPortalOrderUrl.trim() || null) : null,
        scopeNote: agScope === 'partial' ? (agScopeNote.trim() || null) : null,
        catalogVersion: agCatalogVersion.trim() || null,
        catalogUrl: agCatalogUrl.trim() || null,
        validFrom: agValidFrom || null,
        validUntil: agValidUntil || null,
        leadTimeNote: agLeadTime.trim() || null,
      };
      if (permissions.canWriteCost) {
        baseBody.regularCostDiscountRate = agCostRate.trim() === '' ? null : Number.parseFloat(agCostRate);
        baseBody.costTaxBasis = agTaxBasis;
        baseBody.costVatRate = agTaxBasis === 'excluded' ? Number.parseFloat(agVatRate) : null;
      }

      const result = await runWithMfa(async (grantToken) => {
        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({
            ...baseBody,
            ...(grantToken ? { stepUpToken: grantToken } : {}),
          }),
        });
        const data = await res.json().catch(() => ({})) as {
          error?: unknown;
          createdCount?: number;
          skippedBrandKeys?: string[];
        };
        return {
          status: res.status,
          ok: res.ok,
          error: data.error,
          createdCount: data.createdCount,
          skippedBrandKeys: data.skippedBrandKeys,
        };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return;
      }
      if (!result.response.ok) {
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '保存供货协议失败' }));
        return;
      }
      const msg = editingAgreementId
        ? `已更新「${targetKeys[0]}」供货协议`
        : (() => {
          const createdCount = result.response.createdCount ?? targetKeys.length;
          const skippedCount = result.response.skippedBrandKeys?.length ?? 0;
          if (createdCount === 1 && skippedCount === 0) return `已保存「${targetKeys[0]}」供货协议`;
          return `已新增 ${createdCount} 个品牌/子品牌供货协议${skippedCount > 0 ? `（跳过 ${skippedCount} 个已绑定）` : ''}`;
        })();
      await onChanged(msg);
      setSuccess(msg);
      resetAgreementForm();
    } catch {
      setError('保存供货协议时发生网络错误');
    } finally {
      setAgSaving(false);
    }
  };

  const handleDeleteAgreement = async (agreement: SupplierAgreementView) => {
    if (!supplier?.id || !permissions.canWrite || mfaPending) return;
    setError('');
    setSuccess('');
    try {
      const result = await runWithMfa(async (grantToken) => {
        const res = await fetch(`/api/admin/suppliers/${supplier.id}/agreements/${agreement.id}`, {
          method: 'DELETE',
          headers: stepUpHeaders(grantToken),
        });
        const data = await res.json().catch(() => ({})) as { error?: unknown };
        return { status: res.status, ok: res.ok, error: data.error };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return;
      }
      if (!result.response.ok) {
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '移除供货协议失败' }));
        return;
      }
      await onChanged(`已移除「${agreement.brandKey}」供货协议`);
      if (editingAgreementId === agreement.id) resetAgreementForm();
    } catch {
      setError('移除供货协议时发生网络错误');
    }
  };

  const handleAddContact = async () => {
    if (!supplier?.id || !permissions.canWrite || ctSaving) return;
    setError('');
    setSuccess('');
    if (!ctName.trim() || (!ctEmail.trim() && !ctPhone.trim() && !ctQq.trim())) {
      setError('请填写联系人姓名，并至少填写邮箱、电话或 QQ 之一');
      return;
    }
    setCtSaving(true);
    try {
      const res = await fetch(`/api/admin/suppliers/${supplier.id}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactName: ctName.trim(),
          email: ctEmail.trim(),
          phone: ctPhone.trim(),
          qq: ctQq.trim(),
          enabled: true,
        }),
      });
      const data = await res.json().catch(() => ({})) as { error?: unknown };
      if (!res.ok) {
        setError(adminErrorMessage(data.error, { status: res.status, fallback: '添加联系人失败' }));
        return;
      }
      setCtName('');
      setCtEmail('');
      setCtPhone('');
      setCtQq('');
      await onChanged('已添加联系人并同步至商务信函与采购通讯录');
      setSuccess('已添加联系人并同步至商务信函与采购通讯录');
    } catch {
      setError('添加联系人时发生网络错误');
    } finally {
      setCtSaving(false);
    }
  };

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      title={isEditing ? `编辑供应商 · ${supplier?.name ?? ''}` : '新增供应商'}
      subtitle="统一维护供应商档案、品牌/子品牌供货协议与共享联系人。"
      width="2xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || agSaving || ctSaving || mfaPending}
            className={`${uiSurfaces.button} ${workbenchControl}`}
          >
            关闭
          </button>
          {permissions.canWrite && (
            <button
              type="button"
              onClick={() => void handleSaveSupplier()}
              disabled={saving || mfaPending}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? '保存中…' : isEditing ? '保存基础信息' : '创建供应商'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {error && (
          <div role="alert" className={uiSurfaces.statusError}>{error}</div>
        )}
        {success && (
          <div role="status" className={`flex items-center gap-2 ${uiSurfaces.statusSuccess}`}>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-name`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              供应商名称 <span className="text-[var(--brand-color-error-text)]">*</span>
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              value={name}
              disabled={!permissions.canWrite}
              onChange={(e) => setName(e.target.value)}
              placeholder="如：某某生物科技有限公司"
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-code`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              内部编码
            </label>
            <input
              id={`${formId}-code`}
              type="text"
              value={code}
              disabled={!permissions.canWrite}
              onChange={(e) => setCode(e.target.value)}
              placeholder="可选"
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-type`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              供应商类型
            </label>
            <select
              id={`${formId}-type`}
              value={supplierType}
              disabled={!permissions.canWrite}
              onChange={(e) => setSupplierType(e.target.value as SupplierView['supplierType'])}
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            >
              <option value="authorized_agent">授权代理</option>
              <option value="manufacturer">原厂</option>
              <option value="distributor">经销商</option>
              <option value="platform">科研平台</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-status`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              合作状态
            </label>
            <select
              id={`${formId}-status`}
              value={status}
              disabled={!permissions.canWrite}
              onChange={(e) => setStatus(e.target.value as SupplierView['status'])}
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            >
              <option value="active">启用</option>
              <option value="inactive">停用</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-region`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              所在地区
            </label>
            <input
              id={`${formId}-region`}
              type="text"
              value={region}
              disabled={!permissions.canWrite}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="如：上海 / 北京"
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-terms`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              默认账期 / 结算
            </label>
            <input
              id={`${formId}-terms`}
              type="text"
              value={paymentTerms}
              disabled={!permissions.canWrite}
              onChange={(e) => setPaymentTerms(e.target.value)}
              placeholder="如：月结 30 天 / 预付"
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`${formId}-web`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              官网链接（仅 http/https）
            </label>
            <input
              id={`${formId}-web`}
              type="url"
              value={websiteUrl}
              disabled={!permissions.canWrite}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://..."
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`${formId}-notes`} className={`mb-1 block text-xs font-medium ${uiSurfaces.titleText}`}>
              内部备注
            </label>
            <input
              id={`${formId}-notes`}
              type="text"
              value={notes}
              disabled={!permissions.canWrite}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="可选，如发货仓或对账备注"
              className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
        </div>

        {isEditing && supplier && (
          <>
            <section className={`space-y-3 rounded-[var(--brand-border-radius-lg)] border p-3.5 ${uiSurfaces.border}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>品牌 / 子品牌供货协议</h3>
                <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                  每品牌/子品牌最多 1 家优先供应商；含子品牌须按子品牌分别绑定
                </span>
              </div>

              {supplier.brandAgreements.length > 0 && (
                <div className="space-y-2">
                  {supplier.brandAgreements.map((ag) => (
                    <div
                      key={ag.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] p-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`font-medium ${uiSurfaces.titleText}`}>{ag.brandKey}</span>
                          {ag.isPrimary ? (
                            <span className={uiSurfaces.badgeSuccess}>优先</span>
                          ) : (
                            <span className={uiSurfaces.badge}>备选 #{ag.priorityOrder}</span>
                          )}
                          <span className={uiSurfaces.badgeInfo}>
                            {ag.supplyScope === 'full' ? '全线常规产品' : '部分品类'}
                          </span>
                          {ag.procurementMode && PROCUREMENT_MODE_BADGES[ag.procurementMode] && (
                            <span className={ag.procurementMode === 'portal_self_service' ? uiSurfaces.badgeSuccess : uiSurfaces.badge}>
                              {PROCUREMENT_MODE_BADGES[ag.procurementMode]}
                            </span>
                          )}
                          {ag.status === 'inactive' && <span className={uiSurfaces.badgeWarning}>已停用</span>}
                          {ag.needsSubBrandSplit && <span className={uiSurfaces.badgeError}>待拆分子品牌</span>}
                        </div>
                        <div className={`flex flex-wrap gap-3 tabular-nums ${uiSurfaces.textSecondary}`}>
                          {permissions.canReadCost && ag.regularCostDiscountRate != null && (
                            <span>
                              日常成本：{ag.regularCostDiscountRate}（{formatFoldLabel(ag.regularCostDiscountRate)}）
                              {ag.costTaxBasis === 'excluded' && ag.costVatRate != null ? ` · 未税+${Math.round(ag.costVatRate * 100)}%` : ' · 含税'}
                            </span>
                          )}
                          {ag.leadTimeNote && <span>货期：{ag.leadTimeNote}</span>}
                          {ag.catalogVersion && <span>版本：{ag.catalogVersion}</span>}
                          {ag.validUntil && <span>有效期至：{toDateInput(ag.validUntil)}</span>}
                          {ag.procurementMode === 'portal_self_service' && safePortalHref(ag.portalOrderUrl) && (
                            <a
                              href={safePortalHref(ag.portalOrderUrl)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex min-h-11 items-center gap-1 md:min-h-8 ${uiSurfaces.textInteractive}`}
                            >
                              直采商城 <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                        {ag.scopeNote && (
                          <p className={uiSurfaces.textSecondary}>范围说明：{ag.scopeNote}</p>
                        )}
                      </div>
                      {permissions.canWrite && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditAgreement(ag)}
                            className={`${uiSurfaces.button} ${workbenchControl} gap-1`}
                          >
                            <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                            编辑
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAgreement(ag)}
                            disabled={mfaPending}
                            className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                            aria-label={`移除协议 ${ag.brandKey}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {permissions.canWrite && (
                <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--brand-color-hairline)] pt-3 sm:grid-cols-2">
                  {editingAgreementId ? (
                    <div>
                      <label htmlFor={`${formId}-ag-brand`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        品牌 / 子品牌
                      </label>
                      <select
                        id={`${formId}-ag-brand`}
                        value={agBrandKey}
                        onChange={(e) => setAgBrandKey(e.target.value)}
                        className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      >
                        {availableBrands.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-2 sm:col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                          品牌 / 子品牌（可多选，按各子品牌独立建协议）
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                            已选 {agBrandKeys.length} 项
                          </span>
                          <button
                            type="button"
                            onClick={selectAllFilteredBrands}
                            className={`${uiSurfaces.button} min-h-8 px-2 py-1 text-xs`}
                          >
                            全选当前
                          </button>
                          {agBrandKeys.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setAgBrandKeys([])}
                              className={`${uiSurfaces.button} min-h-8 px-2 py-1 text-xs`}
                            >
                              清空已选
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        id={`${formId}-ag-brand-search`}
                        type="search"
                        value={agBrandFilter}
                        onChange={(e) => setAgBrandFilter(e.target.value)}
                        placeholder="筛选品牌或子品牌…"
                        aria-label="筛选品牌或子品牌"
                        className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      />

                      {agBrandKeys.length > 0 && (
                        <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
                          {agBrandKeys.map((key) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => toggleBrandKey(key)}
                              className={`inline-flex items-center gap-1 ${uiSurfaces.badgeInfo}`}
                              aria-label={`取消选择 ${key}`}
                            >
                              <span>{key}</span>
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      )}

                      <div
                        role="group"
                        aria-label="品牌 / 子品牌"
                        className={`max-h-56 space-y-2 overflow-y-auto rounded-[var(--brand-border-radius)] border p-2.5 ${uiSurfaces.border}`}
                      >
                        {brandGroups.length === 0 ? (
                          <p className={`py-3 text-center text-xs ${uiSurfaces.textSecondary}`}>没有匹配的品牌或子品牌</p>
                        ) : (
                          brandGroups.map((group) => {
                            if (group.isSubBrandGroup) {
                              const selectable = group.keys.filter((k) => !boundBrandSet.has(k));
                              const allSelected = selectable.length > 0 && selectable.every((k) => agBrandKeys.includes(k));
                              return (
                                <div key={group.parent} className="space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-hairline)] pb-1">
                                    <span className={`text-xs font-medium ${uiSurfaces.titleText}`}>
                                      {group.parent}（{group.keys.length}）
                                    </span>
                                    {selectable.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => toggleBrandGroup(group.keys)}
                                        className={`text-xs ${uiSurfaces.textInteractive} hover:underline`}
                                      >
                                        {allSelected ? `取消全选 ${group.parent}` : `全选 ${group.parent}`}
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                                    {group.keys.map((key) => {
                                      const bound = boundBrandSet.has(key);
                                      const checked = agBrandKeys.includes(key);
                                      return (
                                        <label
                                          key={key}
                                          className={`flex min-h-9 items-center gap-2 rounded-[var(--brand-border-radius)] px-2 py-1 text-xs ${
                                            bound ? 'opacity-60' : 'cursor-pointer hover:bg-[var(--brand-color-bg-subtle)]'
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            disabled={bound}
                                            onChange={() => toggleBrandKey(key)}
                                            aria-label={key}
                                          />
                                          <span className="min-w-0 flex-1 truncate">{key}</span>
                                          {bound && <span className={uiSurfaces.badge}>已绑定</span>}
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            }

                            const key = group.keys[0];
                            const bound = boundBrandSet.has(key);
                            const checked = agBrandKeys.includes(key);
                            return (
                              <label
                                key={key}
                                className={`flex min-h-9 items-center gap-2 rounded-[var(--brand-border-radius)] px-2 py-1 text-xs ${
                                  bound ? 'opacity-60' : 'cursor-pointer hover:bg-[var(--brand-color-bg-subtle)]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={bound}
                                  onChange={() => toggleBrandKey(key)}
                                  aria-label={key}
                                />
                                <span className="min-w-0 flex-1 truncate">{key}</span>
                                {bound && <span className={uiSurfaces.badge}>已绑定</span>}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="inline-flex min-h-[44px] items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={agIsPrimary}
                        onChange={(e) => setAgIsPrimary(e.target.checked)}
                      />
                      <span>设为优先供应商</span>
                    </label>
                    {!agIsPrimary && (
                      <input
                        type="number"
                        min={2}
                        max={99}
                        value={agPriority}
                        onChange={(e) => setAgPriority(e.target.value)}
                        aria-label="备选顺位"
                        className={`w-20 px-2 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    )}
                    <select
                      value={agStatus}
                      onChange={(e) => setAgStatus(e.target.value as 'active' | 'inactive')}
                      aria-label="协议状态"
                      className={`px-2 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    >
                      <option value="active">启用</option>
                      <option value="inactive">停用</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`${formId}-ag-scope`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      供货范围（默认关联全线商品库）
                    </label>
                    <select
                      id={`${formId}-ag-scope`}
                      value={agScope}
                      onChange={(e) => setAgScope(e.target.value as 'full' | 'partial')}
                      className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    >
                      <option value="full">全线常规产品（自动关联商品库）</option>
                      <option value="partial">部分品类 / 指定范围</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`${formId}-ag-mode`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      采购方式
                    </label>
                    <select
                      id={`${formId}-ag-mode`}
                      value={agProcurementMode}
                      onChange={(e) => setAgProcurementMode(e.target.value as 'quote_outreach' | 'protocol_stock_check' | 'portal_self_service')}
                      className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    >
                      <option value="quote_outreach">常规询价（QQ/邮件）</option>
                      <option value="protocol_stock_check">协议核货（仅问库存与交期）</option>
                      <option value="portal_self_service">官网账号直采（免询价）</option>
                    </select>
                  </div>
                  {agProcurementMode === 'portal_self_service' && (
                    <div>
                      <label htmlFor={`${formId}-ag-portal-url`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        直采商城网址（HTTPS）
                      </label>
                      <input
                        id={`${formId}-ag-portal-url`}
                        type="url"
                        value={agPortalOrderUrl}
                        onChange={(e) => setAgPortalOrderUrl(e.target.value)}
                        placeholder="https://mall.labgic-ljk.com"
                        className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      />
                      <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
                        仅填商城入口，账号在本机采购浏览器登录，不入库。
                      </p>
                    </div>
                  )}
                  <div>
                    <label htmlFor={`${formId}-ag-lead`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      常规货期
                    </label>
                    <input
                      id={`${formId}-ag-lead`}
                      type="text"
                      value={agLeadTime}
                      onChange={(e) => setAgLeadTime(e.target.value)}
                      placeholder="如：现货 1-2 天 / 期货 2-3 周"
                      className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    />
                  </div>
                  {agScope === 'partial' && (
                    <div className="sm:col-span-2">
                      <label htmlFor={`${formId}-ag-scopenote`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        部分代理范围 / 排除说明
                      </label>
                      <input
                        id={`${formId}-ag-scopenote`}
                        type="text"
                        value={agScopeNote}
                        onChange={(e) => setAgScopeNote(e.target.value)}
                        placeholder="如：仅耗材线，不含危化品与定制抗体"
                        className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    </div>
                  )}
                  {permissions.canWriteCost && (
                    <>
                      <div>
                        <label htmlFor={`${formId}-ag-cost`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                          日常协议成本折扣（需 MFA）
                        </label>
                        <input
                          id={`${formId}-ag-cost`}
                          type="number"
                          min="0.01"
                          max="2"
                          step="0.01"
                          value={agCostRate}
                          onChange={(e) => setAgCostRate(e.target.value)}
                          placeholder="如 0.52（留空回退商品日常核算）"
                          className={`w-full px-2.5 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                        />
                      </div>
                      <div className="flex items-end gap-2">
                        <select
                          value={agTaxBasis}
                          onChange={(e) => setAgTaxBasis(e.target.value as 'included' | 'excluded')}
                          aria-label="税基"
                          className={`flex-1 px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                        >
                          <option value="included">含税</option>
                          <option value="excluded">未税</option>
                        </select>
                        {agTaxBasis === 'excluded' && (
                          <input
                            type="number"
                            min="0"
                            max="1"
                            step="0.01"
                            value={agVatRate}
                            onChange={(e) => setAgVatRate(e.target.value)}
                            aria-label="税率"
                            placeholder="0.13"
                            className={`w-24 px-2.5 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                          />
                        )}
                      </div>
                    </>
                  )}
                  <div>
                    <label htmlFor={`${formId}-ag-ver`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      协议 / 价目表版本备注
                    </label>
                    <input
                      id={`${formId}-ag-ver`}
                      type="text"
                      value={agCatalogVersion}
                      onChange={(e) => setAgCatalogVersion(e.target.value)}
                      placeholder="可选，如：2026 年度协议"
                      className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formId}-ag-url`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      协议参考链接（可选）
                    </label>
                    <input
                      id={`${formId}-ag-url`}
                      type="url"
                      value={agCatalogUrl}
                      onChange={(e) => setAgCatalogUrl(e.target.value)}
                      placeholder="https://..."
                      className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formId}-ag-from`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      生效日期
                    </label>
                    <input
                      id={`${formId}-ag-from`}
                      type="date"
                      value={agValidFrom}
                      onChange={(e) => setAgValidFrom(e.target.value)}
                      className={`w-full px-2.5 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formId}-ag-until`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                      失效日期
                    </label>
                    <input
                      id={`${formId}-ag-until`}
                      type="date"
                      value={agValidUntil}
                      onChange={(e) => setAgValidUntil(e.target.value)}
                      className={`w-full px-2.5 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveAgreement()}
                      disabled={agSaving || mfaPending}
                      className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {agSaving
                        ? '保存中…'
                        : editingAgreementId
                          ? '更新品牌协议'
                          : agBrandKeys.length > 1
                            ? `批量添加 ${agBrandKeys.length} 个品牌协议`
                            : '添加品牌协议'}
                    </button>
                    {editingAgreementId && (
                      <button
                        type="button"
                        onClick={resetAgreementForm}
                        className={`${uiSurfaces.button} ${workbenchControl}`}
                      >
                        取消编辑
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className={`space-y-3 rounded-[var(--brand-border-radius-lg)] border p-3.5 ${uiSurfaces.border}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>共享联系人（与商务信函 / 自动采购共用）</h3>
                <span className={`text-xs ${uiSurfaces.textSecondary}`}>已绑定 {supplier.contacts.length} 位</span>
              </div>

              {supplier.contacts.length > 0 && (
                <div className="space-y-1.5 text-xs">
                  {supplier.contacts.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-medium ${uiSurfaces.titleText}`}>{c.contactName}</span>
                        {c.email && <span className={uiSurfaces.textSecondary}>{c.email}</span>}
                        {c.phone && <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>{c.phone}</span>}
                        {c.qq && <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>QQ {c.qq}</span>}
                        {!c.enabled && <span className={uiSurfaces.badgeWarning}>未启用</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {permissions.canWrite && (
                <div className="space-y-2.5 border-t border-[var(--brand-color-hairline)] pt-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor={`${formId}-ct-name`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        联系人姓名 <span className="text-[var(--brand-color-error-text)]">*</span>
                      </label>
                      <input
                        id={`${formId}-ct-name`}
                        type="text"
                        value={ctName}
                        onChange={(e) => setCtName(e.target.value)}
                        placeholder="如：张经理"
                        aria-label="联系人姓名"
                        className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${formId}-ct-email`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        邮箱
                      </label>
                      <input
                        id={`${formId}-ct-email`}
                        type="email"
                        value={ctEmail}
                        onChange={(e) => setCtEmail(e.target.value)}
                        placeholder="name@company.com"
                        aria-label="联系人邮箱"
                        className={`w-full px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${formId}-ct-phone`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        电话
                      </label>
                      <input
                        id={`${formId}-ct-phone`}
                        type="text"
                        value={ctPhone}
                        onChange={(e) => setCtPhone(e.target.value)}
                        placeholder="手机号或座机"
                        aria-label="联系人电话"
                        className={`w-full px-2.5 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${formId}-ct-qq`} className={`mb-1 block text-xs ${uiSurfaces.textSecondary}`}>
                        QQ
                      </label>
                      <input
                        id={`${formId}-ct-qq`}
                        type="text"
                        value={ctQq}
                        onChange={(e) => setCtQq(e.target.value)}
                        placeholder="可选，填写 QQ 号"
                        aria-label="联系人QQ"
                        className={`w-full px-2.5 py-1.5 text-xs tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleAddContact()}
                      disabled={ctSaving}
                      className={`${uiSurfaces.button} ${workbenchControl} gap-1.5`}
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      添加联系人
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AdminDrawer>
  );
}

export default function SupplierManager() {
  const searchParams = useSearchParams();
  const initialBrand = searchParams.get('brand') ?? '';
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const [viewMode, setViewMode] = useState<'brand' | 'supplier'>(initialBrand ? 'brand' : 'supplier');
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [unlinkedContacts, setUnlinkedContacts] = useState<SupplierContactView[]>([]);
  const [availableBrands, setAvailableBrands] = useState<string[]>([]);
  const [stats, setStats] = useState<SupplierStats>({
    totalSuppliers: 0, activeSuppliers: 0, coveredBrandCount: 0, primaryBrandCount: 0, unlinkedContactCount: 0,
  });
  const [permissions, setPermissions] = useState<SupplierPermissions>({
    canReadCost: false, canWrite: false, canWriteCost: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [search, setSearch] = useState(initialBrand);
  const [preferredBrand, setPreferredBrand] = useState(initialBrand);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupplierView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [claimTargets, setClaimTargets] = useState<Record<string, string>>({});

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/suppliers', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setError(adminErrorMessage(data?.error, { status: res.status, fallback: '供应链数据加载失败' }));
        return;
      }
      setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);
      setUnlinkedContacts(Array.isArray(data.unlinkedContacts) ? data.unlinkedContacts : []);
      setAvailableBrands(Array.isArray(data.availableBrands) ? data.availableBrands : []);
      if (data.stats) setStats(data.stats);
      if (data.permissions) setPermissions(data.permissions);
    } catch {
      setError('供应链数据加载失败，请检查网络后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/suppliers', { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok || !data) {
          setError(adminErrorMessage(data?.error, { status: res.status, fallback: '供应链数据加载失败' }));
          return;
        }
        setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);
        setUnlinkedContacts(Array.isArray(data.unlinkedContacts) ? data.unlinkedContacts : []);
        setAvailableBrands(Array.isArray(data.availableBrands) ? data.availableBrands : []);
        if (data.stats) setStats(data.stats);
        if (data.permissions) setPermissions(data.permissions);
      })
      .catch(() => {
        if (active) setError('供应链数据加载失败，请检查网络后重试');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const editingSupplier = useMemo(
    () => (editingSupplierId ? suppliers.find((s) => s.id === editingSupplierId) ?? null : null),
    [suppliers, editingSupplierId],
  );

  const handleChanged = async (msg: string) => {
    setSavedMsg(msg);
    setError('');
    await loadSuppliers();
  };

  const handleCreated = async (supplierId: string, msg: string) => {
    setEditingSupplierId(supplierId);
    await handleChanged(msg);
  };

  const resolvedDefaultBrandKey = useMemo(() => {
    const candidate = search.trim() || preferredBrand.trim();
    if (!candidate) return undefined;
    const hit = availableBrands.find((b) => b.toLowerCase() === candidate.toLowerCase());
    return hit ?? undefined;
  }, [search, preferredBrand, availableBrands]);

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/suppliers/${encodeURIComponent(deleteTarget.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({})) as { error?: unknown };
      if (!res.ok) {
        setError(adminErrorMessage(data.error, { status: res.status, fallback: '删除供应商失败' }));
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      await handleChanged(`已删除供应商「${deleteTarget.name}」`);
    } catch {
      setError('删除供应商时发生网络错误');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleClaimContact = async (contact: SupplierContactView) => {
    const targetSupplierId = claimTargets[contact.id] || suppliers[0]?.id;
    if (!targetSupplierId) return;
    setError('');
    try {
      const res = await fetch(`/api/admin/suppliers/${encodeURIComponent(targetSupplierId)}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim', contactId: contact.id }),
      });
      const data = await res.json().catch(() => ({})) as { error?: unknown };
      if (!res.ok) {
        setError(adminErrorMessage(data.error, { status: res.status, fallback: '归档联系人失败' }));
        return;
      }
      await handleChanged(`已将联系人「${contact.contactName}」归档至供应商`);
    } catch {
      setError('归档联系人时发生网络错误');
    }
  };

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) => (
      s.name.toLowerCase().includes(q)
      || (s.region ?? '').toLowerCase().includes(q)
      || s.brandAgreements.some((a) => a.brandKey.toLowerCase().includes(q))
      || s.contacts.some((c) => c.contactName.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
    ));
  }, [suppliers, search]);

  const brandRows = useMemo(() => {
    const map = new Map<string, Array<{ supplier: SupplierView; agreement: SupplierAgreementView }>>();
    for (const s of suppliers) {
      for (const a of s.brandAgreements) {
        const list = map.get(a.brandKey) ?? [];
        list.push({ supplier: s, agreement: a });
        map.set(a.brandKey, list);
      }
    }
    const q = search.trim().toLowerCase();
    return [...map.entries()]
      .filter(([brandKey, rows]) => {
        if (!q) return true;
        return brandKey.toLowerCase().includes(q) || rows.some((r) => r.supplier.name.toLowerCase().includes(q));
      })
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([brandKey, rows]) => ({
        brandKey,
        rows: rows.sort((x, y) => {
          if (x.agreement.isPrimary !== y.agreement.isPrimary) return x.agreement.isPrimary ? -1 : 1;
          return x.agreement.priorityOrder - y.agreement.priorityOrder;
        }),
      }));
  }, [suppliers, search]);

  const statCards: AdminStatCard[] = [
    { id: 'total', label: '启用供应商', value: stats.activeSuppliers, active: false },
    { id: 'brands', label: '已覆盖品牌', value: stats.coveredBrandCount, active: false, tone: 'info' },
    { id: 'primary', label: '已设优先供货', value: stats.primaryBrandCount, active: false, tone: 'success' },
    { id: 'unlinked', label: '待归档联系人', value: stats.unlinkedContactCount, active: false, tone: stats.unlinkedContactCount > 0 ? 'warning' : undefined },
  ];

  return (
    <>
      {mfaDialog}
      <div className="space-y-4">
        <AdminStatCards
          cards={statCards}
          label="供应链统计"
          onSelect={(id) => {
            if (id === 'brands' || id === 'primary') setViewMode('brand');
            else if (id === 'total') setViewMode('supplier');
          }}
        />

        <AdminFilterBar
          value={search}
          onSearch={setSearch}
          searchLabel="搜索供应商或品牌"
          placeholder="搜索供应商名称、品牌/子品牌、联系人"
          onReset={search ? () => setSearch('') : undefined}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'supplier' ? 'brand' : 'supplier')}
              className={`${uiSurfaces.button} ${workbenchControl}`}
            >
              {viewMode === 'supplier' ? '切换按品牌查看' : '切换按供应商查看'}
            </button>
            {permissions.canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditingSupplierId(null);
                  setDrawerOpen(true);
                }}
                className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                新增供应商
              </button>
            )}
          </div>
        </AdminFilterBar>

        {savedMsg && (
          <div role="status" className={`flex items-center gap-2 ${uiSurfaces.statusSuccess}`}>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{savedMsg}</span>
          </div>
        )}
        {error && <div role="alert" className={uiSurfaces.statusError}>{error}</div>}

        {unlinkedContacts.length > 0 && permissions.canWrite && suppliers.length > 0 && (
          <section className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
            <div className="mb-2 flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[var(--brand-color-primary)]" aria-hidden="true" />
              <h2 className={`text-sm font-medium ${uiSurfaces.titleText}`}>
                待归档联系人（来自商务信函或自动寻源）
              </h2>
            </div>
            <div className="space-y-2 text-xs">
              {unlinkedContacts.slice(0, 10).map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`font-medium ${uiSurfaces.titleText}`}>{c.companyName}</span>
                    <span className={uiSurfaces.textSecondary}>{c.contactName}</span>
                    {c.email && <span className={uiSurfaces.textSecondary}>{c.email}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`选择归档供应商 ${c.contactName}`}
                      value={claimTargets[c.id] ?? suppliers[0]?.id ?? ''}
                      onChange={(e) => setClaimTargets((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      className={`px-2 py-1 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleClaimContact(c)}
                      className={`${uiSurfaces.button} ${workbenchControl}`}
                    >
                      一键归档
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
          <div className="mb-3 flex items-center gap-2.5">
            <span className={uiSurfaces.iconTile}>
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>
                {viewMode === 'brand' ? '按品牌 / 子品牌查看供货链' : '供应商档案库'}
              </h2>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                共 {suppliers.length} 家供应商，{stats.coveredBrandCount} 个已配置品牌/子品牌
              </p>
            </div>
          </div>

          {loading ? (
            <div className={`flex items-center justify-center gap-2 py-10 text-sm ${uiSurfaces.textSecondary}`}>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              正在读取供应链数据…
            </div>
          ) : viewMode === 'brand' ? (
            brandRows.length === 0 ? (
              search.trim() ? (
                <div className={`space-y-3 py-8 text-center text-sm ${uiSurfaces.textSecondary}`}>
                  <p>品牌「<span className={`font-medium ${uiSurfaces.titleText}`}>{search.trim()}</span>」暂未配置供应商协议。</p>
                  {permissions.canWrite && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {suppliers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreferredBrand(search.trim());
                            setSearch('');
                            setViewMode('supplier');
                          }}
                          className={`${uiSurfaces.button} ${workbenchControl}`}
                        >
                          去供应商列表绑定
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPreferredBrand(search.trim());
                          setEditingSupplierId(null);
                          setDrawerOpen(true);
                        }}
                        className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        新增供应商并绑定
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className={`py-8 text-center text-sm ${uiSurfaces.textSecondary}`}>暂无品牌供货协议记录。</div>
              )
            ) : (
              <div className="space-y-3">
                {brandRows.map(({ brandKey, rows }) => (
                  <div key={brandKey} className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] p-3.5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-sm font-medium ${uiSurfaces.titleText}`}>{brandKey}</span>
                      <Link
                        href={`/admin/products?search=${encodeURIComponent(brandKey.split(' > ')[0])}`}
                        className={`inline-flex items-center gap-1 text-xs ${uiSurfaces.textInteractive}`}
                      >
                        查看商品库 <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </div>
                    <div className="space-y-1.5 text-xs">
                      {rows.map(({ supplier, agreement }) => (
                        <div key={agreement.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {agreement.isPrimary ? (
                              <span className={`inline-flex items-center gap-1 ${uiSurfaces.badgeSuccess}`}>
                                <Star className="h-3 w-3" aria-hidden="true" /> 优先
                              </span>
                            ) : (
                              <span className={uiSurfaces.badge}>备选 #{agreement.priorityOrder}</span>
                            )}
                            <span className={`font-medium ${uiSurfaces.titleText}`}>{supplier.name}</span>
                            <span className={uiSurfaces.badgeInfo}>
                              {agreement.supplyScope === 'full' ? '全线常规产品' : '部分品类'}
                            </span>
                            {agreement.procurementMode && PROCUREMENT_MODE_BADGES[agreement.procurementMode] && (
                              <span className={agreement.procurementMode === 'portal_self_service' ? uiSurfaces.badgeSuccess : uiSurfaces.badge}>
                                {PROCUREMENT_MODE_BADGES[agreement.procurementMode]}
                              </span>
                            )}
                            {agreement.procurementMode === 'portal_self_service' && safePortalHref(agreement.portalOrderUrl) && (
                              <a
                                href={safePortalHref(agreement.portalOrderUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex min-h-11 items-center gap-1 md:min-h-8 ${uiSurfaces.textInteractive}`}
                              >
                                直采商城 <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                            {permissions.canReadCost && agreement.regularCostDiscountRate != null && (
                              <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>
                                日常成本 {agreement.regularCostDiscountRate}（{formatFoldLabel(agreement.regularCostDiscountRate)}）
                              </span>
                            )}
                            {agreement.leadTimeNote && <span className={uiSurfaces.textSecondary}>{agreement.leadTimeNote}</span>}
                          </div>
                          {permissions.canWrite && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSupplierId(supplier.id);
                                setDrawerOpen(true);
                              }}
                              className={`${uiSurfaces.button} ${workbenchControl}`}
                            >
                              管理
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : filteredSuppliers.length === 0 ? (
            <div className={`py-8 text-center text-sm ${uiSurfaces.textSecondary}`}>
              {suppliers.length === 0 ? '暂无供应商档案，点击「新增供应商」创建。' : '没有符合条件的供应商。'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredSuppliers.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`truncate text-sm font-medium ${uiSurfaces.titleText}`}>{s.name}</span>
                      <span className={uiSurfaces.badgeInfo}>{TYPE_LABELS[s.supplierType] ?? s.supplierType}</span>
                      {s.status === 'inactive' && <span className={uiSurfaces.badgeWarning}>已停用</span>}
                      {s.region && <span className={`text-xs ${uiSurfaces.textSecondary}`}>{s.region}</span>}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {s.brandAgreements.map((a) => (
                        <span key={a.id} className={a.isPrimary ? uiSurfaces.badgeSuccess : uiSurfaces.badge}>
                          {a.brandKey}{a.isPrimary ? '（优先）' : ''}
                        </span>
                      ))}
                      {s.brandAgreements.length === 0 && (
                        <span className={uiSurfaces.textSecondary}>暂未绑定品牌协议</span>
                      )}
                    </div>
                    <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                      共享联系人 {s.contacts.length} 位{s.paymentTerms ? ` · 结算：${s.paymentTerms}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSupplierId(s.id);
                        setDrawerOpen(true);
                      }}
                      className={`${uiSurfaces.button} ${workbenchControl} gap-1.5`}
                    >
                      <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {permissions.canWrite ? '管理' : '查看'}
                    </button>
                    {permissions.canWrite && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                        aria-label={`删除供应商 ${s.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <SupplierEditDrawer
        key={`${drawerOpen ? 'open' : 'closed'}-${editingSupplierId ?? 'new'}-${availableBrands.length}-${resolvedDefaultBrandKey ?? ''}`}
        open={drawerOpen}
        supplier={editingSupplier}
        availableBrands={availableBrands}
        defaultBrandKey={resolvedDefaultBrandKey}
        permissions={permissions}
        onClose={() => {
          setDrawerOpen(false);
          setEditingSupplierId(null);
        }}
        onChanged={handleChanged}
        onCreated={handleCreated}
        runWithMfa={runWithMfa}
        mfaPending={mfaPending}
      />

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="确定删除供应商？"
        description={deleteTarget ? `即将删除「${deleteTarget.name}」。如存在绑定品牌协议请先停用或移除协议。` : undefined}
        confirmLabel="确认删除"
        tone="danger"
        loading={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
