'use client';

import { useId, useState, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { FacetFilterKey, FacetGroup, FacetOption, ResolvedFacetContext } from '@/lib/product-facet-profiles';

interface ProductFacetSidebarProps {
  facets: readonly FacetGroup[];
  resolvedContext?: ResolvedFacetContext;
  mobile?: boolean;
  showHeading?: boolean;
  onToggle: (key: FacetFilterKey, value: string) => void;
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
  renderOption: (option: FacetOption) => ReactNode;
}

function FacetOptionList({ label, options, visibleCount, mobile, renderOption }: FacetOptionListProps) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const query = options.length > 12 ? search.trim().toLowerCase() : '';
  const matching = options.filter((option) => option.selected || !query
    || option.label.toLowerCase().includes(query) || option.value.toLowerCase().includes(query));
  const visible = expanded || query ? matching : matching.filter((option, index) => index < visibleCount || option.selected);
  const hiddenCount = matching.filter((option, index) => index >= visibleCount && !option.selected).length;

  return (
    <>
      {options.length > 12 && (
        <input
          type="search"
          aria-label={`搜索${label}`}
          placeholder={`搜索${label}`}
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
  onChange: () => void;
}

function OptionRow({ option, name, radio, mobile, onChange }: OptionRowProps) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-2 rounded-sm ${mobile ? 'min-h-[44px] text-[length:var(--type-body)]' : 'py-1 text-[length:var(--type-meta)]'} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover}`}
    >
      <input
        type={radio ? 'radio' : 'checkbox'}
        name={name}
        checked={option.selected}
        onChange={onChange}
        className={`shrink-0 accent-[var(--brand-color-primary)] ${mobile ? 'h-5 w-5' : 'h-4 w-4'} ${uiSurfaces.focusRing}`}
      />
      <span className="min-w-0 flex-1 break-words">{option.label}</span>
      <span className={`shrink-0 tabular-nums ${uiSurfaces.mutedText}`}>{option.count}</span>
    </label>
  );
}

function SidebarGroup({
  facet,
  mobile,
  onToggle,
  onCategoryChange,
  onSubBrandChange,
}: Pick<ProductFacetSidebarProps, 'onToggle' | 'onCategoryChange' | 'onSubBrandChange'> & {
  facet: FacetGroup;
  mobile: boolean;
}) {
  const name = useId();
  const selectedCount = facet.options.filter((option) => option.selected).length;
  const singleBrand = facet.kind === 'brand' && selectedCount === 1;
  return (
    <fieldset className={`min-w-0 border-0 text-left`}>
      <legend className={`pb-1 font-medium ${mobile ? 'text-[length:var(--type-body)]' : 'text-[length:var(--type-meta)]'} ${uiSurfaces.titleText}`}>
        {facet.label}
        {selectedCount > 0 && <span className={`ml-1 font-normal tabular-nums ${uiSurfaces.mutedText}`}>({selectedCount})</span>}
      </legend>
      <FacetOptionList
        label={facet.label}
        options={facet.options}
        visibleCount={facet.defaultVisibleCount}
        mobile={mobile}
        renderOption={(option) => (
          <div key={option.value}>
            <OptionRow
              option={option}
              name={name}
              radio={facet.mode === 'single'}
              mobile={mobile}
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
    </fieldset>
  );
}

export default function ProductFacetSidebar({
  facets,
  resolvedContext,
  mobile = false,
  showHeading = true,
  onToggle,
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
              onCategoryChange={onCategoryChange}
              onSubBrandChange={onSubBrandChange}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
