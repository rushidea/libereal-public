'use client';

import { useId, useState, type FormEvent } from 'react';
import { AdminDrawer } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { usePointsMutation } from './points-workbench-requests';
import { pointsField, pointsInput, pointsPrimaryButton, productCategories, workbenchErrorBox, workbenchSubtleBox } from './points-styles';
import type { PointsProduct } from './types';

function readMetadata(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return {};
  try {
    const metadata: unknown = JSON.parse(raw);
    return metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function productDraft(product: PointsProduct | null) {
  const metadata = readMetadata(product?.metadata);
  const items: unknown[] = Array.isArray(metadata?.variants) ? metadata.variants : [];
  const variants = Array.from({ length: Math.max(3, items.length) }, (_, index) => {
    const item = items[index];
    const fields = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    return {
      name: typeof fields.name === 'string' ? fields.name : '',
      cost: typeof fields.cost === 'number' || typeof fields.cost === 'string' ? String(fields.cost) : '',
    };
  });
  return {
    name: product?.name ?? '',
    description: product?.description ?? '',
    category: product?.category ?? 'tool',
    imageUrl: product?.imageUrl ?? '',
    pointsCost: product ? String(product.pointsCost) : '',
    stock: String(product?.stock ?? -1),
    variants,
  };
}

function integerInRange(value: string, min: number) {
  return /^-?\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= 2_147_483_647;
}

export function ProductEditDrawer({ product, canWrite, onClose, onSaved }: {
  product: PointsProduct | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [initial] = useState(() => productDraft(product));
  const [form, setForm] = useState(initial);
  const { mutate, error, setError, saving, mfaDialog } = usePointsMutation();
  const metadata = readMetadata(product?.metadata);
  const variantsDirty = JSON.stringify(form.variants) !== JSON.stringify(initial.variants);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const filledVariantCosts = form.variants
    .map(({ name, cost }) => ({ name: name.trim(), cost: cost.trim() }))
    .filter(({ name, cost }) => name && integerInRange(cost, 1))
    .map(({ cost }) => Number(cost));
  const minVariantCost = filledVariantCosts.length > 0 ? Math.min(...filledVariantCosts) : null;
  const hasBaseMismatch = minVariantCost !== null && integerInRange(form.pointsCost, 1) && Number(form.pointsCost) !== minVariantCost;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !canWrite) return;
    const { name, pointsCost, stock, category, description, imageUrl, variants } = form;
    if (!name.trim() || !integerInRange(pointsCost, 1) || !integerInRange(stock, -1)) {
      setError('请填写名称、正整数积分和不小于 -1 的整数库存。');
      return;
    }
    const filled = variants.filter(({ name, cost }) => name.trim() || cost.trim());
    if (variantsDirty && filled.some(({ name, cost }) => !name.trim() || !integerInRange(cost, 1))) {
      setError('每个启用的规格都需要填写名称和正整数积分。');
      return;
    }
    const path = '/api/admin/points/products';
    const result = await mutate(product ? `${path}/${encodeURIComponent(product.id)}` : path, product ? 'PATCH' : 'POST', {
      name: name.trim(), category: product?.category === category ? undefined : category, description: description.trim() || null, imageUrl: imageUrl.trim() || null,
      pointsCost: Number(pointsCost), stock: Number(stock),
      ...(variantsDirty && metadata && {
        metadata: { ...metadata, variants: filled.map(({ name, cost }) => ({ name: name.trim(), cost: Number(cost) })) },
      }),
    }, '保存礼遇失败，请重试。');
    if (result) onSaved();
  }

  return (
    <>
      <AdminDrawer open title={product ? '编辑礼遇' : '新增礼遇'} dirty={dirty && !saving}
        onClose={() => { if (!saving) onClose(); }}
        footer={<div className="flex justify-end">
          <button type="submit" form={formId} className={pointsPrimaryButton} disabled={saving || !canWrite}>保存礼遇</button>
        </div>}>
        <form id={formId} className="space-y-4" onSubmit={save}>
          <fieldset className="space-y-3" disabled={saving || !canWrite}>
            <label className={pointsField}>礼遇名称
              <input className={pointsInput} required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label className={pointsField}>描述
              <textarea className={pointsInput} rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>
              所有兑换标价均以绿色积分计（100 绿分 = 1 元，例如 30 元礼品请填写 3000）。
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={pointsField}>商品分类
                <select className={pointsInput} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                  {!productCategories.some(({ value }) => value === form.category) &&
                    <option value={form.category}>{form.category}</option>}
                  {productCategories.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className={pointsField}>兑换积分
                <input type="number" className={pointsInput} required min={1} max={2147483647} value={form.pointsCost}
                  onChange={(event) => setForm({ ...form, pointsCost: event.target.value })} />
              </label>
              <label className={pointsField}>库存（-1 表示不限量）
                <input type="number" className={pointsInput} required min={-1} max={2147483647} value={form.stock}
                  onChange={(event) => setForm({ ...form, stock: event.target.value })} />
              </label>
              <label className={pointsField}>图片 URL
                <input className={pointsInput} value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} />
              </label>
            </div>
            {metadata ? <fieldset className="space-y-2 border-t border-[var(--brand-color-hairline)] pt-3">
              <legend className={`text-sm font-medium ${uiSurfaces.titleText}`}>规格选项</legend>
              <p className={`text-sm ${uiSurfaces.textSecondary}`}>启用规格后，兑换将按所选规格扣除绿色积分。两个字段留空可移除该规格。</p>
              {hasBaseMismatch && minVariantCost !== null && (
                <p className={`text-xs ${uiSurfaces.statusError} tabular-nums`}>
                  提示：建议主价与最低规格价（{minVariantCost.toLocaleString('zh-CN')} 绿分）保持一致，便于前台排序与列表展示。
                </p>
              )}
              {form.variants.map((variant, index) => (
                <div key={index} className="grid grid-cols-2 gap-2 tabular-nums">
                  <label className={pointsField}>规格 {index + 1} 名称
                    <input className={pointsInput} value={variant.name} onChange={(event) => setForm({
                      ...form, variants: form.variants.map((item, i) => i === index ? { ...item, name: event.target.value } : item),
                    })} />
                  </label>
                  <label className={pointsField}>规格 {index + 1} 积分
                    <input type="number" className={pointsInput} min={1} max={2147483647} value={variant.cost}
                      onChange={(event) => setForm({
                        ...form, variants: form.variants.map((item, i) => i === index ? { ...item, cost: event.target.value } : item),
                      })} />
                  </label>
                </div>
              ))}
            </fieldset> : <p className={workbenchSubtleBox}>现有规格资料格式无法读取。可以保存基本资料，规格编辑暂不可用。</p>}
          </fieldset>
          {error && <p role="alert" className={workbenchErrorBox}>{error}</p>}
        </form>
      </AdminDrawer>
      {mfaDialog}
    </>
  );
}
