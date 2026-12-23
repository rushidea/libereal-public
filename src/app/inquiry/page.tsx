'use client';

import { useState, useEffect, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { useCart, getCartItemKey, QuickOrderItem, type ProductCartItem } from '@/context/CartContext';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { FileText, Send, CheckCircle, Package, Building2, User as UserIcon, Phone, Mail, MapPin, MessageSquare, CreditCard, ChevronRight, Minus, Plus, Trash2 } from 'lucide-react';
import ProductImage from '@/components/ProductImage';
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
  const { quickOrderItems, quickOrderIdGroups } = useMemo(() => {
    const merged = new Map<string, QuickOrderItem>();
    const idGroups = new Map<string, string[]>();
    for (const item of items) {
      if (!item.isQuickOrder) continue;
      const key = [
        item.brand.trim().toLowerCase(),
        item.catalogNumber.trim().toLowerCase(),
        (item.variantId ?? '').trim().toLowerCase(),
        (item.spec ?? '').trim().toLowerCase().replace(/\s+/g, ' '),
        item.unit.trim().toLowerCase(),
      ].join('|');
      const prev = merged.get(key);
      if (prev) {
        merged.set(key, { ...prev, quantity: prev.quantity + Math.max(1, item.quantity || 1) });
        const ids = idGroups.get(prev.quickId) ?? [prev.quickId];
        ids.push(item.quickId);
        idGroups.set(prev.quickId, ids);
      } else {
        merged.set(key, item);
        idGroups.set(item.quickId, [item.quickId]);
      }
    }
    return { quickOrderItems: [...merged.values()], quickOrderIdGroups: idGroups };
  }, [items]);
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

  const hasInquiryStickyBar = hydrated && status !== 'loading' && (
    (step === 'confirm' && unpricedItems.length > 0 && !serverPricingPending && !serverPricingFailed)
    || (step === 'form' && confirmedItems.length > 0)
  );
  useEffect(() => {
    if (!hasInquiryStickyBar) return;
    document.body.dataset.stickyCheckoutBar = 'true';
    return () => {
      delete document.body.dataset.stickyCheckoutBar;
    };
  }, [hasInquiryStickyBar]);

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
        const primaryId = (item as QuickOrderItem).quickId;
        for (const id of quickOrderIdGroups.get(primaryId) ?? [primaryId]) {
          removeItem(id);
        }
      }
    });
    setTimeout(() => {
      router.push('/cart');
    }, 2000);
  };

  const inputClass = (hasError: boolean) =>
    `min-h-[44px] w-full px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing} ${hasError ? uiSurfaces.inputError : ''}`;

  const labelClass = 'mb-1.5 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]';

  if (step === 'success') {
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader />

        <div className="flex flex-1 flex-col items-center justify-center px-4 py-20">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)]">
            <CheckCircle className="h-8 w-8 text-[var(--brand-color-primary)]" />
          </div>
          <InquirySteps step={step} />
          <h1 className="mb-3 text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
            询价请求已提交
          </h1>
          <p className="mb-2 max-w-md text-center text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
            感谢您的询价。我们的客服团队将在 <span className="font-medium text-[var(--brand-color-text)]">24 小时</span>内通过邮件或电话与您联系。
          </p>
          <p className="mb-8 text-center text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
            询价确认邮件已发送至 {form.email}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/products" className={`${uiSurfaces.primaryButton} min-h-[44px] px-6`}>
              继续浏览
            </Link>
            <Link href="/" className={`${uiSurfaces.buttonSecondary} min-h-[44px] px-6`}>
              返回首页
            </Link>
          </div>
        </div>

        <SiteFooter />
      </div>
    );
  }

  if (step === 'confirm') {
    const totalConfirmUnits = editStates.reduce((sum, s, i) => sum + (s?.quantity ?? unpricedItems[i]?.quantity ?? 1), 0);
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader />

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-36 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '购物车', href: '/cart' },
            { label: '询价确认' }
          ]} />

          <div className="mb-6 mt-2 flex flex-wrap items-center justify-between gap-4">
            <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
              询价产品确认
            </h1>
            <InquirySteps step={step} />
          </div>

          {status !== 'authenticated' && (
            <div className="mb-5">
              <InquiryAuthGate variant="banner" />
            </div>
          )}

          <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              <section className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] shadow-[var(--shadow-panel)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-3 sm:px-5">
                  <h2 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                    待询价商品清单
                  </h2>
                  <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    确认数量与期望货期
                  </span>
                </div>

                {serverPricingPending ? (
                  <div role="status" className="px-5 py-10 text-center text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                    正在核对商品价格与询价范围…
                  </div>
                ) : serverPricingFailed ? (
                  <div role="alert" className="space-y-3 px-5 py-8 text-center">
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
                  <div className="space-y-3 px-5 py-10 text-center">
                    <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">暂无需要询价的商品</p>
                    <Link href="/cart" className={`${uiSurfaces.buttonSecondary} inline-flex min-h-[44px] items-center px-4 ${uiSurfaces.focusRing}`}>
                      返回购物车
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--brand-color-hairline)]">
                    {unpricedItems.map((item, idx) => {
                      const productObj = 'product' in item ? item.product : null;
                      const itemName = productObj ? productObj.name : (item as QuickOrderItem).name;
                      const itemBrand = productObj ? productObj.brand : (item as QuickOrderItem).brand;
                      const itemCatalog = productObj ? productObj.catalogNumber : (item as QuickOrderItem).catalogNumber;
                      const itemSpec = productObj ? (productObj.spec || '单位') : (item as QuickOrderItem).unit;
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
                        <div key={idx} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-3 px-4 py-4 sm:gap-x-4 sm:px-5">
                          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-white p-1">
                            {productObj ? (
                              <ProductImage
                                product={productObj}
                                alt={itemName}
                                sizes="48px"
                                className="object-contain p-0.5"
                                fallback={<Package aria-hidden="true" className="h-5 w-5 text-[var(--brand-color-text-quaternary)]" />}
                              />
                            ) : (
                              <Package aria-hidden="true" className="h-5 w-5 text-[var(--brand-color-text-tertiary)]" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1 basis-44 space-y-1">
                            <p className="break-words text-[length:var(--type-body)] font-medium leading-[var(--type-leading-card-title)] text-[var(--brand-color-text)]">
                              {itemName}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                                {itemBrand} · {itemCatalog}{itemSpec ? ` · ${itemSpec}` : ''}
                              </span>
                              <span className="inline-flex items-center gap-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)]">
                                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-warning-text)]" />
                                <span>待报价</span>
                              </span>
                            </div>
                          </div>

                          <div className="flex w-full items-center justify-between gap-2.5 sm:w-auto sm:justify-end">
                            <div>
                              <label className="sr-only" htmlFor={`inquiry-quantity-${itemId}`}>数量</label>
                              <div className="inline-flex min-h-[44px] items-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)]">
                                <button
                                  type="button"
                                  onClick={() => setQuantity(currentEdit.quantity - 1)}
                                  className={`flex h-11 w-10 items-center justify-center text-[var(--brand-color-text-secondary)] transition hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 ${uiSurfaces.focusRing}`}
                                  disabled={currentEdit.quantity <= 1}
                                  aria-label="减少数量"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <input
                                  id={`inquiry-quantity-${itemId}`}
                                  inputMode="numeric"
                                  type="number"
                                  min="1"
                                  value={currentEdit.quantity}
                                  onChange={(e) => setQuantity(parseInt(e.target.value, 10) || 1)}
                                  className="h-10 w-11 min-w-0 border-0 bg-transparent text-center text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)] outline-none focus:ring-0"
                                />
                                <button
                                  type="button"
                                  onClick={() => setQuantity(currentEdit.quantity + 1)}
                                  className={`flex h-11 w-10 items-center justify-center text-[var(--brand-color-text-secondary)] transition hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                                  aria-label="增加数量"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="min-w-[7rem]">
                              <label htmlFor={`inquiry-lead-time-${itemId}`} className="sr-only">可等待的最长时间</label>
                              <select
                                id={`inquiry-lead-time-${itemId}`}
                                value={currentEdit.maxLeadTime}
                                onChange={(e) => {
                                  const newStates = [...editStates];
                                  newStates[idx] = { ...newStates[idx], maxLeadTime: e.target.value };
                                  setEditStates(newStates);
                                }}
                                className={`min-h-[44px] w-full px-2.5 py-0 text-[length:var(--type-card-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                              >
                                {LEAD_TIME_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.value ? `货期：${opt.label}` : '货期：不限'}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                const ids = quickOrderIdGroups.get(itemId) ?? [itemId];
                                ids.forEach((id) => removeItem(id));
                              }}
                              className={`inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-tertiary)] transition hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                              aria-label="移除询价产品"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            <aside
              aria-label="询价摘要"
              className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5 tabular-nums shadow-[var(--shadow-panel)] lg:col-span-1 lg:sticky lg:top-20"
            >
              <h2 className="mb-4 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                询价摘要
              </h2>

              <KeyValueList
                className="mb-4"
                items={[
                  { label: '待报价种类', value: `${unpricedItems.length} 种` },
                  { label: '总数量', value: `${totalConfirmUnits} 件` },
                  { label: '报价时效', value: <span className="text-[var(--brand-color-success-text)]">预计 1–2 工作日内反馈</span> },
                ]}
              />

              <div className="mb-4 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[length:var(--type-card-meta)] leading-relaxed text-[var(--brand-color-text-secondary)]">
                提交后由专属客户经理确认含税报价与交期，支持导出正式报价单用于高校采购审批。
              </div>

              <div className="max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] max-lg:z-30 max-lg:flex max-lg:items-center max-lg:justify-between max-lg:gap-3 max-lg:rounded-[var(--brand-border-radius-lg)] max-lg:border max-lg:border-[var(--brand-color-border)] max-lg:bg-[var(--brand-color-bg-container)] max-lg:px-3.5 max-lg:py-2.5 max-lg:shadow-[var(--shadow-panel-strong)]">
                <div className="min-w-0 lg:hidden">
                  <p className="text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">
                    {unpricedItems.length} 项待报价
                  </p>
                  <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    共 {totalConfirmUnits} 件
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmItems}
                  disabled={serverPricingPending || serverPricingFailed || unpricedItems.length === 0}
                  className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! min-h-[44px] shrink-0 px-5 text-[length:var(--type-button)] disabled:opacity-50 lg:w-full`}
                >
                  <span>下一步：填写询价信息</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <Link
                href="/cart"
                className="mt-3 block text-center text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)] transition-colors hover:text-[var(--brand-color-text-interactive)]"
              >
                返回购物车修改
              </Link>
            </aside>
          </div>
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

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-36 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '购物车', href: '/cart' },
          { label: '确认询价' }
        ]} />

        <div className="mb-6 mt-2 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-[var(--brand-border-radius)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-primary)]">
              <FileText className="h-5 w-5" />
            </div>
            <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
              提交询价
            </h1>
          </div>
          <InquirySteps step={step} />
        </div>

        {status !== 'authenticated' && (
          <div className="mb-5">
            <InquiryAuthGate variant="banner" />
          </div>
        )}

        <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-3">
          <div className="min-w-0 space-y-6 lg:col-span-2">
            <section className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] shadow-[var(--shadow-panel)]">
              <div className="border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-5 py-3.5">
                <h2 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] text-[var(--brand-color-text)]">
                  询价商品
                </h2>
              </div>
              <div className="divide-y divide-[var(--brand-color-hairline)]">
                {confirmedItems.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-3.5 px-5 py-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]">
                      <Package className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{item.name}</p>
                      <p className="mt-0.5 font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                        {item.brand} · {item.catalogNumber}{item.unit && ` · ${item.unit}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-warning-text)]">待报价</p>
                      <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                        × {item.quantity}{item.maxLeadTime ? ` · ${item.maxLeadTime}天` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <form
              id="inquiry-submit-form"
              onSubmit={handleSubmit}
              className="space-y-5 rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5 shadow-[var(--shadow-panel)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--brand-color-hairline)] pb-3">
                <h2 className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)]">
                  联系方式与收货信息
                </h2>
                <div className="empty:hidden">
                  <OrganizationContextSelect value={organizationId} onChange={setOrganizationId} />
                </div>
              </div>

              {savedAddresses.length > 0 && (
                <div>
                  <label htmlFor="inquiry-saved-address" className={labelClass}>已保存的收货地址</label>
                  <select
                    id="inquiry-saved-address"
                    value={selectedAddressId}
                    onChange={(e) => {
                      const address = savedAddresses.find((item) => item.id === e.target.value);
                      if (address) {
                        applySavedAddress(address);
                      } else {
                        setSelectedAddressId('');
                      }
                    }}
                    className={`min-h-[44px] w-full px-3.5 py-0 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                  >
                    <option value="">手动填写当前收货信息</option>
                    {savedAddresses.map((address) => (
                      <option key={address.id} value={address.id}>
                        {(address.label || '收货地址')} · {address.name} · {address.phone} · {address.address}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="inquiry-name" className={labelClass}><span className="flex items-center gap-1.5"><UserIcon className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 姓名 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></span></label>
                  <input id="inquiry-name" required type="text" placeholder="张三"
                    value={form.name} onChange={(e) => setForm((curr) => ({ ...curr, name: e.target.value }))}
                    className={inputClass(!form.name)} />
                </div>
                <div>
                  <label htmlFor="inquiry-email" className={labelClass}><span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 邮箱 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></span></label>
                  <input id="inquiry-email" required type="email" placeholder="you@institution.edu.cn"
                    value={form.email} onChange={(e) => setForm((curr) => ({ ...curr, email: e.target.value }))}
                    className={inputClass(!form.email)} />
                </div>
                <div>
                  <label htmlFor="inquiry-phone" className={labelClass}><span className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 电话 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></span></label>
                  <input id="inquiry-phone" required type="tel" placeholder="138 0000 0000"
                    value={form.phone} onChange={(e) => {
                      if (advisorError === 'phone') setAdvisorError(null);
                      setForm((curr) => ({ ...curr, phone: e.target.value }));
                    }}
                    className={`${inputClass(!form.phone)} tabular-nums`} />
                </div>
                <div>
                  <label htmlFor="inquiry-institution" className={labelClass}><span className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 单位/机构 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></span></label>
                  <input id="inquiry-institution" required type="text" placeholder="上海生物化学研究所"
                    value={form.institution} onChange={(e) => setForm((curr) => ({ ...curr, institution: e.target.value }))}
                    className={inputClass(!form.institution)} />
                </div>
                <div>
                  <label htmlFor="inquiry-department" className={labelClass}>部门</label>
                  <input id="inquiry-department" type="text" placeholder="细胞生物学实验室"
                    value={form.department} onChange={(e) => setForm((curr) => ({ ...curr, department: e.target.value }))}
                    className={inputClass(false)} />
                </div>
                <div>
                  <label htmlFor="inquiry-payment" className={labelClass}><span className="flex items-center gap-1.5"><CreditCard className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 付款方式 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></span></label>
                  <select
                    id="inquiry-payment"
                    required
                    value={form.paymentMethod}
                    onChange={(e) => setForm((curr) => ({ ...curr, paymentMethod: e.target.value }))}
                    className={`min-h-[44px] w-full px-3.5 py-0 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                  >
                    <option value="">请选择付款方式（必填）</option>
                    <option value="对公转账">对公转账</option>
                    <option value="锐竞平台">锐竞平台</option>
                    <option value="喀斯玛平台">喀斯玛平台</option>
                    <option value="支付宝">支付宝</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="inquiry-address" className={labelClass}><span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 通讯地址</span></label>
                <input id="inquiry-address" type="text" placeholder="上海市浦东新区张江高科技园区..."
                  value={form.address} onChange={(e) => setForm((curr) => ({ ...curr, address: e.target.value }))}
                  className={inputClass(false)} />
              </div>

              {identityRequiresAdvisor(form.identity) ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="inquiry-advisor-name" className={labelClass}>导师姓名 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></label>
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
                      className={`${inputClass(advisorError === 'name')}${advisorNameFromProfile ? ' bg-[var(--brand-color-bg-disabled)]' : ''}`}
                    />
                    <CharCounter value={form.advisorName} max={50} className="mt-1 block text-right" />
                    {advisorError === 'name' && (
                      <p id="inquiry-advisor-name-error" role="alert" className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]">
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
                      className={`${inputClass(advisorError === 'phone')} tabular-nums${advisorPhoneFromProfile ? ' bg-[var(--brand-color-bg-disabled)]' : ''}`}
                    />
                    <CharCounter value={form.advisorPhone} max={50} className="mt-1 block text-right" />
                    {advisorError === 'phone' && (
                      <p id="inquiry-advisor-phone-error" role="alert" className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]">
                        导师电话与订购人电话相同数字超过6位，请填写另一电话号码。
                      </p>
                    )}
                  </div>
                </div>
              ) : null}

              <div>
                <label htmlFor="inquiry-notes" className={labelClass}><span className="flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" /> 备注 / 特殊需求</span></label>
                <textarea id="inquiry-notes" rows={3} placeholder="如：需要 COA 文档、指定批号、催单等..."
                  value={form.notes} onChange={(e) => setForm((curr) => ({ ...curr, notes: e.target.value }))}
                  className={`w-full resize-none px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`} />
                <p className="mt-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                  请勿在备注或附件信息中填写患者个人隐私、临床病历、人类遗传资源数据或涉密实验资料。
                </p>
              </div>

              {rateLimitError && (
                <div role="alert" className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">
                  {rateLimitError}
                </div>
              )}
            </form>
          </div>

          <aside className="lg:col-span-1 lg:sticky lg:top-20" aria-label="询价摘要">
            <div className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5 tabular-nums shadow-[var(--shadow-panel)]">
              <h3 className="mb-4 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                订单摘要
              </h3>
              <KeyValueList
                className="mb-4"
                items={[
                  { label: '商品种类', value: `${confirmedItems.length} 种` },
                  { label: '商品件数', value: `${confirmedItems.reduce((sum, item) => sum + item.quantity, 0)} 件` },
                  { label: '运费', value: '待客服确认' },
                  { label: '合计', value: <span className={`font-medium ${uiSurfaces.textInteractive}`}>待报价</span> },
                ]}
              />

              <div className="mb-4 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[length:var(--type-card-meta)] leading-relaxed text-[var(--brand-color-text-secondary)]">
                提交后由专属客户经理确认含税报价与交期，支持导出正式报价单用于高校采购审批。
              </div>

              <div className="max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] max-lg:z-30 max-lg:flex max-lg:items-center max-lg:justify-between max-lg:gap-3 max-lg:rounded-[var(--brand-border-radius-lg)] max-lg:border max-lg:border-[var(--brand-color-border)] max-lg:bg-[var(--brand-color-bg-container)] max-lg:px-3.5 max-lg:py-2.5 max-lg:shadow-[var(--shadow-panel-strong)]">
                <div className="min-w-0 lg:hidden">
                  <p className="text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">
                    {confirmedItems.length} 项待报价
                  </p>
                  <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    待客服确认报价
                  </p>
                </div>
                <LoadingButton
                  type="submit"
                  form="inquiry-submit-form"
                  loading={submitting}
                  loadingLabel="正在提交询价"
                  onClick={(event) => {
                    if (status === 'authenticated') return;
                    event.preventDefault();
                    setShowAuthGate(true);
                  }}
                  className={`min-h-[44px] shrink-0 px-5 text-[length:var(--type-button)] lg:w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <Send aria-hidden="true" className="h-4 w-4" /> 提交询价请求
                  </span>
                </LoadingButton>
              </div>
              <span className="sr-only" role="status">{submitting ? '正在提交询价' : ''}</span>
              <p className="mt-3 text-center text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                提交即表示您同意我们的 <a href="/privacy" className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:underline`}>隐私政策</a> 和 <a href="/legal/sales-terms" className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:underline`}>销售条款</a>
              </p>
            </div>
          </aside>
        </div>
      </main>

      <MobileBottomNav />

      <SiteFooter />
      {showAuthGate && <InquiryAuthGate variant="modal" onClose={() => setShowAuthGate(false)} />}
    </div>
  );
}
