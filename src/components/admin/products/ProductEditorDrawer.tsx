'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import ProductImage from '@/components/ProductImage';
import { AdminDrawer, adminErrorMessage } from '@/components/admin/workbench';
import { MAX_PRODUCT_IMAGE_CAPTION_LENGTH, MAX_PRODUCT_IMAGES } from '@/lib/product-application-images';
import { isValidProductImageUrl } from '@/lib/productImage';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { CatalogBadge, CatalogField, CategoryFields, catalogAlert, catalogInput, catalogLink, formatMoney, formatQuantity, inventoryHref, storefrontHref } from './catalog-controls';
import type { CatalogMeta, CatalogProductImage, CatalogVariant, PricingMode, ProductDetail, ProductRow } from './types';

const requiredText = { catalogNumber: '货号', name: '产品名称', brand: '品牌' };
const priceLabels = { originalPrice: '目录价', price: '日常售价', costPrice: '进货价', minimumSalePrice: '最低成交价' };
const numericLabels = { ...priceLabels, shippingWeightKg: '计费重量 (kg)', molecularWeight: '分子量 (kDa)', isoelectricPoint: '等电点 (pI)' };
const listLabels = { applications: '应用', reactivity: '反应性', filterTags: '筛选标签', pmids: 'PMID' };
const technicalLabels = {
  leadTime: '货期', storageTemp: '储存温度', storageBuffer: '储存缓冲液', cloneNumber: '克隆号',
  purity: '纯度', concentration: '浓度', target: '靶点', host: '宿主', specificity: '特异性',
  productUsage: '用途', speciesReactivity: '物种反应性', speciesPredicted: '预测物种',
  casNumber: 'CAS 号', cofaUrl: 'CoA 链接', sdsUrl: 'SDS 链接',
};
const textLabels = {
  ...requiredText, ...technicalLabels, category: '一级分类', subcategory: '二级分类', type: '三级分类',
  subBrand: '子品牌', spec: '主商品规格', salesUnit: '销售单位', imageUrl: '主图链接', description: '描述',
};
const productTextKeys = Object.keys(textLabels) as Array<keyof typeof textLabels>;
const numericKeys = Object.keys(numericLabels) as Array<keyof typeof numericLabels>;
const listKeys = Object.keys(listLabels) as Array<keyof typeof listLabels>;
const priceKeys = Object.keys(priceLabels) as Array<keyof typeof priceLabels>;
const imageKindLabels: Record<CatalogProductImage['kind'], string> = { validation: '验证图', packshot: '产品图', gallery: '参考图' };

type TaxDraft = { costTaxBasis: string; costVatRate: string };

function TaxFields({ draft, disabled, change }: {
  draft: TaxDraft;
  disabled: boolean;
  change: (key: keyof TaxDraft, value: string) => void;
}) {
  return <>
    <label className="grid content-start gap-1 text-sm">进价税基
      <select className={`min-h-11 ${catalogInput}`} disabled={disabled} value={draft.costTaxBasis}
        onChange={event => change('costTaxBasis', event.target.value)}>
        <option value="">未设置</option>
        <option value="included">含税进价</option>
        <option value="excluded">未税进价</option>
      </select>
    </label>
    <label className="grid gap-1 text-sm">进价税率
      <input aria-label="进价税率" type="number" min="0" max="1" step="any" placeholder="如 0.13 或 0.06"
        className={`min-h-11 tabular-nums ${catalogInput}`} disabled={disabled} value={draft.costVatRate}
        onChange={event => change('costVatRate', event.target.value)} />
      <span className={`text-xs ${uiSurfaces.textSecondary}`}>用于未税进价折算含税成本及毛利分档</span>
    </label>
  </>;
}

function patchTax(target: Record<string, unknown>, draft: TaxDraft, previous?: TaxDraft) {
  if (draft.costTaxBasis !== (previous?.costTaxBasis ?? '')) target.costTaxBasis = draft.costTaxBasis || null;
  if (draft.costVatRate !== (previous?.costVatRate ?? '')) {
    const rate = readNumber(draft.costVatRate, '进价税率');
    if (rate !== null && rate > 1) throw new Error('进价税率须在 0 到 1 之间。');
    target.costVatRate = rate;
  }
}

type ProductDraft = TaxDraft & Record<keyof typeof textLabels | keyof typeof numericLabels | keyof typeof listLabels, string> & {
  pricingMode: PricingMode;
  isListed: boolean;
  loginOnly: boolean;
  hazardous: boolean;
};

type VariantDraft = TaxDraft & Record<keyof typeof priceLabels | 'catalogNumber' | 'spec' | 'packageType' | 'salesUnit' | 'baseQuantity' | 'shippingWeightKg', string> & {
  key: string;
  id?: string;
  isActive: boolean;
  removed: boolean;
};

type ImageDraft = Pick<CatalogProductImage, 'url' | 'kind' | 'applicationRaw'> & {
  key: string;
  application: string;
  caption: string;
};

type DrawerProps = {
  row?: ProductRow;
  meta: CatalogMeta;
  canWrite: boolean;
  canWritePrices: boolean;
  canReadCost: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>, creating: boolean) => Promise<string | undefined>;
};

function makeDraft(product?: ProductDetail): ProductDraft {
  const fields = Object.fromEntries([...productTextKeys, ...numericKeys].map((key) => [key, String(product?.[key] ?? '')]));
  const lists = Object.fromEntries(listKeys.map((key) => [key, product?.[key]?.join('\n') ?? '']));
  return {
    costTaxBasis: product?.costTaxBasis ?? '', costVatRate: String(product?.costVatRate ?? ''),
    ...fields, ...lists, pricingMode: product?.pricingMode === 'inquiry' ? 'inquiry' : 'fixed',
    isListed: product?.isListed ?? false, loginOnly: product?.loginOnly ?? false, hazardous: product?.hazardous ?? false,
  } as ProductDraft;
}

function makeVariantDraft(key: string, variant?: CatalogVariant): VariantDraft {
  return {
    key, id: variant?.id, catalogNumber: variant?.catalogNumber ?? '', spec: variant?.spec ?? '',
    packageType: variant?.packageType ?? '', salesUnit: variant?.salesUnit ?? '',
    baseQuantity: String(variant?.baseQuantity ?? 1), shippingWeightKg: String(variant?.shippingWeightKg ?? ''), isActive: variant?.isActive ?? true, removed: false,
    price: String(variant?.price ?? ''), originalPrice: String(variant?.originalPrice ?? ''),
    costTaxBasis: variant?.costTaxBasis ?? '', costVatRate: String(variant?.costVatRate ?? ''),
    costPrice: String(variant?.costPrice ?? ''), minimumSalePrice: String(variant?.minimumSalePrice ?? ''),
  };
}

function readNumber(value: string, label: string, required = false, integer = false) {
  if (!value.trim() && !required) return null;
  const number = Number(value);
  if (!value.trim() || !Number.isFinite(number) || number < 0 || (integer && (!Number.isInteger(number) || number < 1))) {
    throw new Error(`${label}请填写${integer ? '大于 0 的整数' : '大于或等于 0 的数值'}。`);
  }
  return number;
}

function buildProductPayload(draft: ProductDraft, previous: ProductDraft, variants: VariantDraft[], original: VariantDraft[], product?: ProductDetail) {
  const payload: Record<string, unknown> = product ? { id: product.id } : {};
  patchTax(payload, draft, previous);
  for (const key of productTextKeys) {
    const value = draft[key].trim();
    if (key in requiredText && !value) throw new Error(`请填写${textLabels[key]}。`);
    if (key === 'imageUrl' && draft[key] !== previous[key] && !/^ *$/.test(draft[key]) && !isValidProductImageUrl(draft[key])) {
      throw new Error('请检查主图链接。');
    }
    if (value !== previous[key].trim()) payload[key] = value || null;
  }
  for (const key of numericKeys) {
    const value = draft[key].trim();
    if (value === previous[key].trim() && (key !== 'price' || product)) continue;
    payload[key] = key === 'price' && !product && draft.pricingMode === 'inquiry' && !value
      ? 0 : readNumber(value, numericLabels[key], key === 'price');
  }
  for (const key of listKeys) {
    if (draft[key] !== previous[key]) payload[key] = draft[key].split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  }
  for (const key of ['isListed', 'loginOnly', 'pricingMode', 'hazardous'] as const) {
    if (!product || draft[key] !== previous[key]) payload[key] = draft[key];
  }
  if (draft.loginOnly && payload.pricingMode !== 'inquiry' && (!product || draft.loginOnly !== previous.loginOnly)) {
    payload.pricingMode = 'inquiry';
  }
  const removedVariantIds = variants.flatMap((variant) => variant.removed && variant.id ? [variant.id] : []);
  const originals = new Map(original.map((variant) => [variant.id, variant]));
  const patches = [];
  for (const variant of variants) {
    if (variant.removed) continue;
    const before = originals.get(variant.id);
    const patch: Record<string, unknown> = variant.id ? { id: variant.id } : {};
    for (const key of ['catalogNumber', 'spec', 'packageType', 'salesUnit'] as const) {
      const value = variant[key].trim();
      if ((key === 'catalogNumber' || key === 'spec') && !value) throw new Error('请填写每条包装的规格货号和规格名称。');
      if (value !== (before?.[key] ?? '').trim()) patch[key] = value || null;
    }
    if (variant.baseQuantity !== (before?.baseQuantity ?? '1')) {
      patch.baseQuantity = readNumber(variant.baseQuantity, '最小单位基数', true, true);
    }
    if (variant.shippingWeightKg.trim() !== (before?.shippingWeightKg ?? '').trim()) {
      const weight = readNumber(variant.shippingWeightKg, '计费重量 (kg)');
      if (weight !== null && weight > 10_000) throw new Error('计费重量 (kg) 须在 0 到 10000 之间。');
      patch.shippingWeightKg = weight;
    }
    for (const key of priceKeys) {
      const value = variant[key].trim();
      if (value !== (before?.[key] ?? '').trim()) patch[key] = readNumber(value, priceLabels[key], key === 'price');
    }
    patchTax(patch, variant, before);
    if (variant.isActive !== (before?.isActive ?? true)) patch.isActive = variant.isActive;
    if (Object.keys(patch).length > (variant.id ? 1 : 0)) patches.push(patch);
  }
  if (patches.length || removedVariantIds.length) {
    payload.variants = patches;
    if (product) payload.removedVariantIds = removedVariantIds;
  }
  return payload;
}

export function ProductEditorDrawer(props: DrawerProps) {
  const { row, onClose } = props;
  const id = row?.id;
  const [retry, setRetry] = useState(0);
  const [detail, setDetail] = useState<{ key: string; product?: ProductDetail; error?: string }>();
  const detailKey = `${id}:${retry}`;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void fetch(`/api/admin/products/${encodeURIComponent(id)}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.product) throw new Error(adminErrorMessage(data?.error, { status: response.status, fallback: '商品详情加载失败。' }));
        if (!controller.signal.aborted) setDetail({ key: detailKey, product: data.product });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setDetail({ key: detailKey, error: adminErrorMessage(error, { fallback: '商品详情加载失败，请重试。' }) });
      });
    return () => controller.abort();
  }, [id, detailKey]);

  if (!row) return <EditorForm {...props} />;
  if (detail?.key === detailKey && detail.product) {
    return <EditorForm {...props} key={id} product={detail.product} />;
  }
  const error = detail?.key === detailKey ? detail.error : undefined;
  return (
    <AdminDrawer open title={row.name} subtitle={row.catalogNumber} onClose={onClose}>
      {error ? (
        <div className="space-y-3">
          <p role="alert" className={catalogAlert}>{error}</p>
          <button type="button" className={uiSurfaces.button} onClick={() => setRetry((value) => value + 1)}>重试</button>
        </div>
      ) : <p role="status" className={uiSurfaces.textSecondary}>正在加载商品详情</p>}
    </AdminDrawer>
  );
}

function EditorForm({
  product, meta, canWrite, canWritePrices, canReadCost, saving, onClose, onSave,
}: DrawerProps & { product?: ProductDetail }) {
  const [initial] = useState(() => makeDraft(product));
  const [initialVariants] = useState(() => product?.variants.map((variant) => makeVariantDraft(variant.id, variant)) ?? []);
  const [initialImages] = useState<ImageDraft[]>(() => product?.images?.map(({ id, url, application, applicationRaw, caption, kind }) => ({
    key: id, url, application: application ?? '', applicationRaw, caption: caption ?? '', kind,
  })) ?? []);
  const [draft, setDraft] = useState(initial);
  const [variants, setVariants] = useState(initialVariants);
  const [images, setImages] = useState(initialImages);
  const [error, setError] = useState<string>();
  const brandList = useId();
  const nextVariant = useRef(0);
  const nextImage = useRef(0);
  const editable = canWrite && !product?.deletedAt;
  const editablePrices = editable && canWritePrices;
  const locked = !editable || saving;
  const imagesChanged = JSON.stringify(images) !== JSON.stringify(initialImages);
  const dirty = imagesChanged || JSON.stringify(draft) !== JSON.stringify(initial) || JSON.stringify(variants) !== JSON.stringify(initialVariants);
  const setField = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) => setDraft((previous) => ({ ...previous, [key]: value }));
  const patchVariant = (key: string, fields: Partial<VariantDraft>) => setVariants((previous) =>
    previous.map((variant) => variant.key === key ? { ...variant, ...fields } : variant),
  );
  const patchImage = (key: string, fields: Partial<Pick<ImageDraft, 'url' | 'application' | 'caption' | 'kind'>>) => setImages((previous) =>
    previous.map((image) => image.key === key ? { ...image, ...fields } : image),
  );

  function moveImage(key: string, step: -1 | 1) {
    setImages((previous) => {
      const index = previous.findIndex((image) => image.key === key);
      const target = index + step;
      if (index < 0 || target < 0 || target >= previous.length) return previous;
      const reordered = [...previous];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
  }

  async function save() {
    setError(undefined);
    let payload;
    try {
      payload = buildProductPayload(draft, initial, variants, initialVariants, product);
      if (imagesChanged) {
        payload.images = images.map(({ url, application, applicationRaw, caption, kind }, index) => {
          if (!isValidProductImageUrl(url)) throw new Error(`请检查第 ${index + 1} 张图片的链接。`);
          return { url: url.trim(), application: application.trim() || null, applicationRaw, caption: caption.trim() || null, kind };
        });
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : '请检查商品字段。');
      return;
    }
    setError(await onSave(payload, !product));
  }

  function textField(key: keyof typeof textLabels, multiline = false) {
    return (
      <CatalogField key={key} label={textLabels[key]}>
        {multiline ? (
          <textarea rows={3} className={catalogInput} value={draft[key]} onChange={(event) => setField(key, event.target.value)} />
        ) : (
          <input
            className={catalogInput} value={draft[key]} list={key === 'brand' ? brandList : undefined} required={key in requiredText}
            onChange={(event) => setField(key, event.target.value)}
          />
        )}
      </CatalogField>
    );
  }

  function numberField(key: keyof typeof numericLabels, disabled = false) {
    return (
      <CatalogField key={key} label={numericLabels[key]}>
        <input
          type="number" min="0" step="any" disabled={disabled} className={catalogInput} value={draft[key]}
          onChange={(event) => setField(key, event.target.value)}
        />
      </CatalogField>
    );
  }

  const currentPromotions = product?.activePromotions ?? [];
  const tabs = [
    {
      id: 'basic', label: '基础与上架',
      content: (
        <fieldset disabled={locked} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {textField('catalogNumber')}
            {textField('name')}
            {textField('brand')}
            <datalist id={brandList}>{meta.brands.map((brand) => <option key={brand} value={brand} />)}</datalist>
            {textField('subBrand')}
            {textField('spec')}
            {textField('salesUnit')}
          </div>
          <CategoryFields categories={meta.categories} value={draft} onChange={(placement) => setDraft((previous) => ({ ...previous, ...placement }))} />
          <div className="flex flex-wrap gap-5">
            <label className="flex min-h-11 items-center gap-2">
              <input role="switch" type="checkbox" checked={draft.isListed} onChange={(event) => setField('isListed', event.target.checked)} />商品上架
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={draft.hazardous} onChange={(event) => setField('hazardous', event.target.checked)} />危险化学品
            </label>
            <label className="inline-flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.loginOnly} onChange={(event) => {
                const checked = event.target.checked;
                setField('loginOnly', checked);
                if (checked) setField('pricingMode', 'inquiry');
              }} />仅正式会员可见（禁搜/noindex/仅询价）
            </label>
          </div>
          {textField('imageUrl')}
          <section aria-label="应用场景图片" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>应用场景图片</h3>
              {editable && (
                <button type="button" disabled={images.length >= MAX_PRODUCT_IMAGES} className={`min-h-[44px] ${uiSurfaces.buttonSecondary}`} onClick={() => {
                  const image: ImageDraft = { key: `new-image-${nextImage.current++}`, url: '', application: '', applicationRaw: null, caption: '', kind: 'validation' };
                  setImages((previous) => [...previous, image]);
                }}>添加图片</button>
              )}
            </div>
            {images.length === 0 ? <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂无图片</p> : (
              <ul className="space-y-3">
                {images.map((image, index) => (
                  <li key={image.key} className={`space-y-2 rounded-lg p-3 ${uiSurfaces.toolbar}`}>
                    <div className="flex items-end gap-2">
                      {isValidProductImageUrl(image.url) && (
                        <div className={`relative size-11 shrink-0 overflow-hidden rounded ${uiSurfaces.bgContainer}`}>
                          <ProductImage product={{ imageUrl: image.url }} alt={image.caption || image.application} sizes="44px" className="object-contain" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <CatalogField label="图片链接">
                          <input className={catalogInput} value={image.url} onChange={(event) => patchImage(image.key, { url: event.target.value })} />
                        </CatalogField>
                      </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <CatalogField label="应用">
                        <input className={catalogInput} value={image.application} onChange={(event) => patchImage(image.key, { application: event.target.value })} />
                      </CatalogField>
                      <CatalogField label="图片类型">
                        <select className={catalogInput} value={image.kind} onChange={(event) => patchImage(image.key, { kind: event.target.value as ImageDraft['kind'] })}>
                          {Object.entries(imageKindLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                        </select>
                      </CatalogField>
                    </div>
                    <CatalogField label="图注">
                      <textarea rows={2} maxLength={MAX_PRODUCT_IMAGE_CAPTION_LENGTH} className={catalogInput} value={image.caption} onChange={(event) => patchImage(image.key, { caption: event.target.value })} />
                    </CatalogField>
                    {editable && (
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button type="button" className={`min-h-[44px] ${uiSurfaces.buttonGhost}`} disabled={index === 0} onClick={() => moveImage(image.key, -1)}>上移</button>
                        <button type="button" className={`min-h-[44px] ${uiSurfaces.buttonGhost}`} disabled={index === images.length - 1} onClick={() => moveImage(image.key, 1)}>下移</button>
                        <button type="button" className={`min-h-[44px] ${uiSurfaces.buttonDanger}`} onClick={() => setImages((previous) => previous.filter(({ key }) => key !== image.key))}>移除</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {textField('description', true)}
          {product?.isListed && !product.deletedAt && !product.hazardous && (
            <Link href={storefrontHref(product.id)} target="_blank" rel="noreferrer" className={catalogLink}>在前台查看商品</Link>
          )}
        </fieldset>
      ),
    },
    {
      id: 'prices', label: '价格与活动',
      content: (
        <div className="space-y-5">
          <fieldset disabled={locked || !editablePrices} className="grid gap-3 sm:grid-cols-2">
            <CatalogField label="定价模式">
              <select value={draft.pricingMode} className={catalogInput} onChange={(event) => setField('pricingMode', event.target.value as PricingMode)}>
                <option value="fixed">固定价</option>
                <option value="inquiry">仅询价</option>
              </select>
            </CatalogField>
            {priceKeys.filter((key) => key !== 'costPrice' || canReadCost).map((key) => numberField(key))}
            {canReadCost && <TaxFields draft={draft} disabled={!editablePrices} change={setField} />}
          </fieldset>
          {canReadCost && product && (
            <section className={`space-y-2 rounded-lg p-3 ${uiSurfaces.toolbar}`}>
              <h3 className={`font-semibold ${uiSurfaces.titleText}`}>内部供货条款</h3>
              {product.priceBreaks?.length ? (
                <ul className="space-y-2 text-sm">
                  {product.priceBreaks.map((term) => (
                    <li key={term.id}>{[term.label, `${term.baseQuantity}${term.salesUnit ?? ' 件'}`, term.costAmount == null ? null : formatMoney(term.costAmount), term.source, term.sourceSheet].filter(Boolean).join(' · ')}</li>
                  ))}
                </ul>
              ) : <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂无供货条款。</p>}
            </section>
          )}
          <section className={`space-y-2 rounded-lg p-3 ${uiSurfaces.toolbar}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className={`font-semibold ${uiSurfaces.titleText}`}>当前参与的促销活动</h3>
              <Link className={catalogLink} href="/admin/promotions">前往促销活动</Link>
            </div>
            {currentPromotions.length ? <ul className="space-y-2">
              {currentPromotions.map((promotion) => (
                <li key={promotion.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <CatalogBadge tone={promotion.state === 'scheduled' ? 'info' : 'success'}>
                    {promotion.state === 'scheduled' ? '待生效' : '生效中'}
                  </CatalogBadge>
                  <span>{promotion.name}</span>
                  <span className={uiSurfaces.textSecondary}>
                    {[promotion.includesProduct && '商品', ...promotion.variantIds.map((id) =>
                      product?.variants.find((variant) => variant.id === id)?.catalogNumber ?? '规格',
                    )].filter(Boolean).join(' / ')}
                  </span>
                </li>
              ))}
            </ul> : <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂无生效中或待生效的活动。</p>}
          </section>
        </div>
      ),
    },
    {
      id: 'packages', label: '包装规格', badge: variants.filter((variant) => !variant.removed).length,
      content: (
        <div className="space-y-4">
          {variants.map((variant, index) => {
            const account = product?.inventoryAccounts?.find((item) => item.variantId === variant.id);
            if (variant.removed) return (
              <div key={variant.key} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 ${uiSurfaces.toolbar}`}>
                <span>待移除 {variant.catalogNumber} · {variant.spec}</span>
                <button className={uiSurfaces.button} type="button" disabled={locked} onClick={() => patchVariant(variant.key, { removed: false })}>撤销移除</button>
              </div>
            );
            const variantLabels = { catalogNumber: '规格货号', spec: '规格名称', salesUnit: '销售单位', baseQuantity: '最小单位基数', shippingWeightKg: '计费重量 (kg)' };
            return (
              <fieldset key={variant.key} disabled={locked} className={`space-y-3 rounded-lg p-4 ${uiSurfaces.toolbar}`}>
                <legend className={`px-1 text-sm font-semibold ${uiSurfaces.titleText}`}>包装 {index + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(variantLabels) as Array<keyof typeof variantLabels>).map((key) => (
                    <CatalogField key={key} label={variantLabels[key]}>
                      <input
                        className={catalogInput} type={key === 'baseQuantity' || key === 'shippingWeightKg' ? 'number' : 'text'}
                        min={key === 'baseQuantity' ? 1 : key === 'shippingWeightKg' ? 0 : undefined}
                        step={key === 'shippingWeightKg' ? 'any' : undefined}
                        placeholder={key === 'shippingWeightKg' ? '留空则按规格估算' : undefined}
                        value={variant[key]} onChange={(event) => patchVariant(variant.key, { [key]: event.target.value })}
                      />
                    </CatalogField>
                  ))}
                  <CatalogField label="包装类型">
                    <select className={catalogInput} value={variant.packageType} onChange={(event) => patchVariant(variant.key, { packageType: event.target.value })}>
                      <option value="">普通规格</option><option value="box">盒装</option><option value="case">整箱</option><option value="tier">阶梯包装</option>
                    </select>
                  </CatalogField>
                  <label className="flex min-h-11 items-center gap-2 self-end">
                    <input role="switch" type="checkbox" checked={variant.isActive} onChange={(event) => patchVariant(variant.key, { isActive: event.target.checked })} />启用规格
                  </label>
                  {canReadCost && <TaxFields draft={variant} disabled={!editablePrices}
                    change={(key, value) => patchVariant(variant.key, { [key]: value })} />}
                  {priceKeys.filter((key) => key !== 'costPrice' || canReadCost).map((key) => (
                    <CatalogField key={key} label={priceLabels[key]}>
                      <input type="number" min="0" step="any" className={catalogInput} disabled={!editablePrices} value={variant[key]} onChange={(event) => patchVariant(variant.key, { [key]: event.target.value })} />
                    </CatalogField>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {variant.id && (
                    <Link href={inventoryHref(initialVariants.find((entry) => entry.id === variant.id)?.catalogNumber ?? variant.catalogNumber)} className={catalogLink}>
                      {account ? `规格库存 · 可用 ${formatQuantity(account.availableQuantity)}` : '规格库存'}
                    </Link>
                  )}
                  {editablePrices && (
                    <button type="button" className={uiSurfaces.button} onClick={() => variant.id
                      ? patchVariant(variant.key, { removed: true })
                      : setVariants((previous) => previous.filter((entry) => entry.key !== variant.key))}>移除规格</button>
                  )}
                </div>
              </fieldset>
            );
          })}
          {editablePrices && <button type="button" className={uiSurfaces.button} disabled={locked} onClick={() => {
            const variant = makeVariantDraft(`new-${++nextVariant.current}`);
            setVariants((previous) => [...previous, variant]);
          }}>新增规格</button>}
        </div>
      ),
    },
    {
      id: 'technical', label: '专业属性与文档',
      content: (
        <div className="space-y-4">
          {product && (
            <section className={`space-y-2 rounded-lg p-3 text-sm ${uiSurfaces.toolbar}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className={`font-semibold ${uiSurfaces.titleText}`}>库存摘要</h3>
                <Link className={catalogLink} href={inventoryHref(product.catalogNumber)}>前往库存与批次</Link>
              </div>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {([
                  ['实物', product.inventory.actualQuantity], ['可用', product.inventory.availableQuantity],
                  ['预留', product.inventory.reservedQuantity], ['在途', product.inventory.inboundQuantity],
                  ['已出库', product.inventory.shippedQuantity],
                ] as const).map(([label, quantity]) => (
                  <div key={label} className="flex gap-2"><dt>{label}</dt><dd className="font-semibold tabular-nums">{formatQuantity(quantity)}</dd></div>
                ))}
              </dl>
              {product.inventory.source === 'legacy' && <p className={uiSurfaces.textSecondary}>尚无库存账户，显示商品库存记录。</p>}
            </section>
          )}
          <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(technicalLabels) as Array<keyof typeof technicalLabels>).map((key) => textField(key, key === 'storageBuffer' || key === 'productUsage'))}
            {numberField('shippingWeightKg')}
            {numberField('molecularWeight')}
            {numberField('isoelectricPoint')}
            {listKeys.map((key) => (
              <CatalogField key={key} label={listLabels[key]}>
                <textarea rows={2} placeholder="每行一项" className={catalogInput} value={draft[key]} onChange={(event) => setField(key, event.target.value)} />
              </CatalogField>
            ))}
          </fieldset>
        </div>
      ),
    },
  ];
  return (
    <AdminDrawer
      open width="xl" title={product?.name ?? '新增商品'} subtitle={product?.catalogNumber}
      onClose={() => { if (!saving) onClose(); }} onDirtyClose={saving ? () => {} : undefined}
      tabs={tabs} dirty={editable && dirty}
      footer={editable && (
        <div className="w-full space-y-2">
          {error && <p role="alert" className={catalogAlert}>{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={uiSurfaces.buttonPrimary} disabled={saving || Boolean(product && !dirty)} onClick={() => void save()}>
              {saving ? '保存中…' : '保存商品'}
            </button>
          </div>
        </div>
      )}
    />
  );
}
