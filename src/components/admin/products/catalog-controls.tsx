import type { ReactNode } from 'react';
import type { Category } from '@/data/categories';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { ProductPlacement } from './types';

export const catalogInput = `w-full min-h-11 px-3 py-2 ${uiSurfaces.input}`;
export const catalogLink = `inline-flex min-h-9 items-center rounded px-1 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;
export const catalogAlert = `rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.error}`;

export const formatMoney = (amount: number) => new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency: 'CNY',
}).format(amount);
export const formatQuantity = (amount: number) => amount < 0 ? '不限' : amount.toLocaleString('zh-CN');

export function inventoryHref(catalogNumber: string) {
  return `/admin/inventory?search=${encodeURIComponent(catalogNumber)}`;
}

export function storefrontHref(id: string) {
  return `/products/${encodeURIComponent(id)}`;
}

export function CatalogField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>{label}</span>
      {children}
    </label>
  );
}

export function CategoryFields({
  categories, value, onChange, levels = 3,
}: {
  categories: Category[];
  value: ProductPlacement;
  onChange: (value: ProductPlacement) => void;
  levels?: 2 | 3;
}) {
  const subcategories = categories.find(({ name }) => name === value.category)?.sub ?? [];
  const types = subcategories.find(({ name }) => name === value.subcategory)?.child ?? [];
  const options = [
    { key: 'category' as const, label: '一级分类', values: categories.map(({ name }) => name), disabled: false },
    { key: 'subcategory' as const, label: '二级分类', values: subcategories.map(({ name }) => name), disabled: !value.category },
    { key: 'type' as const, label: '三级分类', values: types, disabled: !value.subcategory },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {options.slice(0, levels).map(({ key, label, values, disabled }) => (
        <CatalogField key={key} label={label}>
          <select className={catalogInput} value={value[key]} disabled={disabled} onChange={(event) => {
            const next = event.target.value;
            if (key === 'category') onChange({ category: next, subcategory: '', type: '' });
            if (key === 'subcategory') onChange({ ...value, subcategory: next, type: '' });
            if (key === 'type') onChange({ ...value, type: next });
          }}>
            <option value="">请选择</option>
            {value[key] && !values.includes(value[key]) && <option value={value[key]}>{value[key]}</option>}
            {values.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </CatalogField>
      ))}
    </div>
  );
}

export function CatalogBadge({ children, tone = 'default' }: {
  children: ReactNode;
  tone?: keyof typeof uiSurfaces.semantic.badge;
}) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${uiSurfaces.semantic.badge[tone]}`}>
      {children}
    </span>
  );
}
