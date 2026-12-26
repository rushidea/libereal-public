'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle, ChevronRight, CreditCard, MapPin, Package, Plus, Trash2, Users, Zap } from 'lucide-react';
import { isAdminMfaStepUpResponse, useAdminMfaStepUp } from '@/components/admin/AdminMfaStepUpDialog';
import { AdminOrderProductPicker, type PickedOrderCatalogLine } from '@/components/admin/orders/AdminOrderProductPicker';
import { AdminPageHeader } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { useCart } from '@/context/CartContext';
import { useToast } from '@/context/ToastContext';
import {
  ADMIN_PROXY_ORDER_PATH,
  adminProxyOrderErrorMessage,
  buildAdminProxyOrderBody,
  proxyOrderCheckoutCharges,
  type AdminProxyOrderItem,
} from '@/data/admin-proxy-order';
import { parseNonNegativeMoney } from '@/lib/admin-order-create';
import type { ShippingItemInput } from '@/lib/checkout-shipping';
import { formatOrderPaymentMethod, ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface Address {
  id: string;
  userId?: string;
  name: string;
  phone: string;
  address: string;
  label?: string | null;
  institution: string | null;
  isDefault: number;
}

interface Customer {
  id: string;
  name: string | null;
  email: string;
  phone?: string | null;
  institution: string | null;
  addresses: Address[];
}

interface DraftOrderLine extends AdminProxyOrderItem {
  variantId?: string | null;
  unit?: string | null;
  category?: string | null;
  subcategory?: string | null;
  storageTemp?: string | null;
  shippingWeightKg?: number | null;
  packageType?: string | null;
  cartKey?: string | null;
  needsPriceResolution?: boolean;
}

const PAYMENT_METHODS = ORDER_PAYMENT_METHODS.map((method) => ({
  value: method.value,
  label: method.label,
  desc: method.description,
}));

function finitePositiveOrZero(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function buildInitialDraftLines(
  cartItems: Array<{ isQuickOrder?: boolean; product?: unknown; quantity: number }>,
): DraftOrderLine[] {
  const productCartItems = cartItems.filter((item) => !item.isQuickOrder);
  return productCartItems.map((raw) => {
    const item = raw as unknown as {
      product: {
        id: string;
        name: string;
        brand: string;
        catalogNumber: string;
        spec?: string | null;
        price?: number | null;
        promotionalPrice?: number | null;
      };
      quantity: number;
    };
    const resolvedPrice = finitePositiveOrZero(item.product.promotionalPrice) ?? finitePositiveOrZero(item.product.price);
    return {
      productId: item.product.id,
      name: item.product.name,
      brand: item.product.brand,
      catalogNumber: item.product.catalogNumber,
      spec: item.product.spec ?? null,
      price: resolvedPrice ?? 0,
      quantity: Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1,
      shippedQty: 0,
      leadTime: null,
      status: 'pending',
      cartKey: item.product.id,
      needsPriceResolution: resolvedPrice === null,
    };
  });
}

export default function NewOrderPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const { items: cartItems, removeItem } = useCart();
  const { show } = useToast();
  const { begin: beginMfaStepUp, dialog: mfaDialog } = useAdminMfaStepUp();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<Address | null>(null);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [manualShippingInput, setManualShippingInput] = useState<string | null>(null);
  const [draftLines, setDraftLines] = useState<DraftOrderLine[]>(() => buildInitialDraftLines(cartItems));
  const priceResolvedRef = useRef(false);
  const [showPicker, setShowPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);

  // Initial customer load (calls /api/admin/customers with no query first)
  useEffect(() => {
    let active = true;
    const trimmed = customerSearch.trim();
    const url = trimmed
      ? `/api/admin/customers?q=${encodeURIComponent(trimmed)}&limit=50`
      : '/api/admin/customers';
    const timer = window.setTimeout(() => {
      setCustomersLoading(true);
      fetch(url)
        .then((r) => (r.ok ? r.json() : { customers: [] }))
        .then((data: { customers?: Customer[] }) => {
          if (active && Array.isArray(data.customers)) setCustomers(data.customers);
        })
        .catch(() => {})
        .finally(() => { if (active) setCustomersLoading(false); });
    }, trimmed ? 220 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [customerSearch]);

  // Resolve real prices for any cart items whose price was masked
  useEffect(() => {
    if (priceResolvedRef.current) return;
    const maskedItems = draftLines.filter((line) => line.needsPriceResolution);
    if (maskedItems.length === 0) return;
    priceResolvedRef.current = true;
    let active = true;
    void Promise.all(
      maskedItems.map(async (line) => {
        try {
          const res = await fetch(`/api/admin/orders/catalog?q=${encodeURIComponent(line.catalogNumber || line.name)}&limit=10`);
          if (!res.ok) return null;
          const data = (await res.json()) as {
            products?: Array<{
              id: string;
              price: number;
              promotionalPrice?: number | null;
              variants?: Array<{ id: string; spec: string; price: number; promotionalPrice?: number | null }>;
            }>;
          };
          const matchedProduct = data.products?.find((p) => p.id === line.productId) ?? data.products?.[0];
          if (!matchedProduct) return null;
          const matchedVariant = line.spec
            ? matchedProduct.variants?.find((v) => v.spec === line.spec)
            : undefined;
          const unitPrice = matchedVariant
            ? (finitePositiveOrZero(matchedVariant.promotionalPrice) ?? finitePositiveOrZero(matchedVariant.price) ?? 0)
            : (finitePositiveOrZero(matchedProduct.promotionalPrice) ?? finitePositiveOrZero(matchedProduct.price) ?? 0);
          return { productId: line.productId, variantId: matchedVariant?.id ?? null, unitPrice };
        } catch {
          return null;
        }
      }),
    ).then((resolved) => {
      if (!active) return;
      const byProductId = new Map(resolved.filter((r): r is NonNullable<typeof r> => r !== null).map((r) => [r.productId, r]));
      if (byProductId.size === 0) return;
      setDraftLines((prev) => prev.map((line) => {
        const hit = line.needsPriceResolution ? byProductId.get(line.productId) : undefined;
        return hit ? { ...line, price: hit.unitPrice, variantId: hit.variantId ?? line.variantId, needsPriceResolution: false } : line;
      }));
    });
    return () => {
      active = false;
    };
  }, [draftLines]);

  useEffect(() => {
    if (!showCustomerDropdown) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      if (!target.closest('.customer-dropdown')) setShowCustomerDropdown(false);
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, [showCustomerDropdown]);

  const subtotal = draftLines.reduce((sum, item) => {
    const unitPrice = Number.isFinite(item.price) ? item.price : 0;
    const qty = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1;
    return sum + unitPrice * qty;
  }, 0);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(Number.isFinite(price) ? price : 0);

  const shippingItems: ShippingItemInput[] = draftLines.map((line) => ({
    quantity: Number.isInteger(line.quantity) && line.quantity > 0 ? line.quantity : 1,
    shippingWeightKg: line.shippingWeightKg ?? null,
    spec: line.spec ?? null,
    name: line.name,
    category: line.category ?? null,
    subcategory: line.subcategory ?? null,
    salesUnit: line.unit ?? null,
    packageType: line.packageType ?? null,
    storageTemp: line.storageTemp ?? null,
  }));
  const parsedManualShipping = manualShippingInput === null
    ? null
    : parseNonNegativeMoney(manualShippingInput);
  const manualShippingInvalid = manualShippingInput !== null && parsedManualShipping === null;
  const charges = proxyOrderCheckoutCharges({
    paymentMethod,
    subtotal,
    addressText: selectedAddress?.address ?? null,
    items: shippingItems,
    shippingFeeOverride: parsedManualShipping,
  });
  const { shipping, shippingFee, platformFee, transferFee } = charges;
  const grandTotal = Math.round((subtotal + shippingFee + platformFee + transferFee + Number.EPSILON) * 100) / 100;

  function handleCustomerSelect(c: Customer) {
    setSelectedCustomer(c);
    setSelectedAddress(null);
    setShowCustomerDropdown(false);
    setCustomerSearch('');
  }

  function handleAddPickedProduct(picked: PickedOrderCatalogLine) {
    setDraftLines((prev) => {
      const existingIndex = prev.findIndex(
        (line) => line.productId === picked.productId && (line.variantId ?? null) === (picked.variantId ?? null),
      );
      if (existingIndex >= 0) {
        const next = [...prev];
        next[existingIndex] = { ...next[existingIndex], quantity: next[existingIndex].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          productId: picked.productId,
          variantId: picked.variantId ?? null,
          name: picked.name,
          brand: picked.brand,
          catalogNumber: picked.catalogNumber,
          spec: picked.spec ?? null,
          unit: picked.unit ?? null,
          category: picked.category ?? null,
          subcategory: picked.subcategory ?? null,
          storageTemp: picked.storageTemp ?? null,
          shippingWeightKg: picked.shippingWeightKg ?? null,
          packageType: picked.packageType ?? null,
          price: picked.price,
          quantity: 1,
          shippedQty: 0,
          leadTime: null,
          status: 'pending',
        },
      ];
    });
    setShowPicker(false);
  }

  async function submitOrder(stepUpToken?: string) {
    if (!selectedCustomer || !paymentMethod || draftLines.length === 0) return;
    if (manualShippingInvalid) {
      const msg = '运费必须是有限、非负、最多两位小数的数字';
      setError(msg);
      show(msg, 'error');
      return;
    }
    setSubmitting(true);
    setError('');
    setWarnings([]);
    try {
      const orderItems: AdminProxyOrderItem[] = draftLines.map((item) => ({
        productId: item.productId,
        name: item.name,
        brand: item.brand,
        catalogNumber: item.catalogNumber,
        spec: item.spec ?? null,
        price: Number.isFinite(item.price) ? item.price : 0,
        quantity: Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1,
        shippedQty: 0,
        leadTime: null,
        status: 'pending',
        ...(item.variantId ? { variantId: item.variantId } : {}),
        ...(item.unit ? { unit: item.unit } : {}),
      }));

      const payload = {
        ...buildAdminProxyOrderBody({
          items: orderItems,
          paymentMethod,
          customerId: selectedCustomer.id,
          customerEmail: selectedCustomer.email,
          subtotal,
          shippingItems,
          shippingFeeOverride: parsedManualShipping,
          address: selectedAddress ? {
            id: selectedAddress.id,
            name: selectedAddress.name,
            phone: selectedAddress.phone,
            address: selectedAddress.address,
            institution: selectedAddress.institution,
          } : null,
        }),
        ...(stepUpToken ? { stepUpToken } : {}),
      };

      const res = await fetch(ADMIN_PROXY_ORDER_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        orderId?: string;
        error?: string;
        warnings?: Array<{ message: string }>;
      };

      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp((grantToken) => submitOrder(grantToken));
          return;
        }
        const message = adminProxyOrderErrorMessage(res.status, data.error);
        setError(message);
        show(message, 'error');
        return;
      }

      for (const line of draftLines) {
        if (line.cartKey) removeItem(line.cartKey);
      }
      if (Array.isArray(data.warnings) && data.warnings.length > 0) {
        setWarnings(data.warnings.map((w) => w.message));
      }
      show(`代客下单成功：${data.orderId || ''}`, 'success');
      router.push('/admin/orders');
    } catch {
      setError('创建订单失败，请重试');
      show('创建订单失败，请重试', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (!session || (session.user as { role?: string })?.role !== 'admin') {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="space-y-3 text-center">
          <p className={uiSurfaces.textSecondary}>请先以管理员身份登录</p>
          <Link href="/admin" className={`inline-block underline ${uiSurfaces.textInteractive}`}>返回管理后台</Link>
        </div>
      </div>
    );
  }

  const filteredCustomers = customers.filter((c) => {
    if (!customerSearch.trim()) return true;
    const q = customerSearch.trim().toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(q)
      || (c.institution || '').toLowerCase().includes(q)
      || c.email.toLowerCase().includes(q)
      || (c.phone || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-4xl space-y-5 pb-14">
      <AdminPageHeader
        title="代客下单"
        description="直接在后台检索目录商品、选择规格、指定活跃客户与收货地址创建订单。"
        backLink={{ href: '/admin/orders', label: '返回订单管理' }}
      />

      {/* 1. Customer */}
      <section className={`relative space-y-3 rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel} ${showCustomerDropdown ? 'z-30' : 'z-10'}`}>
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[var(--brand-color-primary)]" />
          <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>1. 选择客户</h2>
        </div>

        <div className="customer-dropdown relative">
          <button
            type="button"
            onClick={() => setShowCustomerDropdown((v) => !v)}
            className={`flex w-full items-center justify-between rounded-brand border border-[var(--border-subtle)] px-4 py-3 text-left transition-colors hover:border-[var(--focus-ring)] ${workbenchControl}`}
          >
            {selectedCustomer ? (
              <span className="text-sm text-[var(--text-title)]">
                {selectedCustomer.name || selectedCustomer.email}
                {selectedCustomer.institution ? <span className="text-[var(--text-secondary)]"> · {selectedCustomer.institution}</span> : null}
                <span className="text-[var(--text-secondary)]"> · {selectedCustomer.email}</span>
              </span>
            ) : (
              <span className="text-sm text-[var(--text-secondary)]">请选择客户...</span>
            )}
            <ChevronRight className={`h-4 w-4 text-[var(--text-secondary)] transition-transform ${showCustomerDropdown ? 'rotate-90' : ''}`} />
          </button>

          {showCustomerDropdown && (
            <div className="customer-dropdown absolute left-0 right-0 top-full z-50 mt-1 rounded-brand-lg border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-modal)]">
              <div className="border-b border-[var(--border-subtle)] p-2">
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="搜索客户姓名、机构、邮箱或手机号..."
                  autoFocus
                  className={`w-full px-3 py-2 text-sm ${uiSurfaces.input}`}
                />
              </div>
              <div className="max-h-64 overflow-y-auto">
                {customersLoading && filteredCustomers.length === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-[var(--text-secondary)]">正在检索客户…</p>
                ) : filteredCustomers.length === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-[var(--text-secondary)]">无匹配活跃客户</p>
                ) : (
                  filteredCustomers.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => handleCustomerSelect(c)}
                      className={`w-full border-b border-[var(--border-subtle)] px-4 py-3 text-left transition-colors last:border-0 hover:bg-[var(--surface-hover)] ${
                        selectedCustomer?.id === c.id ? 'bg-[var(--surface-active)]' : ''
                      }`}
                    >
                      <div className="text-sm font-medium text-[var(--text-title)]">{c.name || c.email}</div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {[c.institution, c.email, c.phone].filter(Boolean).join(' · ')}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. Address */}
      <section className={`relative z-0 space-y-3 rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}>
        <div className="flex items-center gap-2">
          <MapPin className="h-5 w-5 text-[var(--brand-color-primary)]" />
          <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>2. 配送地址</h2>
          <span className="text-xs text-[var(--text-secondary)]">（可选）</span>
        </div>

        {!selectedCustomer ? (
          <p className="text-sm text-[var(--text-secondary)]">请先选择客户</p>
        ) : selectedCustomer.addresses.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">该客户暂无已保存地址</p>
        ) : (
          <div className="space-y-2">
            {selectedCustomer.addresses.map((addr) => {
              const active = selectedAddress?.id === addr.id;
              return (
                <button
                  type="button"
                  key={addr.id}
                  onClick={() => setSelectedAddress(active ? null : addr)}
                  className={`w-full rounded-brand border px-4 py-3 text-left transition-colors ${
                    active
                      ? 'border-[var(--focus-ring)] bg-[var(--surface-active)]'
                      : 'border-[var(--border-subtle)] hover:border-[var(--text-secondary)]'
                  }`}
                >
                  <div className="text-sm font-medium text-[var(--text-title)]">{addr.name} · {addr.phone}</div>
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{addr.address}</div>
                  {addr.isDefault === 1 && (
                    <span className="mt-1 inline-block rounded bg-[var(--surface-active)] px-1.5 py-0.5 text-xs text-[var(--text-interactive)]">
                      默认地址
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Payment Method */}
      <section className={`relative z-0 space-y-3 rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}>
        <div className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-[var(--brand-color-primary)]" />
          <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>3. 付款方式</h2>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PAYMENT_METHODS.map((pm) => {
            const active = paymentMethod === pm.value;
            return (
              <button
                type="button"
                key={pm.value}
                onClick={() => setPaymentMethod(pm.value)}
                className={`flex items-center justify-between rounded-brand border px-4 py-3 text-left transition-colors ${
                  active
                    ? 'border-[var(--focus-ring)] bg-[var(--surface-active)]'
                    : 'border-[var(--border-subtle)] hover:border-[var(--text-secondary)]'
                }`}
              >
                <div>
                  <div className="text-sm font-medium text-[var(--text-title)]">{pm.label}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{pm.desc}</div>
                </div>
                {active && <CheckCircle className="h-4 w-4 shrink-0 text-[var(--brand-color-primary)]" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Products & Confirmation */}
      <section className={`relative z-0 space-y-4 rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-[var(--brand-color-primary)]" />
            <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>4. 订单商品与费用核算</h2>
          </div>
          <button
            type="button"
            onClick={() => setShowPicker((open) => !open)}
            className={`inline-flex items-center gap-1 px-3 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showPicker ? '收起目录选品' : '从商品库添加'}
          </button>
        </div>

        {showPicker && (
          <AdminOrderProductPicker
            onSelect={handleAddPickedProduct}
            onClose={() => setShowPicker(false)}
          />
        )}

        <div className={`space-y-1 rounded-brand p-3 text-sm ${uiSurfaces.toolbar}`}>
          <div>
            客户：<strong>{selectedCustomer ? `${selectedCustomer.name || selectedCustomer.email}（${selectedCustomer.email}）` : '未选择客户'}</strong>
          </div>
          {selectedAddress && (
            <div>收货：{selectedAddress.name} · {selectedAddress.phone} · {selectedAddress.address}</div>
          )}
          <div>
            付款方式：<strong>{paymentMethod ? formatOrderPaymentMethod(paymentMethod) : '未选择'}</strong>
          </div>
        </div>

        {draftLines.length === 0 ? (
          <div className="rounded-brand border border-dashed border-[var(--border-subtle)] py-10 text-center">
            <p className="text-sm text-[var(--text-secondary)]">暂无商品，请点击上方「从商品库添加」搜索目录货号和规格</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] rounded-brand border border-[var(--border-subtle)]">
            {draftLines.map((item, idx) => (
              <div key={`${item.productId}-${item.variantId ?? 'base'}-${idx}`} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium text-[var(--text-title)]">{item.name}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {[item.brand, item.catalogNumber, item.spec].filter(Boolean).join(' · ')}
                  </p>
                </div>

                <label className="text-xs text-[var(--text-secondary)]">
                  单价
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={item.price}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setDraftLines((prev) => prev.map((line, i) => (
                        i === idx ? { ...line, price: Number.isFinite(val) && val >= 0 ? val : 0 } : line
                      )));
                    }}
                    className={`ms-1.5 w-24 px-2 py-1 text-sm tabular-nums ${uiSurfaces.input}`}
                  />
                </label>

                <label className="text-xs text-[var(--text-secondary)]">
                  数量
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.quantity}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setDraftLines((prev) => prev.map((line, i) => (
                        i === idx ? { ...line, quantity: Number.isInteger(val) && val > 0 ? val : 1 } : line
                      )));
                    }}
                    className={`ms-1.5 w-16 px-2 py-1 text-sm tabular-nums ${uiSurfaces.input}`}
                  />
                </label>

                <div className="w-24 text-right text-sm font-medium tabular-nums text-[var(--text-title)]">
                  {formatPrice(item.price * item.quantity)}
                </div>

                <button
                  type="button"
                  aria-label={`删除 ${item.name}`}
                  onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {draftLines.length > 0 && (
          <dl className="space-y-1.5 border-t border-[var(--border-subtle)] pt-4 text-sm tabular-nums">
            <div className="flex justify-between">
              <dt className="text-[var(--text-secondary)]">商品小计</dt>
              <dd className="text-[var(--text-title)]">{formatPrice(subtotal)}</dd>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[var(--text-secondary)]">
                  <label htmlFor="admin-proxy-shipping-fee">运费</label>
                  {manualShippingInput !== null && (
                    <button
                      type="button"
                      onClick={() => setManualShippingInput(null)}
                      className="ml-2 text-xs text-[var(--text-interactive)] underline"
                    >
                      恢复自动估算
                    </button>
                  )}
                </dt>
                <dd className="flex items-center gap-1">
                  <span className="text-[var(--text-secondary)]">¥</span>
                  <input
                    id="admin-proxy-shipping-fee"
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="运费金额"
                    aria-invalid={manualShippingInvalid}
                    value={manualShippingInput !== null ? manualShippingInput : String(shippingFee)}
                    onChange={(event) => setManualShippingInput(event.target.value)}
                    className={`w-28 px-2 py-1 text-right text-sm tabular-nums ${uiSurfaces.input}`}
                  />
                </dd>
              </div>
              {manualShippingInvalid ? (
                <p className="text-right text-xs text-[var(--brand-color-error-text)]">
                  请输入非负、最多两位小数的运费金额
                </p>
              ) : shipping.enabled ? (
                <p className="text-right text-xs text-[var(--text-secondary)]">
                  {manualShippingInput !== null
                    ? `已手动修改（自动估算 ${formatPrice(shipping.fee)}${shipping.reason ? ` · ${shipping.reason}` : ''}）`
                    : (shipping.reason || `${shipping.zoneLabel} · 约 ${shipping.billableWeightKg} kg`)}
                </p>
              ) : manualShippingInput !== null ? (
                <p className="text-right text-xs text-[var(--text-secondary)]">已手动设定运费</p>
              ) : null}
            </div>
            {platformFee > 0 && (
              <div className="flex justify-between">
                <dt className="text-[var(--text-secondary)]">平台服务费</dt>
                <dd className="text-[var(--brand-color-warning-text)]">+{formatPrice(platformFee)}</dd>
              </div>
            )}
            {transferFee > 0 && (
              <div className="flex justify-between">
                <dt className="text-[var(--text-secondary)]">转账手续费</dt>
                <dd className="text-[var(--brand-color-warning-text)]">+{formatPrice(transferFee)}</dd>
              </div>
            )}
            <div className="flex justify-between pt-1 text-lg font-medium">
              <dt className="text-[var(--text-title)]">应付合计</dt>
              <dd className="text-[var(--text-interactive)]">{formatPrice(grandTotal)}</dd>
            </div>
          </dl>
        )}

        {error && <p role="alert" className="rounded-lg border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3 py-2 text-sm text-[var(--brand-color-error-text)]">{error}</p>}
        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-3 py-2 text-xs text-[var(--brand-color-warning-text)]">
            {warnings.map((msg, idx) => <li key={idx}>• {msg}</li>)}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/orders" className={`px-5 ${uiSurfaces.button} ${workbenchControl}`}>
          取消返回
        </Link>
        <button
          type="button"
          onClick={() => void submitOrder()}
          disabled={!selectedCustomer || !paymentMethod || draftLines.length === 0 || submitting || manualShippingInvalid}
          className={`inline-flex flex-1 items-center justify-center gap-2 py-3 text-sm font-medium disabled:opacity-50 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
        >
          {submitting
            ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            : <Zap className="h-4 w-4" />}
          确认下单（代客户确认）
        </button>
      </div>
      <p className="text-center text-xs text-[var(--text-secondary)]">
        订单将直接写入所选客户名下，随后可在订单详情中审核接单或发货
      </p>

      {mfaDialog}
    </div>
  );
}
