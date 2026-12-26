'use client';

import { useEffect, useState } from 'react';
import { AdminDrawer, AdminFilterBar, AdminPagination, adminErrorMessage, useAdminMfaAction } from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

type ProductSearchRow = {
  id: string;
  catalogNumber: string;
  name: string;
  brand: string;
  spec?: string | null;
  salesUnit?: string | null;
  variants?: ProductVariant[];
};

type ProductVariant = {
  id: string;
  catalogNumber: string;
  spec: string;
  salesUnit?: string | null;
};

type SearchResponse = { products: ProductSearchRow[]; pagination?: { total: number }; error?: unknown };
type WriteResponse = { status: number; error?: unknown; data?: Record<string, unknown> | null };

const receiptTypes = [
  ['purchase', '采购入库'],
  ['return', '退货入库'],
  ['surplus', '盘盈入库'],
] as const;
const inputClass = `${uiSurfaces.input} w-full`;
const buttonClass = `${uiSurfaces.button} min-h-11`;
const primaryButtonClass = `${uiSurfaces.buttonPrimary} min-h-11`;

function errorText(error: unknown, status: number, fallback: string) {
  return adminErrorMessage(error, { status, fallback });
}

async function parseResponse(response: Response): Promise<WriteResponse> {
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  return { status: response.status, error: data?.error, data };
}

function expiredDate(value: string) {
  if (!value) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() < Date.now();
}

export type OwnReceiptModalProps = {
  onClose: () => void;
  onReceived: (accountId: string) => void;
};

export function OwnReceiptModal({ onClose, onReceived }: OwnReceiptModalProps) {
  const [query, setQuery] = useState({ search: '', page: 1, pageSize: 20 });
  const [result, setResult] = useState<{ key: string; data?: SearchResponse; error?: string }>();
  const [retry, setRetry] = useState(0);
  const [selectedProduct, setSelectedProduct] = useState<ProductSearchRow | null>(null);
  const hasCatalogDetail = Array.isArray(selectedProduct?.variants);
  const [variantId, setVariantId] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [quantity, setQuantity] = useState('');
  const [receiptType, setReceiptType] = useState('purchase');
  const [supplierRef, setSupplierRef] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [allowQuarantinedExpired, setAllowQuarantinedExpired] = useState(false);
  const [expiredOverrideRequired, setExpiredOverrideRequired] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const { show } = useToast();
  const { search, page, pageSize } = query;
  const params = new URLSearchParams({ search: search.trim(), page: String(page), pageSize: String(pageSize) });
  const listUrl = search.trim() ? `/api/admin/inventory/catalog?${params}` : '';
  const requestKey = `${retry}/${listUrl}`;
  const currentResult = result?.key === requestKey ? result : undefined;
  const products = currentResult?.data?.products ?? [];
  const productTotal = currentResult?.data?.pagination?.total ?? products.length;

  useEffect(() => {
    if (!listUrl) return;
    const controller = new AbortController();
    const fallback = '目录商品搜索失败，请重试。';
    async function load() {
      try {
        const response = await fetch(listUrl, { cache: 'no-store', signal: controller.signal });
        const data = await response.json().catch(() => null) as SearchResponse | null;
        if (controller.signal.aborted) return;
        if (!response.ok || !Array.isArray(data?.products)) {
          setResult({ key: requestKey, error: errorText(data?.error, response.status, fallback) });
          return;
        }
        const lastPage = Math.max(1, Math.ceil((data.pagination?.total ?? data.products.length) / pageSize));
        if (page > lastPage) {
          setQuery((previous) => ({ ...previous, page: lastPage }));
          return;
        }
        setResult({ key: requestKey, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key: requestKey, error: fallback });
      }
    }
    void load();
    return () => controller.abort();
  }, [listUrl, page, pageSize, requestKey]);

  function selectProduct(product: ProductSearchRow) {
    setSelectedProduct(product);
    setVariantId('');
    setError('');
    resetExpiredOverride();
  }

  function resetExpiredOverride() {
    setAllowQuarantinedExpired(false);
    setExpiredOverrideRequired(false);
  }

  async function receive() {
    setError('');
    if (!selectedProduct || !hasCatalogDetail) { setError('请选择商品。'); return; }
    const amount = Number(quantity);
    if (!batchNumber.trim()) { setError('请填写批次号。'); return; }
    if (!Number.isSafeInteger(amount) || amount < 1) { setError('入库数量须为正整数。'); return; }
    if (!reason.trim()) { setError('请填写入库原因。'); return; }
    const isExpired = expiredDate(expiryDate);
    if ((isExpired || expiredOverrideRequired) && !allowQuarantinedExpired) { setError('该有效期已过期，请确认隔离入库。'); return; }
    setSaving(true);
    try {
      const result = await runWithMfa(async (stepUpToken) => {
        const response = await fetch('/api/admin/inventory', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: selectedProduct.id,
            variantId: variantId || null,
            batchNumber: batchNumber.trim(), quantity: amount, receiptType,
            supplierRef: supplierRef.trim() || null, expiryDate: expiryDate || null,
            allowQuarantinedExpired, reason: reason.trim(),
            ...(stepUpToken ? { stepUpToken } : {}),
          }),
        });
        return parseResponse(response);
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') { setError(result.message); return; }
      if (result.response.status >= 400) {
        const expired = result.response.data?.code === 'EXPIRED_BATCH' || result.response.error === 'EXPIRED_BATCH';
        if (expired) setExpiredOverrideRequired(true);
        const message = expired ? '该批次已过期，请确认隔离入库。' : errorText(result.response.error, result.response.status, '入库失败，请重试。'); setError(message); show(message, 'error'); return;
      }
      const accountId = typeof result.response.data?.account === 'object' && result.response.data.account !== null && 'id' in result.response.data.account
        ? String((result.response.data.account as { id: unknown }).id) : '';
      if (!accountId) { setError('入库已提交，但未返回库存账户，请刷新后确认。'); return; }
      show('批次已入库', 'success');
      onReceived(accountId);
    } catch { setError('入库失败，请检查网络后重试。'); show('入库失败，请检查网络后重试。', 'error'); }
    finally { setSaving(false); }
  }

  function requestClose() {
    if (saving || mfaPending) { show('入库操作进行中，请等待完成。', 'info'); return; }
    onClose();
  }

  const isExpired = expiredDate(expiryDate);
  const variants = selectedProduct?.variants ?? [];

  return (
    <>
      <AdminDrawer open width="lg" title="批次入库" subtitle="选择目录商品后新增自有现货批次" onClose={requestClose}>
        <fieldset disabled={saving || mfaPending} className="min-w-0 space-y-5">
          {error && <p role="alert" className={`rounded-lg border px-3 py-2 text-sm ${uiSurfaces.statusError}`}>{error}</p>}
          <section className={`space-y-3 rounded-brand-lg p-4 ${uiSurfaces.panel}`}>
            <h3 className={`font-medium ${uiSurfaces.titleText}`}>选择目录商品</h3>
            <AdminFilterBar
              value={search}
              onSearch={(search) => setQuery((previous) => ({ ...previous, search, page: 1 }))}
              searchLabel="搜索商品或规格货号"
              placeholder="商品名称、品牌、货号或规格货号"
            />
            {listUrl && !currentResult && <p role="status" className={uiSurfaces.textSecondary}>正在搜索商品</p>}
            {currentResult?.error && (
              <div role="alert" className={`flex flex-wrap items-center gap-2 ${uiSurfaces.statusError}`}>
                {currentResult.error}
                <button type="button" className={buttonClass} onClick={() => setRetry((value) => value + 1)}>重试</button>
              </div>
            )}
            {currentResult?.data && products.length === 0 && <p className={uiSurfaces.textSecondary}>没有找到匹配的目录商品。</p>}
            {products.length > 0 && (
              <ul className={`max-h-56 divide-y overflow-y-auto rounded-lg border ${uiSurfaces.border}`}>
                {products.map((product) => (
                  <li key={product.id}>
                    <button type="button" aria-pressed={selectedProduct?.id === product.id}
                      className={`w-full px-3 py-3 text-left ${uiSurfaces.buttonGhost}`} onClick={() => void selectProduct(product)}>
                      <span className={`font-medium ${uiSurfaces.titleText}`}>{product.catalogNumber} · {product.name}</span>
                      <span className={`block text-xs ${uiSurfaces.textSecondary}`}>
                        {[product.brand, product.spec, product.variants?.length ? `${product.variants.length} 个规格` : null].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {productTotal > pageSize && (
              <AdminPagination page={page} pageSize={pageSize} total={productTotal}
                onPageChange={(page) => setQuery((previous) => ({ ...previous, page }))}
                onPageSizeChange={(pageSize) => setQuery((previous) => ({ ...previous, page: 1, pageSize }))} />
            )}
            {selectedProduct && <div className={`rounded-lg p-3 ${uiSurfaces.toolbar}`}><p className={`font-medium ${uiSurfaces.titleText}`}>{selectedProduct.catalogNumber} · {selectedProduct.name}</p><p className={`text-sm ${uiSurfaces.textSecondary}`}>{selectedProduct.brand}</p></div>}
          </section>
          {selectedProduct && (
            <section className={`space-y-4 rounded-brand-lg p-4 ${uiSurfaces.panel}`}>
              <h3 className={`font-medium ${uiSurfaces.titleText}`}>入库信息</h3>
              {!hasCatalogDetail && <p role="alert" className={uiSurfaces.statusError}>目录商品缺少规格信息，请刷新后重试。</p>}
              {hasCatalogDetail && variants.length > 0 && <label className={`block text-sm ${uiSurfaces.textSecondary}`}>规格
                <select aria-label="规格" value={variantId} onChange={(event) => { setVariantId(event.target.value); resetExpiredOverride(); }} className={`mt-1 ${inputClass}`}>
                  <option value="">商品主账户（不指定规格）</option>
                  {variants.map((variant) => <option key={variant.id} value={variant.id}>{variant.catalogNumber} · {variant.spec}{variant.salesUnit ? ` · ${variant.salesUnit}` : ''}</option>)}
                </select>
              </label>}
              {hasCatalogDetail && variants.length === 0 && <p className={`text-sm ${uiSurfaces.textSecondary}`}>该商品没有独立规格，将写入商品主账户。</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={`text-sm ${uiSurfaces.textSecondary}`}>批次号<input aria-label="批次号" required value={batchNumber} onChange={(event) => { setBatchNumber(event.target.value); resetExpiredOverride(); }} className={`mt-1 ${inputClass}`} /></label>
                <label className={`text-sm ${uiSurfaces.textSecondary}`}>入库数量<input aria-label="入库数量" required type="number" min={1} step={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} className={`mt-1 ${inputClass}`} /></label>
                <label className={`text-sm ${uiSurfaces.textSecondary}`}>入库类型<select aria-label="入库类型" value={receiptType} onChange={(event) => setReceiptType(event.target.value)} className={`mt-1 ${inputClass}`}>{receiptTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label className={`text-sm ${uiSurfaces.textSecondary}`}>供应商 ref（可选）<input aria-label="供应商 ref" value={supplierRef} onChange={(event) => setSupplierRef(event.target.value)} className={`mt-1 ${inputClass}`} /></label>
                <label className={`text-sm ${uiSurfaces.textSecondary}`}>有效期（可选）<input aria-label="有效期" type="date" value={expiryDate} onChange={(event) => { setExpiryDate(event.target.value); if (!expiredDate(event.target.value)) { setAllowQuarantinedExpired(false); setExpiredOverrideRequired(false); } }} className={`mt-1 ${inputClass}`} /></label>
              </div>
              {(isExpired || expiredOverrideRequired) && <label className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm ${uiSurfaces.statusWarning}`}><input type="checkbox" aria-label="允许过期批次隔离入库" checked={allowQuarantinedExpired} onChange={(event) => setAllowQuarantinedExpired(event.target.checked)} />允许过期批次隔离入库</label>}
              <label className={`block text-sm ${uiSurfaces.textSecondary}`}>入库原因（必填）<textarea aria-label="入库原因" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} className={`mt-1 ${inputClass}`} placeholder="采购到货、退货验收或盘盈说明" /></label>
              <div className="flex flex-wrap justify-end gap-2"><button type="button" className={buttonClass} disabled={saving || mfaPending} onClick={requestClose}>取消</button><button type="button" className={primaryButtonClass} disabled={saving || mfaPending || !hasCatalogDetail} onClick={() => void receive()}>{saving || mfaPending ? '提交中…' : '确认入库'}</button></div>
            </section>
          )}
        </fieldset>
      </AdminDrawer>
      {mfaDialog}
    </>
  );
}

export default OwnReceiptModal;
