'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Search } from 'lucide-react';
import { AdminConfirmDialog, adminErrorMessage } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { useToast } from '@/context/ToastContext';
import { MAX_PRICE_ADJUSTMENT_CATALOGS, parseMoney } from '@/lib/pricing-adjustment-rules';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { pricingJson, pricingPost, usePricingQuery } from './pricing-api';
import {
  PRICE_LABELS,
  PRICING_API,
  type PlanPreview,
  type PriceField,
  type PricingMeta,
} from './types';
import { pricingAlert, pricingButton, pricingInput, pricingPanel } from './pricing-display';

export type RuleAdjustmentPanelProps = {
  meta?: PricingMeta;
  canEditCostPrice: boolean;
  disabled: boolean;
  onPreview: (preview: PlanPreview | undefined) => void;
};

type AdjustmentMode = 'percent' | 'amount' | 'set';
type Direction = 'increase' | 'decrease';

type PreviewResponse = {
  preview?: PlanPreview;
};

const PREVIEW_ERROR = '调价预览生成失败，请检查填写内容后重试。';
const SEARCH_ERROR = '品牌搜索失败，请稍后重试。';
const PRICE_FIELD_ORDER: PriceField[] = ['originalPrice', 'price', 'minimumSalePrice', 'costPrice'];

function uniqueValues(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function parseCatalogNumbers(value: string): string[] {
  return uniqueValues(value.split(/[\r\n,，、;；]+/));
}

function selectedOptions(event: React.ChangeEvent<HTMLSelectElement>): string[] {
  return Array.from(event.target.selectedOptions, (option) => option.value).filter(Boolean);
}

export function RuleAdjustmentPanel({ meta, canEditCostPrice, disabled, onPreview }: RuleAdjustmentPanelProps) {
  const { show } = useToast();
  const [brandQuery, setBrandQuery] = useState('');
  const [brand, setBrand] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [specs, setSpecs] = useState<string[]>([]);
  const [catalogNumbersText, setCatalogNumbersText] = useState('');
  const [priceField, setPriceField] = useState<PriceField>('price');
  const [mode, setMode] = useState<AdjustmentMode>('percent');
  const [direction, setDirection] = useState<Direction>('increase');
  const [amount, setAmount] = useState('');
  const [includeVariants, setIncludeVariants] = useState(true);
  const [confirmSiteWide, setConfirmSiteWide] = useState(false);
  const [siteWideDialogOpen, setSiteWideDialogOpen] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string>();

  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const trimmedBrandQuery = brandQuery.trim();
  const brandSearchUrl = trimmedBrandQuery
    ? `${PRICING_API}/meta?search=${encodeURIComponent(trimmedBrandQuery)}`
    : null;
  const brandSearch = usePricingQuery<PricingMeta>(brandSearchUrl, SEARCH_ERROR);
  const activeMeta = brandSearch.data ?? meta;
  const priceFields = PRICE_FIELD_ORDER.filter(field => field !== 'costPrice' || canEditCostPrice);
  const catalogNumbers = parseCatalogNumbers(catalogNumbersText);
  const hasScope = Boolean(brand.trim() || categories.length || specs.length || catalogNumbers.length);
  const brands = uniqueValues([...(brandSearchUrl ? brandSearch.data?.brands ?? [] : meta?.brands ?? []), brand]);
  const categoryOptions = uniqueValues([...(activeMeta?.categories ?? []), ...categories]);
  const specOptions = uniqueValues([...(activeMeta?.specs ?? []), ...specs]);

  function invalidatePreview() {
    setPreviewError(undefined);
    onPreview(undefined);
  }

  function scopeChanged() {
    setConfirmSiteWide(false);
    invalidatePreview();
  }

  function previewFailed(message: string) {
    setPreviewError(message);
    show(message, 'error');
  }

  const activeField = priceField === 'costPrice' && !canEditCostPrice ? 'price' : priceField;

  async function submitPreview(numericAmount: number, siteWide = false) {
    if (disabled || request.current || (!hasScope && !(siteWide && confirmSiteWide))) return;
    const body = {
      scope: catalogNumbers.length ? 'catalog' : 'category', priceField: activeField, mode, direction,
      amount: numericAmount, includeVariants,
      ...(hasScope ? { brand, categories, specs, catalogNumbers } : { confirmSiteWide: true }),
    };

    const controller = new AbortController();
    request.current = controller;
    setPreviewing(true);
    invalidatePreview();

    try {
      const response = await pricingJson<PreviewResponse>(`${PRICING_API}/preview`, {
        ...pricingPost(body),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!response.ok || !response.data?.preview) {
        previewFailed(adminErrorMessage(response.error, { status: response.status, fallback: PREVIEW_ERROR }));
        return;
      }
      onPreview(response.data.preview);
    } catch (error) {
      if (!controller.signal.aborted) previewFailed(adminErrorMessage(error instanceof Error ? error.message : undefined, { fallback: PREVIEW_ERROR }));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPreviewing(false);
    }
  }

  const numericAmount = parseMoney(amount);
  function requestPreview() {
    setPreviewError(undefined);
    if (numericAmount === null || (mode === 'percent' && numericAmount > 10000)) {
      previewFailed(mode === 'percent' ? '请输入 0 至 10000 之间的调整比例。' : '请输入有效的调整金额。');
      return;
    }
    if (catalogNumbers.length > MAX_PRICE_ADJUSTMENT_CATALOGS) {
      previewFailed('货号最多填写 50,000 个。');
      return;
    }
    if (!hasScope) {
      if (!confirmSiteWide) {
        previewFailed('请选择至少一个调价范围，或勾选“我确认执行全站调价”。');
        return;
      }
      setSiteWideDialogOpen(true);
      return;
    }
    void submitPreview(numericAmount);
  }

  const panelDisabled = disabled || previewing;

  return (
    <section className={`${pricingPanel} space-y-5 p-4 sm:p-5`} aria-busy={previewing}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={`text-lg font-semibold ${uiSurfaces.titleText}`}>规则调价</h2>
          <p className={`mt-1 text-sm ${uiSurfaces.textSecondary}`}>选定范围后，预览价格变动及受影响的促销。</p>
        </div>
        {activeMeta && (
          <span className="rounded-full bg-[var(--surface-active)] px-3 py-1 text-xs font-medium text-[var(--text-interactive)]">
            进行中的促销：{activeMeta.activePromotionCount.toLocaleString('zh-CN')} 项
          </span>
        )}
      </div>

      <fieldset disabled={panelDisabled} className="space-y-5">
        <legend className="sr-only">调价范围和规则</legend>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-2 lg:col-span-2">
            <label htmlFor="pricing-brand-search" className={`block text-sm font-medium ${uiSurfaces.titleText}`}>搜索品牌</label>
            <div className="relative">
              <Search size={16} aria-hidden="true" className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${uiSurfaces.textQuaternary}`} />
              <input
                id="pricing-brand-search"
                type="search"
                value={brandQuery}
                onChange={(event) => setBrandQuery(event.target.value)}
                placeholder="输入品牌名称后搜索"
                autoComplete="off"
                className={`${pricingInput} pl-9`}
              />
            </div>
            {brandSearch.loading && <p role="status" className={`text-xs ${uiSurfaces.textSecondary}`}>正在搜索品牌…</p>}
            {brandSearch.error && <p role="alert" className={pricingAlert}>{brandSearch.error}</p>}
          </div>
          <label htmlFor="pricing-brand" className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>品牌范围</span>
            <select id="pricing-brand" value={brand} onChange={event => { setBrand(event.target.value); scopeChanged(); }} className={pricingInput}>
              <option value="">全部品牌</option>
              {brands.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label htmlFor="pricing-category" className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>分类范围</span>
            <select id="pricing-category" multiple value={categories} onChange={event => { setCategories(selectedOptions(event)); scopeChanged(); }} className={`${pricingInput} min-h-28!`} aria-describedby="pricing-category-help">
              {categoryOptions.length === 0 && <option value="" disabled>暂无分类</option>}
              {categoryOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <span id="pricing-category-help" className={`block text-xs font-normal ${uiSurfaces.textSecondary}`}>可多选；不选表示不按分类限制。</span>
          </label>
          <label htmlFor="pricing-spec" className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>规格范围</span>
            <select id="pricing-spec" multiple value={specs} onChange={event => { setSpecs(selectedOptions(event)); scopeChanged(); }} className={`${pricingInput} min-h-28!`} aria-describedby="pricing-spec-help">
              {specOptions.length === 0 && <option value="" disabled>暂无规格</option>}
              {specOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <span id="pricing-spec-help" className={`block text-xs font-normal ${uiSurfaces.textSecondary}`}>可多选；不选表示不按规格限制。</span>
          </label>
        </div>

        <div className={`space-y-2 text-sm ${uiSurfaces.titleText}`}>
          <label htmlFor="pricing-catalog-numbers" className="block font-medium">货号范围（可选）</label>
          <textarea
            id="pricing-catalog-numbers"
            aria-describedby="pricing-catalog-count"
            value={catalogNumbersText}
            onChange={event => { setCatalogNumbersText(event.target.value); scopeChanged(); }}
            rows={3}
            placeholder="可填写多个货号，以换行或逗号分隔"
            className={`${pricingInput} resize-y p-2.5`}
          />
          <p id="pricing-catalog-count" className={`text-xs ${uiSurfaces.textSecondary}`}>当前已识别 {catalogNumbers.length.toLocaleString('zh-CN')} 个货号。</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label htmlFor="pricing-field" className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>价格字段</span>
            <select id="pricing-field" value={activeField} onChange={(event) => { setPriceField(event.target.value as PriceField); invalidatePreview(); }} className={pricingInput}>
              {priceFields.map((field) => <option key={field} value={field}>{PRICE_LABELS[field]}</option>)}
            </select>
          </label>
          <label htmlFor="pricing-mode" className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>调价方式</span>
            <select id="pricing-mode" value={mode} onChange={(event) => { setMode(event.target.value as AdjustmentMode); invalidatePreview(); }} className={pricingInput}>
              <option value="percent">按百分比调整</option>
              <option value="amount">按固定金额调整</option>
              <option value="set">设置统一价格</option>
            </select>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>调整方向</span>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" disabled={mode === 'set'} aria-pressed={direction === 'increase'} onClick={() => { setDirection('increase'); invalidatePreview(); }} className={`${pricingButton} ${direction === 'increase' ? 'ring-2 ring-[var(--focus-ring)]' : ''}`}>
                <ArrowUp size={16} aria-hidden="true" />上调
              </button>
              <button type="button" disabled={mode === 'set'} aria-pressed={direction === 'decrease'} onClick={() => { setDirection('decrease'); invalidatePreview(); }} className={`${pricingButton} ${direction === 'decrease' ? 'ring-2 ring-[var(--focus-ring)]' : ''}`}>
                <ArrowDown size={16} aria-hidden="true" />下调
              </button>
            </div>
          </div>
          <label htmlFor="pricing-amount" className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>{mode === 'percent' ? '调整比例（%）' : mode === 'amount' ? '调整金额（元）' : '统一价格（元）'}</span>
            <input
              id="pricing-amount"
              type="number"
              min="0"
              max={mode === 'percent' ? 10000 : 1_000_000_000}
              step="0.01"
              value={amount}
              onChange={(event) => { setAmount(event.target.value); invalidatePreview(); }}
              placeholder={mode === 'percent' ? '例如 5' : '例如 100.00'}
              className={pricingInput}
            />
          </label>
        </div>

        <div className={`flex flex-wrap items-center gap-x-6 gap-y-3 text-sm ${uiSurfaces.titleText}`}>
          <label htmlFor="pricing-include-variants" className="inline-flex min-h-11 items-center gap-2">
            <input id="pricing-include-variants" type="checkbox" checked={includeVariants} onChange={(event) => { setIncludeVariants(event.target.checked); invalidatePreview(); }} className="h-4 w-4 rounded border-[var(--surface-border)] text-[var(--brand-color-primary)] focus:ring-[var(--focus-ring)]" />
            同时调整主商品下符合筛选条件的规格
          </label>
          {catalogNumbers.length > 0 && <p className={`text-xs ${uiSurfaces.textSecondary}`}>
            只填规格货号时，仅调整该规格。主商品和规格货号同时填写时，取消勾选将只调整主商品。
          </p>}
        </div>

        {!hasScope && (
          <label htmlFor="pricing-site-wide" className={`flex items-start gap-3 rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-3 py-3 text-sm ${uiSurfaces.titleText}`}>
            <input id="pricing-site-wide" type="checkbox" checked={confirmSiteWide} onChange={(event) => { setConfirmSiteWide(event.target.checked); invalidatePreview(); }} className="mt-0.5 h-4 w-4 rounded border-[var(--surface-border)] text-[var(--brand-color-primary)] focus:ring-[var(--focus-ring)]" />
            <span>我确认执行全站调价</span>
          </label>
        )}

        {previewError && <p role="alert" className={pricingAlert}>{previewError}</p>}

        <button type="button" disabled={panelDisabled} onClick={requestPreview} className={`${uiSurfaces.buttonPrimary} ${workbenchControl}`}>
          {previewing && <Loader2 size={16} aria-hidden="true" className="animate-spin" />}
          {previewing ? '正在生成预览…' : '生成调价预览'}
        </button>
      </fieldset>

      <AdminConfirmDialog
        open={siteWideDialogOpen}
        title="确认执行全站调价"
        description="当前没有选择品牌、分类、规格或货号。确认后将按当前规则生成全站调价预览，请确认范围确实符合你的操作意图。"
        confirmLabel="确认并生成预览"
        cancelLabel="返回修改"
        loading={previewing}
        onCancel={() => setSiteWideDialogOpen(false)}
        onConfirm={() => {
          setSiteWideDialogOpen(false);
          if (numericAmount !== null) void submitPreview(numericAmount, true);
        }}
      />
    </section>
  );
}
