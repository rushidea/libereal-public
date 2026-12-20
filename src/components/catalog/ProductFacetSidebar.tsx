'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import ApplicationGlossaryDialog from '@/components/catalog/ApplicationGlossaryDialog';
import {
  getApplicationGlossaryEntry,
  matchesApplicationSearch,
  type ApplicationGlossaryEntry,
} from '@/lib/application-glossary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  isPercentagePurityFilter,
  normalizePurityFilterToken,
  type FacetFilterKey,
  type FacetGroup,
  type FacetOption,
  type ResolvedFacetContext,
} from '@/lib/product-facet-profiles';

interface ProductFacetSidebarProps {
  facets: readonly FacetGroup[];
  resolvedContext?: ResolvedFacetContext;
  mobile?: boolean;
  showHeading?: boolean;
  onToggle: (key: FacetFilterKey, value: string) => void;
  onApplyPurityRange?: (value: string) => void;
  onCategoryChange: (category: string) => void;
  onSubBrandChange: (brand: string, subBrand: string | null) => void;
  onClear?: () => void;
}

export function ProductFacetProfileHint({ context }: { context?: ResolvedFacetContext }) {
  if (context?.mode !== 'inferred') return null;
  return <p className={`truncate text-[11px] ${uiSurfaces.mutedText}`}>已按当前结果自动加载 · {context.profileLabel}</p>;
}

interface FacetOptionListProps {
  label: string;
  options: readonly FacetOption[];
  visibleCount: number;
  mobile: boolean;
  searchPlaceholder?: string;
  filterOption?: (option: FacetOption, query: string) => boolean;
  renderOption: (option: FacetOption) => ReactNode;
}

function FacetOptionList({
  label,
  options,
  visibleCount,
  mobile,
  searchPlaceholder,
  filterOption,
  renderOption,
}: FacetOptionListProps) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const query = options.length > 12 ? search.trim().toLowerCase() : '';
  const matching = options.filter((option) => option.selected || !query
    || (filterOption
      ? filterOption(option, query)
      : option.label.toLowerCase().includes(query) || option.value.toLowerCase().includes(query)));
  const visible = expanded || query ? matching : matching.filter((option, index) => index < visibleCount || option.selected);
  const hiddenCount = matching.filter((option, index) => index >= visibleCount && !option.selected).length;

  return (
    <>
      {options.length > 12 && (
        <input
          type="search"
          aria-label={`搜索${label}`}
          placeholder={searchPlaceholder ?? `搜索${label}`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={`my-1.5 w-full px-2 text-[length:var(--type-meta)] ${mobile ? 'min-h-[44px]' : ''} ${uiSurfaces.inputCompact} ${uiSurfaces.focusRing}`}
        />
      )}
      <div id={id}>
        {visible.map(renderOption)}
        {!visible.length && query && (
          <p role="status" className={`py-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>无匹配选项</p>
        )}
      </div>
      {!query && hiddenCount > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
          className={`w-full text-left text-[length:var(--type-meta)] ${mobile ? 'min-h-[44px]' : 'py-1.5'} ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
        >
          {expanded ? '收起' : <>展开更多 <span className="tabular-nums">(+{hiddenCount})</span></>}
        </button>
      )}
    </>
  );
}

interface OptionRowProps {
  option: FacetOption;
  name: string;
  radio?: boolean;
  mobile: boolean;
  ariaDescribedBy?: string;
  onChange: () => void;
  onHoverEnter?: (element: HTMLLabelElement) => void;
  onHoverLeave?: () => void;
  onFocusRow?: (element: HTMLLabelElement) => void;
  onBlurRow?: () => void;
}

function OptionRow({
  option,
  name,
  radio,
  mobile,
  ariaDescribedBy,
  onChange,
  onHoverEnter,
  onHoverLeave,
  onFocusRow,
  onBlurRow,
}: OptionRowProps) {
  return (
    <label
      onMouseEnter={onHoverEnter ? (event) => onHoverEnter(event.currentTarget) : undefined}
      onMouseLeave={onHoverLeave}
      onFocus={onFocusRow ? (event) => onFocusRow(event.currentTarget) : undefined}
      onBlur={onBlurRow}
      className={`flex cursor-pointer items-center gap-2 rounded-sm ${mobile ? 'min-h-[44px] text-[length:var(--type-body)]' : 'py-1 text-[length:var(--type-meta)]'} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover}`}
    >
      <input
        type={radio ? 'radio' : 'checkbox'}
        name={name}
        checked={option.selected}
        aria-describedby={ariaDescribedBy}
        onChange={onChange}
        className={`shrink-0 accent-[var(--brand-color-primary)] ${mobile ? 'h-5 w-5' : 'h-4 w-4'} ${uiSurfaces.focusRing}`}
      />
      <span className="min-w-0 flex-1 break-words">{option.label}</span>
      <span className={`shrink-0 tabular-nums ${uiSurfaces.mutedText}`}>{option.count}</span>
    </label>
  );
}

interface TooltipState {
  value: string;
  entry: ApplicationGlossaryEntry;
  top: number;
  left: number;
}

const TOOLTIP_WIDTH_PX = 256;
const TOOLTIP_HEIGHT_ESTIMATE_PX = 112;
const VIEWPORT_MARGIN_PX = 12;

function computeTooltipPosition(rect: DOMRect): { top: number; left: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  let left = rect.right + 10;
  let top = rect.top;

  if (left + TOOLTIP_WIDTH_PX + VIEWPORT_MARGIN_PX > vw) {
    if (rect.left - TOOLTIP_WIDTH_PX - 10 >= VIEWPORT_MARGIN_PX) {
      left = rect.left - TOOLTIP_WIDTH_PX - 10;
    } else {
      left = Math.max(VIEWPORT_MARGIN_PX, Math.min(rect.left, vw - TOOLTIP_WIDTH_PX - VIEWPORT_MARGIN_PX));
      top = rect.bottom + 8;
    }
  }

  top = Math.max(VIEWPORT_MARGIN_PX, Math.min(top, vh - TOOLTIP_HEIGHT_ESTIMATE_PX - VIEWPORT_MARGIN_PX));
  return { top, left };
}

function ApplicationTooltip({ id, tooltip }: { id: string; tooltip: TooltipState | null }) {
  if (!tooltip || typeof document === 'undefined') return null;
  const { entry, top, left } = tooltip;
  return createPortal(
    <div
      id={id}
      role="tooltip"
      style={{ top, left }}
      className={`pointer-events-none fixed z-site-overlay w-64 max-w-[calc(100vw-24px)] rounded-[var(--brand-border-radius)] border p-2.5 shadow-lg ${uiSurfaces.panelStrong} ${uiSurfaces.border} ${uiSurfaces.popoverEnter}`}
    >
      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <span className={`font-[family-name:var(--brand-font-family-code)] text-[length:var(--type-meta)] font-medium ${uiSurfaces.titleText}`}>
          {entry.code}
        </span>
        <span aria-hidden="true" className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>·</span>
        <span className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.titleText}`}>
          {entry.cn}
        </span>
      </div>
      <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>{entry.en}</p>
      <p className={`mt-1 text-[length:var(--type-card-meta)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
        {entry.description}
      </p>
    </div>,
    document.body,
  );
}

function PurityRangeForm({
  mobile,
  onApply,
}: {
  mobile: boolean;
  onApply: (value: string) => void;
}) {
  const [minValue, setMinValue] = useState('');
  const [maxValue, setMaxValue] = useState('');
  const [error, setError] = useState('');
  const inputHeight = mobile ? 'min-h-[44px]' : 'h-7';
  const inputClass = `min-w-0 flex-1 px-1.5 text-[length:var(--type-meta)] tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${inputHeight} ${uiSurfaces.inputCompact} ${uiSurfaces.focusRing}`;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const minText = minValue.trim();
    const maxText = maxValue.trim();
    if (!minText && !maxText) {
      setError('');
      return;
    }
    const minNum = minText ? Number(minText) : null;
    const maxNum = maxText ? Number(maxText) : null;
    const invalidMin = minNum !== null && (!Number.isFinite(minNum) || minNum < 0 || minNum > 100);
    const invalidMax = maxNum !== null && (!Number.isFinite(maxNum) || maxNum <= 0 || maxNum > 100);
    if (invalidMin || invalidMax || (minNum !== null && maxNum === null && minNum <= 0)) {
      setError('请输入 0–100 之间的纯度');
      return;
    }
    let token: string | null = null;
    if (minNum !== null && maxNum !== null) {
      token = normalizePurityFilterToken(`${Math.min(minNum, maxNum)}%-${Math.max(minNum, maxNum)}%`);
    } else if (minNum !== null) {
      token = normalizePurityFilterToken(`≥${minNum}%`);
    } else if (maxNum !== null) {
      token = normalizePurityFilterToken(`≤${maxNum}%`);
    }
    if (!token) {
      setError('请输入 0–100 之间的纯度');
      return;
    }
    setError('');
    onApply(token);
  };

  return (
    <form noValidate onSubmit={handleSubmit} className={`mt-2 border-t pt-2 ${uiSurfaces.border}`}>
      <span className={`block text-[11px] ${uiSurfaces.mutedText}`}>自定义纯度区间 (%)</span>
      <div className="mt-1 flex items-center gap-1">
        <input
          type="number"
          inputMode="decimal"
          aria-label="最低纯度"
          placeholder="最低"
          value={minValue}
          onChange={(event) => {
            setMinValue(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <span aria-hidden="true" className={`shrink-0 text-[11px] ${uiSurfaces.mutedText}`}>–</span>
        <input
          type="number"
          inputMode="decimal"
          aria-label="最高纯度"
          placeholder="最高"
          value={maxValue}
          onChange={(event) => {
            setMaxValue(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <span aria-hidden="true" className={`shrink-0 text-[11px] ${uiSurfaces.mutedText}`}>%</span>
        <button
          type="submit"
          className={`shrink-0 px-2 font-medium ${mobile ? 'min-h-[44px] px-3 text-[length:var(--type-meta)]' : 'h-7 text-[11px]'} ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
        >
          确定
        </button>
      </div>
      {error && <p role="status" className="mt-1 text-[11px] text-red-600 dark:text-red-400">{error}</p>}
    </form>
  );
}

function SidebarGroup({
  facet,
  mobile,
  onToggle,
  onApplyPurityRange,
  onCategoryChange,
  onSubBrandChange,
}: Pick<ProductFacetSidebarProps, 'onToggle' | 'onApplyPurityRange' | 'onCategoryChange' | 'onSubBrandChange'> & {
  facet: FacetGroup;
  mobile: boolean;
}) {
  const name = useId();
  const tooltipId = useId();
  const glossaryTriggerRef = useRef<HTMLButtonElement>(null);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const isApplication = facet.key === 'application';
  const selectedCount = facet.options.filter((option) => option.selected).length;
  const singleBrand = facet.kind === 'brand' && selectedCount === 1;
  const showPurityRange = facet.key === 'purity' && facet.options.some((option) => isPercentagePurityFilter(option.value));

  const showTooltip = useCallback((option: FacetOption, element: HTMLLabelElement) => {
    if (mobile || !isApplication) return;
    const entry = getApplicationGlossaryEntry(option.value);
    if (!entry) return;
    const { top, left } = computeTooltipPosition(element.getBoundingClientRect());
    setTooltip({ value: option.value, entry, top, left });
  }, [isApplication, mobile]);

  const hideTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  useEffect(() => {
    if (!tooltip || glossaryOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTooltip(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tooltip, glossaryOpen]);

  return (
    <fieldset className={`min-w-0 border-0 text-left`}>
      <legend
        className={`pb-1 font-medium ${isApplication ? 'flex w-full items-center justify-between gap-2' : ''} ${mobile ? 'text-[length:var(--type-body)]' : 'text-[length:var(--type-meta)]'} ${uiSurfaces.titleText}`}
      >
        <span className="min-w-0">
          {facet.label}
          {selectedCount > 0 && <span className={`ml-1 font-normal tabular-nums ${uiSurfaces.mutedText}`}>({selectedCount})</span>}
        </span>
        {isApplication && (
          <button
            ref={glossaryTriggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={glossaryOpen}
            onClick={() => {
              hideTooltip();
              setGlossaryOpen(true);
            }}
            className={`inline-flex shrink-0 items-center gap-1 rounded-sm font-normal transition-colors motion-reduce:transition-none ${mobile ? 'min-h-[44px] text-[length:var(--type-meta)]' : 'text-[11px]'} ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            <HelpCircle size={12} aria-hidden="true" />
            缩略语说明
          </button>
        )}
      </legend>
      <FacetOptionList
        label={facet.label}
        options={facet.options}
        visibleCount={facet.defaultVisibleCount}
        mobile={mobile}
        searchPlaceholder={isApplication ? '搜缩写/中文，如 流式、石蜡、FACS' : undefined}
        filterOption={isApplication ? (option, query) => matchesApplicationSearch(option.value, option.label, query) : undefined}
        renderOption={(option) => (
          <div key={option.value}>
            <OptionRow
              option={option}
              name={name}
              radio={facet.mode === 'single'}
              mobile={mobile}
              ariaDescribedBy={isApplication && !mobile && tooltip?.value === option.value ? tooltipId : undefined}
              onHoverEnter={isApplication && !mobile ? (element) => showTooltip(option, element) : undefined}
              onHoverLeave={isApplication && !mobile ? hideTooltip : undefined}
              onFocusRow={isApplication && !mobile ? (element) => showTooltip(option, element) : undefined}
              onBlurRow={isApplication && !mobile ? hideTooltip : undefined}
              onChange={() => {
                if (facet.kind === 'category') onCategoryChange(option.value);
                else if (facet.key === 'availability') onToggle(option.value as 'inStock' | 'promotion', option.value);
                else onToggle(facet.key, option.value);
              }}
            />
            {singleBrand && option.selected && Boolean(option.subOptions?.length) && (
              <fieldset className={`ml-3 min-w-0 border-l pl-2 ${uiSurfaces.border}`}>
                <legend className="sr-only">子品牌</legend>
                <FacetOptionList
                  label="子品牌"
                  options={[
                    { value: '', label: '全部子品牌', count: option.count, selected: !option.subOptions?.some((item) => item.selected) },
                    ...(option.subOptions ?? []),
                  ]}
                  visibleCount={8}
                  mobile={mobile}
                  renderOption={(item) => (
                    <OptionRow
                      key={item.value}
                      option={item}
                      name={`${name}-sub-brand`}
                      radio
                      mobile={mobile}
                      onChange={() => onSubBrandChange(option.value, item.value || null)}
                    />
                  )}
                />
              </fieldset>
            )}
          </div>
        )}
      />
      {showPurityRange && (
        <PurityRangeForm
          mobile={mobile}
          onApply={(value) => (onApplyPurityRange ? onApplyPurityRange(value) : onToggle('purity', value))}
        />
      )}
      {isApplication && !mobile && <ApplicationTooltip id={tooltipId} tooltip={glossaryOpen ? null : tooltip} />}
      {isApplication && (
        <ApplicationGlossaryDialog
          open={glossaryOpen}
          onClose={() => setGlossaryOpen(false)}
          options={facet.options}
          onToggle={(value) => onToggle('application', value)}
          returnFocusRef={glossaryTriggerRef}
        />
      )}
    </fieldset>
  );
}

export default function ProductFacetSidebar({
  facets,
  resolvedContext,
  mobile = false,
  showHeading = true,
  onToggle,
  onApplyPurityRange,
  onCategoryChange,
  onSubBrandChange,
  onClear,
}: ProductFacetSidebarProps) {
  return (
    <div className="min-w-0">
      {showHeading && (
        <div className="mb-3 flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.titleText}`}>筛选</h2>
            <ProductFacetProfileHint context={resolvedContext} />
          </div>
          {onClear && (
            <button type="button" onClick={onClear} className={`shrink-0 text-[11px] ${mobile ? 'min-h-[44px]' : ''} ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>
              清除
            </button>
          )}
        </div>
      )}
      <div className={`divide-y divide-[var(--brand-color-border)] ${mobile ? '[&>div]:py-3' : '[&>div]:py-2.5'} [&>div:first-child]:pt-0 [&>div:last-child]:pb-0`}>
        {facets.filter(({ options }) => options.length).map((facet) => (
          <div key={facet.key}>
            <SidebarGroup
              facet={facet}
              mobile={mobile}
              onToggle={onToggle}
              onApplyPurityRange={onApplyPurityRange}
              onCategoryChange={onCategoryChange}
              onSubBrandChange={onSubBrandChange}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
