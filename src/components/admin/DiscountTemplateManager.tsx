'use client';

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Edit2, Loader2, Plus, Save, Tag, Trash2 } from 'lucide-react';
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
import {
  formatFoldLabel,
  stepUpHeaders,
  usePricingPermissions,
} from '@/components/admin/discounts/usePricingPermissions';
import { HoldToConfirm } from '@/components/ui/HoldToConfirm';
import {
  alignBrandDiscounts,
  brandMatchKey,
  parseBrandDiscountsJson,
} from '@/lib/discount-brand-catalog';
import {
  findBelowCostDiscounts,
  findParentBrandsWithSubBrands,
  lookupBrandCostSummary,
  type BrandCostDiscountSummary,
} from '@/lib/discount-brand-cost';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface DiscountTemplate {
  id?: string;
  name: string;
  discountRate: number | string | null;
  brandDiscounts: string;
  description: string | null;
}

type StatFilter = 'all' | 'withBrands' | 'unifiedOnly';

const SUB_BRAND_SEPARATOR = ' > ';

function formatCostRate(rate: number): string {
  return String(Math.round(rate * 10000) / 10000);
}

function formatCostDiscountText(summary: BrandCostDiscountSummary | null): string {
  if (!summary) return '—';
  return `${formatCostRate(summary.regularCostRate)}（${formatFoldLabel(summary.regularCostRate)}）`;
}

function formatCostDiscountTitle(summary: BrandCostDiscountSummary | null): string | undefined {
  if (!summary) return undefined;
  if (summary.source === 'agreement') {
    const parts = [summary.supplierName ? `优先供应商：${summary.supplierName}` : '来源：供应商协议'];
    if (summary.catalogVersion) parts.push(`版本：${summary.catalogVersion}`);
    if (summary.validUntil) parts.push(`有效期至：${summary.validUntil.slice(0, 10)}`);
    return parts.join(' · ');
  }
  const rangeText = Math.abs(summary.maxCostRate - summary.minCostRate) < 0.001
    ? `${formatCostRate(summary.regularCostRate)}`
    : `${formatCostRate(summary.minCostRate)}–${formatCostRate(summary.maxCostRate)}`;
  return `基于 ${summary.pricedSkuCount} 个非促销商品按目录价核算（区间 ${rangeText}）`;
}

function groupCatalogBrandKeys(catalogBrands: string[]): string[] {
  const parents = findParentBrandsWithSubBrands(catalogBrands);
  const childSet = new Set<string>();
  for (const children of parents.values()) {
    for (const child of children) childSet.add(child);
  }
  const ordered: string[] = [];
  const emitted = new Set<string>();
  for (const key of catalogBrands) {
    if (childSet.has(key) || emitted.has(key)) continue;
    ordered.push(key);
    emitted.add(key);
    const children = parents.get(key);
    if (children) {
      for (const child of children) {
        if (!emitted.has(child)) {
          ordered.push(child);
          emitted.add(child);
        }
      }
    }
  }
  for (const key of catalogBrands) {
    if (!emitted.has(key)) ordered.push(key);
  }
  return ordered;
}

function buildBrandMap(
  fields: { brand: string; value: string }[],
  parentMatchKeys: Set<string>,
): Record<string, number> {
  const obj: Record<string, number> = {};
  for (const field of fields) {
    if (!field.brand.includes(SUB_BRAND_SEPARATOR) && parentMatchKeys.has(brandMatchKey(field.brand))) {
      continue;
    }
    if (field.value.trim() !== '') {
      const value = Number.parseFloat(field.value);
      if (Number.isFinite(value) && value > 0 && value <= 2) {
        obj[field.brand] = value;
      }
    }
  }
  return obj;
}

function buildBrandJson(
  fields: { brand: string; value: string }[],
  parentMatchKeys: Set<string>,
): string {
  const obj = buildBrandMap(fields, parentMatchKeys);
  return Object.keys(obj).length > 0 ? JSON.stringify(obj) : '';
}

function parseBrandDiscounts(
  json: string,
  catalogBrands: string[],
): { brand: string; value: string }[] {
  const parsed = parseBrandDiscountsJson(json) ?? {};
  const { aligned } = alignBrandDiscounts(parsed, catalogBrands);
  return groupCatalogBrandKeys(catalogBrands).map((brand) => ({
    brand,
    value: aligned[brand] != null ? String(aligned[brand]) : '',
  }));
}

function parseRateText(raw: number | string | null | undefined): string {
  if (raw === '' || raw === null || raw === undefined) return '';
  const num = typeof raw === 'number' ? raw : Number.parseFloat(raw);
  return Number.isFinite(num) ? String(num) : '';
}

function brandDiscountCount(json: string, catalogBrands: string[] = []): number {
  const parsed = parseBrandDiscountsJson(json);
  if (!parsed) return 0;
  if (catalogBrands.length > 0) {
    return Object.keys(alignBrandDiscounts(parsed, catalogBrands).aligned).length;
  }
  return Object.keys(parsed).length;
}

function TemplateEditDrawer({
  open,
  template,
  catalogBrands,
  brandCostDiscounts,
  brandsLoading,
  canWrite,
  onSaved,
  onClose,
  runWithMfa,
  mfaPending,
}: {
  open: boolean;
  template?: DiscountTemplate;
  catalogBrands: string[];
  brandCostDiscounts: Record<string, BrandCostDiscountSummary>;
  brandsLoading: boolean;
  canWrite: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
  runWithMfa: ReturnType<typeof useAdminMfaAction>['runWithMfa'];
  mfaPending: boolean;
}) {
  const formId = useId();
  const parentBrandsMap = useMemo(() => findParentBrandsWithSubBrands(catalogBrands), [catalogBrands]);
  const parentMatchKeys = useMemo(
    () => new Set([...parentBrandsMap.keys()].map(brandMatchKey)),
    [parentBrandsMap],
  );
  const [name, setName] = useState(template?.name ?? '');
  const [discountRate, setDiscountRate] = useState(parseRateText(template?.discountRate));
  const [brandFields, setBrandFields] = useState<{ brand: string; value: string }[]>(() =>
    brandsLoading || catalogBrands.length === 0 ? [] : parseBrandDiscounts(template?.brandDiscounts ?? '', catalogBrands),
  );
  const [initialBrandsJson, setInitialBrandsJson] = useState('');
  const [legacyParentKeys, setLegacyParentKeys] = useState<string[]>([]);
  const [description, setDescription] = useState(template?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [authenticatorHref, setAuthenticatorHref] = useState<string | null>(null);

  useEffect(() => {
    setName(template?.name ?? '');
    setDiscountRate(parseRateText(template?.discountRate));
    setDescription(template?.description ?? '');
    setError('');
    setAuthenticatorHref(null);
  }, [template]);

  useEffect(() => {
    if (brandsLoading || catalogBrands.length === 0) return;
    const rawParsed = parseBrandDiscountsJson(template?.brandDiscounts ?? '') ?? {};
    const { aligned } = alignBrandDiscounts(rawParsed, catalogBrands);
    const legacy = Object.keys(aligned).filter(
      (k) => !k.includes(SUB_BRAND_SEPARATOR) && parentMatchKeys.has(brandMatchKey(k)),
    );
    setLegacyParentKeys(legacy);
    const parsed = parseBrandDiscounts(template?.brandDiscounts ?? '', catalogBrands);
    setBrandFields(parsed);
    setInitialBrandsJson(buildBrandJson(parsed, parentMatchKeys));
  }, [brandsLoading, catalogBrands, parentMatchKeys, template?.brandDiscounts]);

  const brandMap = useMemo(() => buildBrandMap(brandFields, parentMatchKeys), [brandFields, parentMatchKeys]);
  const brandDiscounts = useMemo(
    () => (Object.keys(brandMap).length > 0 ? JSON.stringify(brandMap) : ''),
    [brandMap],
  );
  const effectiveUnifiedRate = useMemo(() => {
    if (discountRate.trim() === '') return 1.0;
    const value = Number.parseFloat(discountRate);
    return Number.isFinite(value) && value > 0 && value <= 2 ? value : null;
  }, [discountRate]);

  const belowCostViolations = useMemo(() => {
    if (brandsLoading || catalogBrands.length === 0) return [];
    return findBelowCostDiscounts({
      brandDiscounts: brandMap,
      unifiedDiscountRate: effectiveUnifiedRate,
      catalogBrands,
      costMap: brandCostDiscounts,
    });
  }, [brandsLoading, catalogBrands, brandMap, effectiveUnifiedRate, brandCostDiscounts]);

  const brandViolationByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of belowCostViolations) {
      if (v.source === 'brand') map.set(brandMatchKey(v.brand), v.floorRate);
    }
    return map;
  }, [belowCostViolations]);

  const unifiedViolations = useMemo(
    () => belowCostViolations.filter((v) => v.source === 'unified'),
    [belowCostViolations],
  );
  const hasBelowCostRisk = belowCostViolations.length > 0;

  const dirty = (
    name !== (template?.name ?? '')
    || discountRate !== parseRateText(template?.discountRate)
    || description !== (template?.description ?? '')
    || legacyParentKeys.length > 0
    || (initialBrandsJson !== '' && brandDiscounts !== initialBrandsJson)
    || (initialBrandsJson === '' && brandDiscounts !== '')
  );

  const handleSave = async (options?: { confirmBelowCost?: boolean }) => {
    if (!canWrite || saving || mfaPending) return;
    setError('');
    setAuthenticatorHref(null);
    if (!name.trim()) {
      setError('模板名称不能为空');
      return;
    }
    let parsedRate: number | null = null;
    if (discountRate.trim() !== '') {
      const value = Number.parseFloat(discountRate);
      if (!Number.isFinite(value) || value <= 0 || value > 2) {
        setError('统一折扣率必须大于 0 且不超过 2（如 0.85 表示 85 折）');
        return;
      }
      parsedRate = value;
    }
    for (const field of brandFields) {
      if (!field.brand.includes(SUB_BRAND_SEPARATOR) && parentMatchKeys.has(brandMatchKey(field.brand))) continue;
      if (field.value.trim() === '') continue;
      const v = Number.parseFloat(field.value);
      if (!Number.isFinite(v) || v <= 0 || v > 2) {
        setError(`品牌「${field.brand}」折扣率必须在 0 到 2 之间`);
        return;
      }
    }

    setSaving(true);
    try {
      const url = template?.id ? `/api/admin/discount-templates/${template.id}` : '/api/admin/discount-templates';
      const method = template?.id ? 'PUT' : 'POST';
      const result = await runWithMfa(async (grantToken) => {
        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({
            id: template?.id,
            name: name.trim(),
            discountRate: parsedRate,
            brandDiscounts: brandDiscounts || null,
            description: description.trim(),
            ...(options?.confirmBelowCost ? { confirmBelowCost: true } : {}),
            ...(grantToken ? { stepUpToken: grantToken } : {}),
          }),
        });
        const data = await res.json().catch(() => ({})) as { error?: unknown; unmappedBrands?: string[] };
        return { status: res.status, ok: res.ok, error: data.error, data };
      });

      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        setAuthenticatorHref(result.href);
        return;
      }
      const { response } = result;
      if (!response.ok) {
        setError(adminErrorMessage(response.error, { status: response.status, fallback: '保存折扣模板失败' }));
        return;
      }
      const unmapped = Array.isArray(response.data.unmappedBrands) ? response.data.unmappedBrands : [];
      const savedText = template?.id ? `已更新模板「${name.trim()}」` : `已创建模板「${name.trim()}」`;
      onSaved(unmapped.length > 0 ? `${savedText}；未对齐品牌已忽略：${unmapped.join('、')}` : savedText);
      onClose();
    } catch {
      setError('保存时发生网络错误，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      title={template?.id ? '编辑折扣模板' : '新建折扣模板'}
      subtitle="配置客户默认统一折扣率以及按品牌覆盖的差异化折扣率。"
      width="xl"
      dirty={dirty && !saving}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || mfaPending}
            className={`${uiSurfaces.button} ${workbenchControl}`}
          >
            取消
          </button>
          {hasBelowCostRisk ? (
            <HoldToConfirm
              durationMs={1200}
              disabled={!canWrite || saving || mfaPending || brandsLoading}
              onConfirm={() => void handleSave({ confirmBelowCost: true })}
              className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger} inline-flex items-center justify-center gap-1.5`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Save className="h-4 w-4" aria-hidden="true" />
                {saving ? '保存中…' : '长按保存（低于成本）'}
              </span>
            </HoldToConfirm>
          ) : (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!canWrite || saving || mfaPending || brandsLoading}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? '保存中…' : '保存模板'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className={uiSurfaces.statusError}>
            <span>{error}</span>
            {authenticatorHref && (
              <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                前往绑定验证器
              </Link>
            )}
          </div>
        )}

        {hasBelowCostRisk && (
          <div role="alert" className={uiSurfaces.statusError}>
            当前有 {belowCostViolations.length} 项折扣低于成本折扣下限，为防止误操作，需长按右下角「长按保存（低于成本）」按钮确认保存。
          </div>
        )}

        {legacyParentKeys.length > 0 && (
          <div role="status" className={uiSurfaces.statusInfo}>
            原模板包含含子品牌的父品牌统一折扣（{legacyParentKeys.join('、')}），保存时将自动移除，请为各子品牌分别设置折扣。
          </div>
        )}

        <div>
          <label htmlFor={`${formId}-name`} className={`mb-1.5 block text-sm font-medium ${uiSurfaces.titleText}`}>
            模板名称 <span className="text-[var(--brand-color-error-text)]">*</span>
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            value={name}
            disabled={!canWrite || saving}
            onChange={(e) => setName(e.target.value)}
            placeholder="如：VIP客户、常规客户、重点实验室"
            className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
          />
        </div>

        <div>
          <label htmlFor={`${formId}-rate`} className={`mb-1.5 block text-sm font-medium ${uiSurfaces.titleText}`}>
            统一折扣率
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id={`${formId}-rate`}
              type="number"
              min="0.01"
              max="2"
              step="0.01"
              value={discountRate}
              disabled={!canWrite || saving}
              onChange={(e) => setDiscountRate(e.target.value)}
              placeholder="0.85 表示 85 折，留空默认 1.0（原价）"
              className={`w-full sm:w-52 px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
            />
            <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
              折算：{formatFoldLabel(discountRate)}
            </span>
          </div>
          <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
            常见折扣填写 0~1（例如 0.85 = 85 折）；留空将按 1.0（10 折，无统一优惠）保存。统一折扣率仅覆盖未单独设置折扣率的品牌或子品牌。
          </p>
          {unifiedViolations.length > 0 && (
            <p role="alert" className="mt-1.5 text-xs text-[var(--brand-color-error-text)] tabular-nums">
              统一折扣率低于 {unifiedViolations.length} 个未单独配置品牌/子品牌的成本折扣：
              {unifiedViolations.slice(0, 4).map((v) => `${v.brand}（成本 ${formatCostRate(v.floorRate)}）`).join('、')}
              {unifiedViolations.length > 4 ? `等 ${unifiedViolations.length} 项` : ''}
            </p>
          )}
        </div>

        <div>
          <span className={`mb-1.5 block text-sm font-medium ${uiSurfaces.titleText}`}>品牌折扣（按产品库品牌）</span>
          <div className={`overflow-hidden rounded-[var(--brand-border-radius)] border ${uiSurfaces.border}`}>
            {brandsLoading ? (
              <div className={`flex items-center justify-center gap-2 py-8 text-sm ${uiSurfaces.textSecondary}`}>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                正在加载产品库品牌…
              </div>
            ) : catalogBrands.length === 0 ? (
              <div className={`py-8 text-center text-sm ${uiSurfaces.textSecondary}`}>
                产品库暂无品牌，无法配置品牌折扣
              </div>
            ) : (
              <div className="dv-admin-scroll max-h-80 overflow-auto" role="region" aria-label="品牌折扣列表，可横向滚动" tabIndex={0}>
                <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                  <thead className={`bg-[var(--brand-color-bg-subtle)] ${uiSurfaces.textSecondary}`}>
                    <tr className="border-b border-[var(--brand-color-hairline)]">
                      <th scope="col" className="px-3 py-2.5 font-medium">品牌</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">成本折扣</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">折扣率</th>
                      <th scope="col" className="w-20 px-3 py-2.5 font-medium">折算</th>
                    </tr>
                  </thead>
                  <tbody>
                    {brandFields.map((field, idx) => {
                      const isSubBrand = field.brand.includes(SUB_BRAND_SEPARATOR);
                      const isParentWithSubs = !isSubBrand && parentMatchKeys.has(brandMatchKey(field.brand));
                      const costSummary = isParentWithSubs ? null : lookupBrandCostSummary(brandCostDiscounts, field.brand);
                      const floorViolation = brandViolationByKey.get(brandMatchKey(field.brand));
                      const displayBrand = isSubBrand
                        ? field.brand.slice(field.brand.indexOf(SUB_BRAND_SEPARATOR) + SUB_BRAND_SEPARATOR.length)
                        : field.brand;

                      return (
                        <tr
                          key={field.brand}
                          className={`border-t border-[var(--brand-color-hairline)] ${isParentWithSubs ? 'bg-[var(--brand-color-bg-subtle)]/50' : 'hover:bg-[var(--surface-hover)]'}`}
                        >
                          <td className={`px-3 py-2 ${isSubBrand ? 'pl-6' : ''} ${uiSurfaces.titleText}`}>
                            {isSubBrand ? (
                              <span className="inline-flex items-center gap-1">
                                <span aria-hidden="true" className={uiSurfaces.textSecondary}>↳</span>
                                <span>{displayBrand}</span>
                              </span>
                            ) : (
                              <span className={isParentWithSubs ? 'font-medium' : undefined}>{displayBrand}</span>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2 tabular-nums ${uiSurfaces.textSecondary}`}
                            title={isParentWithSubs ? '含子品牌，按子品牌独立核算' : formatCostDiscountTitle(costSummary)}
                          >
                            {isParentWithSubs ? (
                              '按子品牌核算'
                            ) : (
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{formatCostDiscountText(costSummary)}</span>
                                  {costSummary?.source === 'agreement' && (
                                    <span className={uiSurfaces.badgeSuccess}>协议</span>
                                  )}
                                  {costSummary?.source === 'catalog_regular' && (
                                    <span className={uiSurfaces.badge}>日常</span>
                                  )}
                                  <Link
                                    href={`/admin/suppliers?brand=${encodeURIComponent(field.brand)}`}
                                    className={`text-[11px] underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
                                  >
                                    维护
                                  </Link>
                                </div>
                                {costSummary && costSummary.aboveRegularCount > 0 && (
                                  <p className={`text-[11px] tabular-nums ${uiSurfaces.textSecondary}`}>
                                    另有 {costSummary.aboveRegularCount} 款偏高（最高 {formatCostRate(costSummary.maxCostRate)}）
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {isParentWithSubs ? (
                              <input
                                type="text"
                                disabled
                                aria-label={`${field.brand} 折扣率（请按子品牌设置）`}
                                value=""
                                placeholder="请按子品牌设置"
                                className={`w-32 px-2.5 py-1.5 opacity-60 ${uiSurfaces.input} ${workbenchControl}`}
                              />
                            ) : (
                              <div>
                                <input
                                  type="number"
                                  min="0.01"
                                  max="2"
                                  step="0.01"
                                  aria-label={`${field.brand} 折扣率`}
                                  aria-invalid={floorViolation != null ? 'true' : undefined}
                                  placeholder="留空不覆盖"
                                  value={field.value}
                                  disabled={!canWrite || saving}
                                  onChange={(e) => {
                                    const next = [...brandFields];
                                    next[idx] = { ...field, value: e.target.value };
                                    setBrandFields(next);
                                  }}
                                  className={`w-28 px-2.5 py-1.5 tabular-nums ${uiSurfaces.input} ${workbenchControl} ${floorViolation != null ? 'border-[var(--brand-color-error-text)]' : ''}`}
                                />
                                {floorViolation != null && (
                                  <p className="mt-1 text-[11px] text-[var(--brand-color-error-text)] tabular-nums">
                                    低于成本 {formatCostRate(floorViolation)}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className={`px-3 py-2 tabular-nums ${uiSurfaces.textSecondary}`}>
                            {isParentWithSubs ? '—' : formatFoldLabel(field.value)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
            品牌列表来自产品库；留空表示遵循统一折扣率或品牌默认折扣。含子品牌的父品牌须按子品牌分别设置；成本折扣按含税进货价与目录价核算。
          </p>
        </div>

        <div>
          <label htmlFor={`${formId}-desc`} className={`mb-1.5 block text-sm font-medium ${uiSurfaces.titleText}`}>
            适用场景说明
          </label>
          <input
            id={`${formId}-desc`}
            type="text"
            value={description}
            disabled={!canWrite || saving}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="可选，如适用客户群或合作备注"
            className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
          />
        </div>
      </div>
    </AdminDrawer>
  );
}

export default function DiscountTemplateManager() {
  const { canWrite } = usePricingPermissions();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const [templates, setTemplates] = useState<DiscountTemplate[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [catalogBrands, setCatalogBrands] = useState<string[]>([]);
  const [brandCostDiscounts, setBrandCostDiscounts] = useState<Record<string, BrandCostDiscountSummary>>({});
  const [brandsLoading, setBrandsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statFilter, setStatFilter] = useState<StatFilter>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<DiscountTemplate | undefined>();
  const [deleteTarget, setDeleteTarget] = useState<DiscountTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [actionError, setActionError] = useState('');
  const [authenticatorHref, setAuthenticatorHref] = useState<string | null>(null);

  const fetchTemplates = useCallback(async () => {
    setListLoading(true);
    setListError('');
    try {
      const res = await fetch('/api/admin/discount-templates', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setListError(adminErrorMessage(data?.error, { status: res.status, fallback: '折扣模板加载失败' }));
        return;
      }
      setTemplates(Array.isArray(data) ? data : []);
    } catch {
      setListError('折扣模板加载失败，请检查网络后重试');
    } finally {
      setListLoading(false);
    }
  }, []);

  const fetchCatalogBrands = useCallback(async () => {
    setBrandsLoading(true);
    try {
      const res = await fetch('/api/admin/discount-templates/brands', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json().catch(() => ({})) as {
          brands?: string[];
          brandCostDiscounts?: Record<string, BrandCostDiscountSummary>;
        };
        setCatalogBrands(Array.isArray(data.brands) ? data.brands : []);
        setBrandCostDiscounts(
          data.brandCostDiscounts && typeof data.brandCostDiscounts === 'object' && !Array.isArray(data.brandCostDiscounts)
            ? data.brandCostDiscounts
            : {},
        );
      }
    } catch {
      /* empty catalog brands shows clear empty state inside drawer */
    } finally {
      setBrandsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTemplates();
    void fetchCatalogBrands();
  }, [fetchTemplates, fetchCatalogBrands]);

  const confirmDelete = async () => {
    if (!deleteTarget?.id || !canWrite || deleting) return;
    setDeleting(true);
    setActionError('');
    setSavedMsg('');
    setAuthenticatorHref(null);
    try {
      const targetId = deleteTarget.id;
      const targetName = deleteTarget.name;
      const result = await runWithMfa(async (grantToken) => {
        const res = await fetch(`/api/admin/discount-templates/${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: stepUpHeaders(grantToken),
        });
        const data = await res.json().catch(() => ({})) as { error?: unknown };
        return { status: res.status, ok: res.ok, error: data.error };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setActionError(result.message);
        setAuthenticatorHref(result.href);
        setDeleteTarget(null);
        return;
      }
      if (!result.response.ok) {
        setActionError(adminErrorMessage(result.response.error, { status: result.response.status, fallback: '删除模板失败' }));
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      setSavedMsg(`已删除模板「${targetName}」`);
      await fetchTemplates();
    } catch {
      setActionError('删除模板时发生网络错误，请稍后重试');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleSaved = (msg: string) => {
    setSavedMsg(msg);
    setActionError('');
    void fetchTemplates();
  };

  const withBrandsCount = templates.filter((t) => brandDiscountCount(t.brandDiscounts, catalogBrands) > 0).length;
  const unifiedOnlyCount = templates.length - withBrandsCount;
  const statCards: AdminStatCard[] = [
    { id: 'all', label: '全部模板', value: templates.length, active: statFilter === 'all' },
    { id: 'withBrands', label: '含品牌覆盖', value: withBrandsCount, active: statFilter === 'withBrands', tone: 'info' },
    { id: 'unifiedOnly', label: '仅统一折扣', value: unifiedOnlyCount, active: statFilter === 'unifiedOnly' },
  ];

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      const brandCount = brandDiscountCount(t.brandDiscounts, catalogBrands);
      if (statFilter === 'withBrands' && brandCount === 0) return false;
      if (statFilter === 'unifiedOnly' && brandCount > 0) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q)
        || (t.description ?? '').toLowerCase().includes(q)
        || (t.brandDiscounts ?? '').toLowerCase().includes(q)
      );
    });
  }, [templates, search, statFilter, catalogBrands]);

  return (
    <>
      {mfaDialog}
      <div className="space-y-4">
        {!canWrite && (
          <div role="status" className={uiSurfaces.statusInfo}>
            当前账号仅具备定价只读权限，可浏览模板配置；如需新建、修改或删除，请联系管理员开通定价写入权限。
          </div>
        )}

        <AdminStatCards
          cards={statCards}
          label="折扣模板统计筛选"
          onSelect={(next) => setStatFilter((next as StatFilter | null) ?? 'all')}
        />

        <AdminFilterBar
          value={search}
          onSearch={setSearch}
          searchLabel="搜索折扣模板"
          placeholder="搜索模板名称、品牌或备注"
          onReset={search || statFilter !== 'all' ? () => { setSearch(''); setStatFilter('all'); } : undefined}
        >
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setEditingTemplate({ name: '', discountRate: '', brandDiscounts: '', description: '' });
                setDrawerOpen(true);
              }}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              新建模板
            </button>
          )}
        </AdminFilterBar>

        {savedMsg && (
          <div role="status" className={`flex items-center gap-2 ${uiSurfaces.statusSuccess}`}>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{savedMsg}</span>
          </div>
        )}

        {(listError || actionError) && (
          <div role="alert" className={uiSurfaces.statusError}>
            <span>{actionError || listError}</span>
            {authenticatorHref && (
              <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                前往绑定验证器
              </Link>
            )}
          </div>
        )}

        <section className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className={uiSurfaces.iconTile}>
                <Tag className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className={`text-base font-semibold ${uiSurfaces.titleText}`}>折扣模板库</h2>
                <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                  共 {templates.length} 个模板（当前显示 {filteredTemplates.length} 个）
                </p>
              </div>
            </div>
          </div>

          {listLoading ? (
            <div className={`flex items-center justify-center gap-2 py-10 text-sm ${uiSurfaces.textSecondary}`}>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              正在读取模板列表…
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className={`rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] py-8 text-center text-sm ${uiSurfaces.textSecondary}`}>
              {templates.length === 0 ? '暂无模板，点击「新建模板」创建一个。' : '没有符合条件的折扣模板。'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTemplates.map((t) => {
                const fold = formatFoldLabel(t.discountRate);
                const brandCount = brandDiscountCount(t.brandDiscounts, catalogBrands);
                return (
                  <div
                    key={t.id ?? t.name}
                    className="flex flex-col gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-container)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`truncate text-sm font-semibold ${uiSurfaces.titleText}`}>{t.name}</span>
                        {fold !== '—' && (
                          <span className={`tabular-nums ${uiSurfaces.badgeSuccess}`}>统一 {fold}</span>
                        )}
                        {brandCount > 0 && (
                          <span className={`tabular-nums ${uiSurfaces.badgeInfo}`}>{brandCount} 个品牌折扣</span>
                        )}
                      </div>
                      {t.description && (
                        <p className={`text-xs ${uiSurfaces.textSecondary}`}>{t.description}</p>
                      )}
                    </div>
                    {canWrite && (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTemplate({ ...t });
                            setDrawerOpen(true);
                          }}
                          aria-label={`编辑模板 ${t.name}`}
                          title="编辑模板"
                          className={`${uiSurfaces.button} ${workbenchControl} gap-1.5`}
                        >
                          <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(t)}
                          disabled={!t.id || deleting || mfaPending}
                          aria-label={`删除模板 ${t.name}`}
                          title="删除模板"
                          className={`${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger} gap-1.5`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <TemplateEditDrawer
        open={drawerOpen}
        template={editingTemplate}
        catalogBrands={catalogBrands}
        brandCostDiscounts={brandCostDiscounts}
        brandsLoading={brandsLoading}
        canWrite={canWrite}
        onSaved={handleSaved}
        onClose={() => {
          setDrawerOpen(false);
          setEditingTemplate(undefined);
        }}
        runWithMfa={runWithMfa}
        mfaPending={mfaPending}
      />

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="确定删除折扣模板？"
        description={deleteTarget ? `即将删除模板「${deleteTarget.name}」。已套用过该模板的客户当前折扣数值不会自动清除，但模板记录将移除。` : undefined}
        confirmLabel="确认删除"
        tone="danger"
        loading={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
