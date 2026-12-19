'use client';

import { useState, useEffect, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { useCart, getCartItemKey, QuickOrderItem, type ProductCartItem } from '@/context/CartContext';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { FileText, Send, CheckCircle, Package, Building2, User as UserIcon, Phone, Mail, MapPin, MessageSquare, CreditCard, ChevronRight, Minus, Plus, X } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { CharCounter, KeyValueList, LoadingButton, StepIndicator } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { isPricedProduct } from '@/lib/product-pricing';
import { usePromotionPreview } from '@/components/promotions/usePromotionPreview';
import OrganizationContextSelect from '@/components/account/OrganizationContextSelect';
import InquiryAuthGate from '@/components/inquiry/InquiryAuthGate';
import { clearCheckoutAttempt, getOrCreateCheckoutAttempt } from '@/lib/checkout-attempt';
import {
  clearInquiryDraft,
  leadTimesForDraft,
  mergeInquiryContact,
  normalizeInquiryContact,
  normalizeInquiryLeadTimes,
  readInquiryDraft,
  writeInquiryDraft,
} from '@/lib/inquiry-draft';
import { identityRequiresAdvisor } from '@/lib/identity-options';

type Step = 'confirm' | 'form' | 'success';

interface ConfirmedItem {
  productId?: string;
  variantId?: string | null;
  spec?: string | null;
  name: string;
  brand: string;
  catalogNumber: string;
  quantity: number;
  unit: string;
  maxLeadTime: string;
  isQuickOrder?: boolean;
  itemId: string;
}

interface SavedAddress {
  id: string;
  name: string;
  phone: string;
  address: string;
  institution: string | null;
  label: string | null;
  isDefault: boolean;
}

const LEAD_TIME_OPTIONS = [
  { value: '', label: '不限' },
  { value: '7', label: '7天' },
  { value: '14', label: '14天' },
  { value: '30', label: '30天' },
  { value: '60', label: '60天' },
];

const inquirySteps = ['确认商品', '填写询价', '提交完成'] as const;
const inquiryStepIndex: Record<Step, number> = { confirm: 0, form: 1, success: 2 };

function InquirySteps({ step }: { step: Step }) {
  return <StepIndicator steps={inquirySteps} currentStep={inquiryStepIndex[step]} label="询价进度" className="mb-5" />;
}

export default function InquiryPage() {
  const {
    items,
    removeItem,
    updateQuantity,
    promotionPreference,
    promotionViewerKey,
    promotionIdentityReady = true,
    promotionIdentityError = false,
    promotionQuoteGeneration,
  } = useCart();
  const { data: session, status } = useSession();
  const user = session?.user ?? null;
  const router = useRouter();
  const [step, setStep] = useState<Step>('confirm');
  const [submitting, setSubmitting] = useState(false);
  const [rateLimitError, setRateLimitError] = useState('');
  const [advisorError, setAdvisorError] = useState<'name' | 'phone' | null>(null);
  const [confirmedItems, setConfirmedItems] = useState<ConfirmedItem[]>([]);
  const [editStates, setEditStates] = useState<Array<{ quantity: number; maxLeadTime: string }>>([]);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    institution: '',
    department: '',
    address: '',
    paymentMethod: '',
    identity: '',
    advisorName: '',
    advisorPhone: '',
    notes: '',
    honeypot: '',
  });
  const [advisorNameFromProfile, setAdvisorNameFromProfile] = useState(false);
  const [advisorPhoneFromProfile, setAdvisorPhoneFromProfile] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [showAuthGate, setShowAuthGate] = useState(false);
  const [draftLeadTimes, setDraftLeadTimes] = useState<Record<number, string>>({});

  const allProductItems = useMemo(
    () => items.filter((item): item is ProductCartItem => !item.isQuickOrder),
    [items],
  );
  const promotion = usePromotionPreview(allProductItems, promotionViewerKey, {
    enabled: allProductItems.length > 0,
    promotionPreference,
    viewerReady: promotionIdentityReady,
    identityError: promotionIdentityError,
    quoteGeneration: promotionQuoteGeneration,
  });
  const serverPricingPending =
    allProductItems.length > 0 && !promotionIdentityError && (!promotionIdentityReady || promotion.loading);
  const serverPricingFailed =
    allProductItems.length > 0 && (promotionIdentityError || (!promotion.loading && promotion.issues.length > 0));
  const productItems = useMemo(() => {
    if (allProductItems.length === 0 || serverPricingPending || serverPricingFailed) return [];
    if (promotion.serverLineTotals) {
      return allProductItems.filter((_, index) => promotion.serverLineTotals![index] === null);
    }
    return allProductItems.filter(i => !isPricedProduct(i.product));
  }, [allProductItems, promotion.serverLineTotals, serverPricingFailed, serverPricingPending]);
  const quickOrderItems = useMemo(
    () => items.filter((item): item is QuickOrderItem => Boolean(item.isQuickOrder)),
    [items],
  );
  const unpricedItems = useMemo(() => [...productItems, ...quickOrderItems], [productItems, quickOrderItems]);


  useEffect(() => {
    const draft = readInquiryDraft();
    if (draft) {
      if (draft.step === 'form' || draft.step === 'confirm') setStep(draft.step);
      if (draft.confirmedItems && draft.confirmedItems.length > 0) {
        setConfirmedItems(draft.confirmedItems.map((item) => ({
          name: item.name,
          brand: item.brand,
          catalogNumber: item.catalogNumber,
          quantity: item.quantity,
          unit: item.unit,
          maxLeadTime: item.maxLeadTime,
          isQuickOrder: item.isQuickOrder,
          itemId: item.itemId,
          productId: item.productId,
          variantId: item.variantId,
          spec: item.spec,
        })));
      }
      const contact = normalizeInquiryContact(draft.contact);
      setForm((prev) => ({
        ...prev,
        ...contact,
        paymentMethod: draft.paymentMethod || prev.paymentMethod,
        notes: draft.notes ?? prev.notes,
      }));
      const restoredLeadTimes = normalizeInquiryLeadTimes(draft.leadTimes);
      if (Object.keys(restoredLeadTimes).length > 0) {
        setDraftLeadTimes(Object.fromEntries(Object.entries(restoredLeadTimes).map(([key, value]) => [Number(key), value])));
      }
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (unpricedItems.length === 0 && !serverPricingPending && !serverPricingFailed && step === 'confirm' && status === 'authenticated' && hydrated) {
      router.replace('/cart');
    }
  }, [unpricedItems.length, serverPricingPending, serverPricingFailed, step, status, router, hydrated]);

  useEffect(() => {
    setEditStates((prev) => unpricedItems.map((item, index) => ({
      quantity: item.quantity,
      maxLeadTime: prev[index]?.maxLeadTime || draftLeadTimes[index] || '',
    })));
  }, [unpricedItems, draftLeadTimes]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    fetch('/api/profile')
      .then(r => r.json())
      .then(data => {
        if (data.profile) {
          const nextAdvisorName = typeof data.profile.advisorName === 'string' ? data.profile.advisorName.trim() : '';
          const nextAdvisorPhone = typeof data.profile.advisorPhone === 'string' ? data.profile.advisorPhone.trim() : '';
          setAdvisorNameFromProfile(Boolean(nextAdvisorName));
          setAdvisorPhoneFromProfile(Boolean(nextAdvisorPhone));
          setForm(prev => {
            const contact = mergeInquiryContact({
              name: data.profile.name || '',
              email: data.profile.email || '',
              phone: data.profile.phone || '',
              institution: data.profile.institution || '',
              department: data.profile.department || '',
              address: prev.address,
            }, prev);
            return {
              ...prev,
              ...contact,
              identity: data.profile.identity || prev.identity,
              advisorName: data.profile.advisorName || prev.advisorName,
              advisorPhone: data.profile.advisorPhone || prev.advisorPhone,
            };
          });
        }
      })
      .catch(() => {});
  }, [status]);

  const applySavedAddress = (address: SavedAddress) => {
    setSelectedAddressId(address.id);
    setForm(prev => ({
      ...prev,
      name: address.name,
      phone: address.phone,
      institution: address.institution || prev.institution,
      address: address.address,
    }));
  };

  useEffect(() => {
    if (status !== 'authenticated') return;

    let cancelled = false;
    fetch('/api/addresses')
      .then(r => r.ok ? r.json() : [])
      .then((data: unknown) => {
        if (cancelled || !Array.isArray(data)) return;
        const addresses = data as SavedAddress[];
        setSavedAddresses(addresses);
        const defaultAddress = addresses.find(address => address.isDefault) || addresses[0];
        if (defaultAddress) applySavedAddress(defaultAddress);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [status]);

  useEffect(() => {
    if (!hydrated || step === 'success') return;
    const leadTimes: Record<string, string> = {};
    editStates.forEach((state, index) => {
      if (state?.maxLeadTime) leadTimes[String(index)] = state.maxLeadTime;
    });
    writeInquiryDraft({
      step: step === 'form' ? 'form' : 'confirm',
      confirmedItems: confirmedItems.length > 0 ? confirmedItems : undefined,
      paymentMethod: form.paymentMethod,
      notes: form.notes,
      contact: {
        name: form.name,
        email: form.email,
        phone: form.phone,
        institution: form.institution,
        department: form.department,
        address: form.address,
      },
      leadTimes: leadTimesForDraft(leadTimes),
    });
  }, [hydrated, step, confirmedItems, form, editStates]);

  if (status === 'loading' || !hydrated) {
    return (
      <div className={`flex min-h-screen items-center justify-center ${uiSurfaces.servicePage}`}>
        <div className="text-[var(--brand-color-text-secondary)]">加载中...</div>
      </div>
    );
  }
  if (unpricedItems.length === 0 && !serverPricingPending && !serverPricingFailed && step === 'confirm' && status === 'authenticated') {
    return null;
  }

  const handleConfirmItems = () => {
    const confirmed: ConfirmedItem[] = unpricedItems.map((item, idx) => {
      const editState = editStates[idx] || { quantity: 1, maxLeadTime: '' };
      if ('product' in item) {
        return {
          productId: item.product.id,
          variantId: item.product.variantId || null,
          spec: item.product.spec || null,
          name: item.product.name,
          brand: item.product.brand,
          catalogNumber: item.product.catalogNumber,
          quantity: editState.quantity,
          unit: item.product.salesUnit || '单位',
          maxLeadTime: editState.maxLeadTime,
          isQuickOrder: false,
          itemId: getCartItemKey(item),
        };
      } else {
        const qItem = item as QuickOrderItem;
        return {
          productId: qItem.productId,
          variantId: qItem.variantId,
          spec: qItem.spec,
          name: qItem.name,
          brand: qItem.brand,
          catalogNumber: qItem.catalogNumber,
          quantity: editState.quantity,
          unit: qItem.unit,
          maxLeadTime: editState.maxLeadTime,
          isQuickOrder: true,
          itemId: qItem.quickId,
        };
      }
    });
    setConfirmedItems(confirmed);
    setStep('form');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (status !== 'authenticated') {
      setShowAuthGate(true);
      return;
    }

    setRateLimitError('');
    setAdvisorError(null);
    if (identityRequiresAdvisor(form.identity) && !form.advisorName.trim()) {
      setAdvisorError('name');
      document.getElementById('inquiry-advisor-name')?.focus();
      return;
    }

    if (identityRequiresAdvisor(form.identity)) {
      const phoneDigits = form.phone.replace(/\D/g, '');
      const advisorDigits = form.advisorPhone.replace(/\D/g, '');
      if (phoneDigits.length >= 7 && advisorDigits.length >= 7) {
        let matchLen = 0;
        const maxCheck = Math.min(phoneDigits.length, advisorDigits.length);
        for (let i = 0; i < maxCheck; i++) {
          if (phoneDigits[i] === advisorDigits[i]) { matchLen++; if (matchLen > 6) break; }
          else { matchLen = 0; }
        }
        if (matchLen > 6) {
          setAdvisorError('phone');
          document.getElementById('inquiry-advisor-phone')?.focus();
          return;
        }
      }
    }

    setSubmitting(true);

    const lines = [
      '【询价请求】',
      `提交时间: ${new Date().toLocaleString('zh-CN')}`,
      `用户: ${user?.name ?? 'N/A'} <${user?.email ?? 'N/A'}> (${user?.id ?? 'N/A'})`,
      '',
      '=== 采购者信息 ===',
      `姓名: ${form.name}`,
      `邮箱: ${form.email}`,
      `电话: ${form.phone}`,
      `单位: ${form.institution}`,
      `部门: ${form.department}`,
      '身份: ' + (form.identity || '未填写'),
      identityRequiresAdvisor(form.identity) ? ('导师姓名: ' + form.advisorName + '\n导师电话: ' + (form.advisorPhone || '未填写')) : null,
      '地址: ' + form.address,
      `付款方式: ${form.paymentMethod || '未指定'}`,
      `备注: ${form.notes}`,
      '',
      '=== 询价商品 ===',
      ...confirmedItems.map((item, i) => {
        return `${i + 1}. ${item.name} [${item.brand}]\n   货号: ${item.catalogNumber}\n   数量: ${item.quantity} ${item.unit}\n   最大货期: ${item.maxLeadTime || '不限'}\n   价格: 待报价`;
      }),
      '',
      '合计: 待报价确认',
    ];

    const body = lines.filter(Boolean).join('\n');

    const inquiryItems = confirmedItems.map(item => ({
      productId: item.productId,
      variantId: item.variantId || null,
      spec: item.spec || null,
      isQuickOrder: item.isQuickOrder,
      name: item.name,
      brand: item.brand,
      catalogNumber: item.catalogNumber,
      quantity: item.quantity,
      unit: item.unit,
      price: 0,
      customerLeadTime: item.maxLeadTime || null,
      actualLeadTime: null,
      available: null,
    }));

    try {
      const requestIntent = { ...form, items: inquiryItems, organizationId: organizationId || undefined };
      const { attemptId: checkoutAttemptId } = await getOrCreateCheckoutAttempt('inquiry', { ...requestIntent, actorId: user?.id ?? null });
      const res = await fetch('/api/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': checkoutAttemptId },
        body: JSON.stringify({
          ...form,
          checkoutAttemptId,
          items: inquiryItems,
          subtotal: 0,
          body,
          userId: user?.id ?? null,
          organizationId: organizationId || undefined,
        }),
      });
      if (res.status === 429) {
        const data = await res.json();
        setRateLimitError(data.error || '请求过于频繁，请稍后再试。');
        setSubmitting(false);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '提交询价失败');
      }
    } catch (submitError) {
      setRateLimitError(submitError instanceof Error ? submitError.message : '提交询价失败，请重试');
      setSubmitting(false);
      return;
    }

    setSubmitting(false);
    clearCheckoutAttempt('inquiry');
    clearInquiryDraft();
    setStep('success');
    unpricedItems.forEach(item => {
      if ('product' in item) {
        removeItem(getCartItemKey(item));
      } else {
        removeItem((item as QuickOrderItem).quickId);
      }
    });
    setTimeout(() => {
      router.push('/cart');
    }, 2000);
  };

  const inputClass = (hasError: boolean) =>
    `w-full px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing} ${hasError ? uiSurfaces.inputError : ''}`;

  const labelClass = 'block text-[length:var(--type-body)] font-medium text-gray-700 mb-1.5';

  if (step === 'success') {
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader />

        <div className="flex-1 flex flex-col items-center justify-center px-4 py-20">
          <div className="w-20 h-20 bg-brand-50 rounded-full flex items-center justify-center mb-6">
            <CheckCircle className="w-10 h-10 text-brand-500" />
          </div>
          <InquirySteps step={step} />
          <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] mb-3 text-[var(--brand-color-text)]">询价请求已提交</h1>
          <p className="text-gray-500 text-center max-w-md mb-2">
            感谢您的询价。我们的客服团队将在 <strong>24 小时</strong>内通过邮件或电话与您联系。
          </p>
          <p className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)] text-center mb-8">
            询价确认邮件已发送至 {form.email}
          </p>
          <div className="flex gap-3">
            <Link href="/products" className="rounded-lg bg-[var(--brand-color-primary)] px-6 py-3 font-medium text-[var(--brand-color-primary-text)] transition-shadow hover:shadow-lg">继续浏览</Link>
            <Link href="/" className="border border-gray-300 hover:border-gray-400 text-gray-600 px-6 py-3 rounded-lg font-medium transition-colors">返回首页</Link>
          </div>
        </div>

        <SiteFooter />
      </div>
    );
  }

  if (step === 'confirm') {
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader />

        <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '购物车', href: '/cart' },
            { label: '询价确认' }
          ]} />

          <InquirySteps step={step} />
          <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] mb-2 text-[var(--brand-color-text)]">询价产品确认</h1>
          {status !== 'authenticated' && <div className="mb-4"><InquiryAuthGate variant="banner" /></div>}

          <div className={`mb-6 rounded-[1.15rem] p-5 ${uiSurfaces.panelStrong}`}>
            {serverPricingPending ? (
              <div role="status" className="py-6 text-center text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                正在核对商品价格与询价范围…
              </div>
            ) : serverPricingFailed ? (
              <div role="alert" className="space-y-3 py-4 text-center">
                <p className={`text-[length:var(--type-body)] ${uiSurfaces.statusError}`}>
                  {promotionIdentityError ? '无法确认登录身份，请重新登录后重试' : (promotion.issues[0]?.message || '价格核验暂时不可用，请重试')}
                </p>
                <div className="flex items-center justify-center gap-3">
                  {!promotionIdentityError && (
                    <button
                      type="button"
                      onClick={() => promotion.retry()}
                      className={`${uiSurfaces.buttonSecondary} min-h-[44px] px-4 ${uiSurfaces.focusRing}`}
                    >
                      重试核价
                    </button>
                  )}
                  <Link href="/cart" className={`${uiSurfaces.buttonGhost} min-h-[44px] px-4 ${uiSurfaces.focusRing}`}>
                    返回购物车
                  </Link>
                </div>
              </div>
            ) : unpricedItems.length === 0 ? (
              <div className="space-y-3 py-4 text-center">
                <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">暂无需要询价的商品</p>
                <Link href="/cart" className={`${uiSurfaces.buttonSecondary} inline-flex min-h-[44px] items-center px-4 ${uiSurfaces.focusRing}`}>
                  返回购物车
                </Link>
              </div>
            ) : (
            <div className="space-y-4">
              {unpricedItems.map((item, idx) => {
                const itemName = 'product' in item ? (item as { product: { name: string } }).product.name : (item as QuickOrderItem).name;
                const itemBrand = 'product' in item ? (item as { product: { brand: string } }).product.brand : (item as QuickOrderItem).brand;
                const itemCatalog = 'product' in item ? (item as { product: { catalogNumber: string } }).product.catalogNumber : (item as QuickOrderItem).catalogNumber;
                const itemSpec = 'product' in item ? ((item as { product: { spec: string | null } }).product.spec || '单位') : (item as QuickOrderItem).unit;
                const itemId = 'product' in item ? getCartItemKey(item) : item.quickId;
                const currentEdit = editStates[idx] || { quantity: 1, maxLeadTime: '' };
                const setQuantity = (quantity: number) => {
                  const nextQuantity = Math.max(1, quantity);
                  setEditStates((prev) => {
                    const newStates = [...prev];
                    newStates[idx] = { ...(prev[idx] ?? currentEdit), quantity: nextQuantity };
                    return newStates;
                  });
                  updateQuantity(itemId, nextQuantity);
                };

                return (
                  <div key={idx} className={`rounded-xl p-4 ${uiSurfaces.panel}`}>
                    <div className="mb-3 flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-gray-900">{itemName}</p>
                        <p className="text-[length:var(--type-meta)] text-gray-500 mt-0.5">{itemBrand} · {itemCatalog}</p>
                        <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">规格: {itemSpec}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(itemId)}
                        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-[var(--brand-color-text-secondary)] transition hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)] dark:hover:text-red-200"
                        aria-label="移除询价产品"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]" htmlFor={`inquiry-quantity-${itemId}`}>数量</label>
                        <div className={`flex min-h-[44px] w-fit max-w-full items-center ${uiSurfaces.input}`}>
                          <button
                            type="button"
                            onClick={() => setQuantity(currentEdit.quantity - 1)}
                            className="flex h-full w-10 items-center justify-center text-gray-500 transition hover:text-[var(--brand-color-text-interactive-hover)] disabled:text-[var(--brand-color-text-secondary)]"
                            disabled={currentEdit.quantity <= 1}
                            aria-label="减少数量"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <input
                            id={`inquiry-quantity-${itemId}`}
                            inputMode="numeric"
                            type="number"
                            min="1"
                            value={currentEdit.quantity}
                            onChange={(e) => setQuantity(parseInt(e.target.value, 10) || 1)}
                            className="h-10 min-w-0 w-[48px] border-0 bg-transparent text-center text-[length:var(--type-body)] font-medium tabular-nums text-gray-800 outline-none focus:ring-0 dark:text-slate-700"
                          />
                          <button
                            type="button"
                            onClick={() => setQuantity(currentEdit.quantity + 1)}
                            className="flex h-full w-10 items-center justify-center text-gray-500 transition hover:text-[var(--brand-color-text-interactive-hover)]"
                            aria-label="增加数量"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor={`inquiry-lead-time-${itemId}`} className="mb-1 block text-[length:var(--type-meta)] text-gray-500">可等待的最长时间</label>
                        <select
                          id={`inquiry-lead-time-${itemId}`}
                          value={currentEdit.maxLeadTime}
                          onChange={(e) => {
                            const newStates = [...editStates];
                            newStates[idx] = { ...newStates[idx], maxLeadTime: e.target.value };
                            setEditStates(newStates);
                          }}
                          className={`w-full px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                        >
                          {LEAD_TIME_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>

          <button
            onClick={handleConfirmItems}
            disabled={serverPricingPending || serverPricingFailed || unpricedItems.length === 0}
            className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! disabled:opacity-50 w-full py-4 text-[length:var(--type-card-title)]`}
          >
            下一步：填写询价信息
            <ChevronRight className="w-5 h-5" />
          </button>
        </main>

        <SiteFooter />
        <MobileBottomNav />
        {showAuthGate && <InquiryAuthGate variant="modal" onClose={() => setShowAuthGate(false)} />}
      </div>
    );
  }

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <InquirySteps step={step} />
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 bg-brand-500 rounded-lg flex items-center justify-center">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] text-[var(--brand-color-text)]">提交询价</h1>
            {status !== 'authenticated' && <div className="mt-3"><InquiryAuthGate variant="banner" /></div>}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="space-y-6 lg:col-span-2">
            <OrganizationContextSelect value={organizationId} onChange={setOrganizationId} />
            <div className={`overflow-hidden rounded-[1.15rem] ${uiSurfaces.panel}`}>
              <div className="border-b border-white/70 bg-white/42 px-5 py-4 dark:border-slate-300 dark:bg-slate-200/40">
                <h2 className="font-medium text-gray-800">询价商品</h2>
              </div>
              <div className="divide-y divide-gray-50">
                {confirmedItems.map((item, idx) => (
                  <div key={idx} className="px-5 py-3.5 flex items-center gap-4">
                    <div className="rounded p-2 flex-shrink-0 bg-amber-50">
                      <Package className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[length:var(--type-body)] font-medium text-gray-800 truncate">{item.name}</p>
                      <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{item.brand} · {item.catalogNumber}{item.unit && ` · ${item.unit}`}</p>
                    </div>
                    <div className="text-right flex-shrink-0 tabular-nums">
                      <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text-secondary)]">待报价</p>
                      <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">× {item.quantity}</p>
                      {item.maxLeadTime && <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{item.maxLeadTime}天</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className={`space-y-5 rounded-[1.15rem] p-5 ${uiSurfaces.panelStrong}`}>
              <h2 className="font-medium text-gray-800 border-b border-gray-100 pb-3">联系信息</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="inquiry-name" className={labelClass}><span className="flex items-center gap-1.5"><UserIcon className="w-3.5 h-3.5" /> 姓名 <span aria-hidden="true" className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></span></label>
                  <input id="inquiry-name" required type="text" placeholder="张三"
                    value={form.name} onChange={(e) => setForm(form => ({...form, name: e.target.value }))}
                    className={inputClass(!form.name)} />
                </div>
                <div>
                  <label htmlFor="inquiry-email" className={labelClass}><span className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" /> 邮箱 <span aria-hidden="true" className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></span></label>
                  <input id="inquiry-email" required type="email" placeholder="you@institution.edu.cn"
                    value={form.email} onChange={(e) => setForm(form => ({...form, email: e.target.value }))}
                    className={inputClass(!form.email)} />
                </div>
                <div>
                  <label htmlFor="inquiry-phone" className={labelClass}><span className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> 电话 <span aria-hidden="true" className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></span></label>
                  <input id="inquiry-phone" required type="tel" placeholder="138 0000 0000"
                    value={form.phone} onChange={(e) => {
                      if (advisorError === 'phone') setAdvisorError(null);
                      setForm(form => ({ ...form, phone: e.target.value }));
                    }}
                    className={inputClass(!form.phone)} />
                </div>
                <div>
                  <label htmlFor="inquiry-institution" className={labelClass}><span className="flex items-center gap-1.5"><Building2 className="w-3.5 h-3.5" /> 单位/机构 <span aria-hidden="true" className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></span></label>
                  <input id="inquiry-institution" required type="text" placeholder="上海生物化学研究所"
                    value={form.institution} onChange={(e) => setForm(form => ({...form, institution: e.target.value }))}
                    className={inputClass(!form.institution)} />
                </div>
                <div>
                  <label htmlFor="inquiry-department" className={labelClass}>部门</label>
                  <input id="inquiry-department" type="text" placeholder="细胞生物学实验室"
                    value={form.department} onChange={(e) => setForm(form => ({...form, department: e.target.value }))}
                    className={inputClass(false)} />
                </div>
              </div>

              {savedAddresses.length > 0 && (
                <div>
                  <label htmlFor="inquiry-saved-address" className={labelClass}>已保存的收货地址</label>
                  <select
                    id="inquiry-saved-address"
                    value={selectedAddressId}
                    onChange={(e) => {
                      const address = savedAddresses.find(item => item.id === e.target.value);
                      if (address) {
                        applySavedAddress(address);
                      } else {
                        setSelectedAddressId('');
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                  >
                    <option value="">手动填写当前收货信息</option>
                    {savedAddresses.map(address => (
                      <option key={address.id} value={address.id}>
                        {(address.label || '收货地址')} · {address.name} · {address.phone} · {address.address}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="inquiry-address" className={labelClass}><span className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> 通讯地址</span></label>
                <input id="inquiry-address" type="text" placeholder="上海市浦东新区张江高科技园区..."
                  value={form.address} onChange={(e) => setForm(form => ({...form, address: e.target.value }))}
                  className={inputClass(false)} />
              </div>

              {identityRequiresAdvisor(form.identity) ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="inquiry-advisor-name" className={labelClass}>导师姓名 <span aria-hidden="true" className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                    <input
                      id="inquiry-advisor-name"
                      type="text"
                      required
                      readOnly={advisorNameFromProfile}
                      maxLength={50}
                      placeholder="导师姓名"
                      value={form.advisorName}
                      aria-invalid={advisorError === 'name' || undefined}
                      aria-describedby={advisorError === 'name' ? 'inquiry-advisor-name-error' : undefined}
                      onChange={(event) => {
                        if (advisorError === 'name') setAdvisorError(null);
                        setForm((current) => ({ ...current, advisorName: event.target.value }));
                      }}
                      className={`${inputClass(advisorError === 'name')}${advisorNameFromProfile ? ' bg-gray-50' : ''}`}
                    />
                    <CharCounter value={form.advisorName} max={50} className="mt-1 block text-right" />
                    {advisorError === 'name' && (
                      <p id="inquiry-advisor-name-error" role="alert" className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-error-text)] dark:text-red-200">
                        请填写导师姓名
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="inquiry-advisor-phone" className={labelClass}>导师电话</label>
                    <input
                      id="inquiry-advisor-phone"
                      type="tel"
                      readOnly={advisorPhoneFromProfile}
                      maxLength={50}
                      placeholder="导师电话"
                      value={form.advisorPhone}
                      aria-invalid={advisorError === 'phone' || undefined}
                      aria-describedby={advisorError === 'phone' ? 'inquiry-advisor-phone-error' : undefined}
                      onChange={(event) => {
                        if (advisorError === 'phone') setAdvisorError(null);
                        setForm((current) => ({ ...current, advisorPhone: event.target.value }));
                      }}
                      className={`${inputClass(advisorError === 'phone')}${advisorPhoneFromProfile ? ' bg-gray-50' : ''}`}
                    />
                    <CharCounter value={form.advisorPhone} max={50} className="mt-1 block text-right" />
                    {advisorError === 'phone' && (
                      <p id="inquiry-advisor-phone-error" role="alert" className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-error-text)] dark:text-red-200">
                        导师电话与订购人电话相同数字超过6位，请填写另一电话号码。
                      </p>
                    )}
                  </div>
                </div>
              ) : null}

              <div>
                <label htmlFor="inquiry-payment" className={labelClass}><span className="flex items-center gap-1.5"><CreditCard className="w-3.5 h-3.5" /> 付款方式 <span aria-hidden="true" className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></span></label>
                <select
                  id="inquiry-payment"
                  required
                  value={form.paymentMethod}
                  onChange={(e) => setForm(form => ({...form, paymentMethod: e.target.value }))}
                  className={`w-full px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                >
                  <option value="">请选择付款方式（必填）</option>
                  <option value="对公转账">对公转账</option>
                  <option value="锐竞平台">锐竞平台</option>
                  <option value="喀斯玛平台">喀斯玛平台</option>
                  <option value="支付宝">支付宝</option>
                </select>
              </div>

              <div>
                <label htmlFor="inquiry-notes" className={labelClass}><span className="flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" /> 备注 / 特殊需求</span></label>
                <textarea id="inquiry-notes" rows={3} placeholder="如：需要 COA 文档、指定批号、催单等..."
                  value={form.notes} onChange={(e) => setForm(form => ({...form, notes: e.target.value }))}
                  className={`w-full resize-none px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`} />
                <p className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                  请勿在备注或附件信息中填写患者个人隐私、临床病历、人类遗传资源数据或涉密实验资料。
                </p>
              </div>

              {rateLimitError && (
                <div role="alert" className="rounded-lg bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{rateLimitError}</div>
              )}

              <div className="pt-2">
                <LoadingButton
                  type="submit"
                  loading={submitting}
                  loadingLabel="正在提交询价"
                  onClick={(event) => {
                    if (status === 'authenticated') return;
                    event.preventDefault();
                    setShowAuthGate(true);
                  }}
                  className={`w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <Send aria-hidden="true" className="h-4 w-4" /> 提交询价请求
                  </span>
                </LoadingButton>
                <span className="sr-only" role="status">{submitting ? '正在提交询价' : ''}</span>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] text-center mt-2">提交即表示您同意我们的 <a href="/privacy" className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:underline`}>隐私政策</a> 和 <a href="/legal/sales-terms" className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:underline`}>销售条款</a></p>
              </div>
            </form>
          </div>

          <div className="lg:col-span-1">
            <div className={`sticky top-20 rounded-[1.15rem] p-5 ${uiSurfaces.panelStrong}`}>
              <h3 className="font-medium text-gray-800 mb-4">订单摘要</h3>
              <KeyValueList
                className="tabular-nums"
                items={[
                  { label: '商品种类', value: `${confirmedItems.length} 种` },
                  { label: '商品件数', value: `${confirmedItems.reduce((sum, item) => sum + item.quantity, 0)} 件` },
                  { label: '运费', value: '待客服确认' },
                  { label: '合计', value: <span className={`font-medium ${uiSurfaces.textInteractive}`}>待报价</span> },
                ]}
              />
            </div>
          </div>
        </div>
      </main>

      <MobileBottomNav />

      <SiteFooter />
      {showAuthGate && <InquiryAuthGate variant="modal" onClose={() => setShowAuthGate(false)} />}
    </div>
  );
}
