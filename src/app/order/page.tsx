'use client';

import { useState, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useCart, getCartItemKey, ProductCartItem, QuickOrderItem } from '@/context/CartContext';
import { useRouter } from 'next/navigation';
import Image from 'next/image';

import SiteFooter from '@/components/SiteFooter';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { CheckCircle, MapPin, Plus, CreditCard, Package, Coins } from 'lucide-react';
import type { Product } from '@/types/Product';
import Breadcrumb from '@/components/Breadcrumb';
import LegalConsentModal from '@/components/legal/LegalConsentModal';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import PricingBreakdown from '@/components/order/PricingBreakdown';
import OrganizationContextSelect from '@/components/account/OrganizationContextSelect';
import { InputAffix, KeyValueList, LoadingButton, Modal, StepIndicator } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { clearCheckoutAttempt, getOrCreateCheckoutAttempt } from '@/lib/checkout-attempt';
import { usePromotionPreview } from '@/components/promotions/usePromotionPreview';
import type { CheckoutDualWalletBalance } from '@/components/checkout/CheckoutPaymentFields';
import type { CustomerSafeDualWalletSummary } from '@/lib/points-dual-wallet-checkout';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';

interface Address {
  id: string;
  name: string;
  phone: string;
  address: string;
  institution: string | null;
  label: string | null;
  isDefault: boolean | number;
}

function isDefaultAddress(address: Address): boolean {
  return address.isDefault === true || address.isDefault === 1;
}

interface InquiryProduct {
  name: string;
  brand: string;
  catalogNumber: string;
  price: number | null;
  quantity: number;
  isQuickOrder?: boolean;
}

interface PaymentMethod {
  value: string;
  label: string;
  icon?: string;
  image?: string;
}

interface PricingPreviewItem {
  productId: string | null;
  catalogNumber: string | null;
  unitPrice: number | null;
  originalUnitPrice?: number | null;
  includedPromotionDiscount?: number;
  priceTiers?: Array<{ unitPrice: number; quantity: number }>;
  finalUnitPrice?: number;
  quantity: number;
  lineTotal: number;
  finalLineTotal: number;
  promotionDiscount?: number;
  promotionLabels?: string[];
  pricingSnapshot: string;
}

interface PricingPreview {
  pricingRevision?: string;
  checkoutRevision?: string;
  subtotal: number;
  adjustmentTotal?: number;
  promotionDiscount: number;
  promotionAdjustments: { label: string; amount: number }[];
  adjustments: { type: string; amount: number }[];
  totalBeforePoints?: number;
  total?: number;
  coupon?: {
    type: string;
    label: string;
    amount: number;
    reason: string | null;
    scopeLabel?: string | null;
  } | null;
  couponError?: string | null;
  couponScopeLabel?: string | null;
  points?: {
    personalPoints: number;
    groupPoints: number;
    groupId: string | null;
    pointsDiscount: number;
    payableBeforePoints: number;
    payableAfterPoints: number;
  } | null;
  dualWallet?: CustomerSafeDualWalletSummary | null;
  items: PricingPreviewItem[];
}

interface PointsBalance {
  rate: number;
  personalPoints: number;
  group: {
    id: string;
    name: string;
    points: number;
    role: string;
    status: string;
    locked: boolean;
    usable: boolean;
  } | null;
  dualWallet?: CheckoutDualWalletBalance | null;
}

const PAYMENT_METHODS: PaymentMethod[] = ORDER_PAYMENT_METHODS.map((method) => ({
  value: method.value,
  label: method.label,
  image: method.value === 'alipay' ? '/images/payments/alipay-payment.png' : undefined,
}));

export default function OrderCheckoutPage() {
  const { items, removeItem, syncFromDb, syncToDb, promotionPreference, setPromotionPreference,
    promotionViewerKey, promotionIdentityReady, promotionIdentityError, promotionQuoteGeneration } = useCart();
  const { data: session } = useSession();
  const productItems = items.filter((item): item is ProductCartItem => !item.isQuickOrder);
  const cartPricing = usePromotionPreview(productItems, promotionViewerKey, { promotionPreference,
    viewerReady: promotionIdentityReady, identityError: promotionIdentityError, quoteGeneration: promotionQuoteGeneration });
  const cartPricingKey = JSON.stringify(cartPricing.serverLineTotals ?? null);
  const cartPricingUnavailable = cartPricing.loading || cartPricing.issues.some((issue) => issue.ruleId === 'load' || issue.ruleId === 'invalid');
  const classificationKey = JSON.stringify([productItems.map((item) => [getCartItemKey(item), item.quantity, item.addon?.addonPrice ?? null]),
    cartPricingKey, cartPricingUnavailable, cartPricing.viewKey ?? null, promotionViewerKey, promotionPreference]);
  const router = useRouter();
  const [cartReady, setCartReady] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [newAddress, setNewAddress] = useState({ name: '', phone: '', address: '', institution: '' });
  const [paymentMethod, setPaymentMethod] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [showInquiryModal, setShowInquiryModal] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [pendingCheckoutAction, setPendingCheckoutAction] = useState<'spot' | 'mixed' | null>(null);
  const [checkoutAcceptedLegalIds, setCheckoutAcceptedLegalIds] = useState<string[]>([]);
  const [inquiryItems, setInquiryItems] = useState<InquiryProduct[]>([]);
  const [spotItems, setSpotItems] = useState<ProductCartItem[]>([]);
  const [classifiedKey, setClassifiedKey] = useState('');
  const [pricingResult, setPricingPreview] = useState<PricingPreview | null>(null);
  const [pricingResultKey, setPricingResultKey] = useState('');
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingErrorState, setPricingError] = useState('');
  const [pricingErrorKey, setPricingErrorKey] = useState('');
  const [pointsBalance, setPointsBalance] = useState<PointsBalance | null>(null);
  const [personalPointsInput, setPersonalPointsInput] = useState(0);
  const [groupPointsInput, setGroupPointsInput] = useState(0);
  const [useCashWallet, setUseCashWallet] = useState(false);
  const [cashWalletYuanInput, setCashWalletYuanInput] = useState('0');
  const [useRebatePoints, setUseRebatePoints] = useState(false);
  const [rebatePointsInput, setRebatePointsInput] = useState('0');
  const [useGroupWallets, setUseGroupWallets] = useState(true);
  const [useLegacyPointsFallback, setUseLegacyPointsFallback] = useState(false);
  const [pointsError, setPointsError] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const [usableCoupons, setUsableCoupons] = useState<Array<{
    instanceId: string;
    code: string;
    name: string;
    scopeLabel: string;
    type: string;
    threshold: number;
    discount: number;
  }>>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [pricingRevision, setPricingRevision] = useState('');
  const [pricingRefreshNonce, setPricingRefreshNonce] = useState(0);
  const submitInFlightRef = useRef(false);
  const hasDualWalletPayload = Boolean(pointsBalance?.dualWallet);
  const isDualWalletMode = hasDualWalletPayload && !useLegacyPointsFallback;
  const parsedCashWalletCents = useCashWallet
    ? Math.max(0, Math.round((Number(cashWalletYuanInput) || 0) * 100))
    : 0;
  const parsedRebatePoints = useRebatePoints
    ? Math.max(0, Math.floor(Number(rebatePointsInput) || 0))
    : 0;
  const pricingRequestKey = JSON.stringify([
    classificationKey,
    promotionPreference,
    paymentMethod,
    isDualWalletMode ? 'dual_wallet' : 'legacy',
    isDualWalletMode ? parsedCashWalletCents : personalPointsInput,
    isDualWalletMode ? parsedRebatePoints : groupPointsInput,
    useGroupWallets,
    pointsBalance?.group?.id ?? null,
    pointsBalance?.group?.usable ?? false,
    couponCode,
    organizationId,
    pricingRefreshNonce,
  ]);
  // Never expose or submit a quote made for another cart, identity, option or checkout input.
  const pricingPreview = pricingResultKey === pricingRequestKey && classifiedKey === classificationKey && !cartPricingUnavailable
    ? pricingResult : null;
  const pricingError = pricingErrorKey === pricingRequestKey ? pricingErrorState : '';


  useEffect(() => {
    let active = true;
    syncFromDb().finally(() => {
      if (active) setCartReady(true);
    });
    fetch('/api/coupons')
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => { if (active && Array.isArray(data)) setUsableCoupons(data); })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const allProductItems = items.filter((i): i is ProductCartItem => !i.isQuickOrder);
    const allQuickOrderItems = items.filter(i => i.isQuickOrder) as QuickOrderItem[];
    if (cartPricingUnavailable) { setSpotItems([]); setInquiryItems([]); setClassifiedKey(classificationKey); return; }
    const totals = cartPricing.serverLineTotals;
    const isSpot = (item: ProductCartItem, index: number) => totals ? totals[index] !== null : isPricedProduct(item.product);
    const spot = allProductItems.filter(isSpot);
    const inquiry: InquiryProduct[] = [
      ...allProductItems.filter((item, index) => !isSpot(item, index)).map(i => ({
        name: i.product.name,
        brand: i.product.brand,
        catalogNumber: i.product.catalogNumber,
        price: getEffectiveProductPrice(i.product) || null,
        quantity: i.quantity,
        isQuickOrder: false,
      })),
      ...allQuickOrderItems.map(q => ({
        name: q.name,
        brand: q.brand,
        catalogNumber: q.catalogNumber,
        price: null as number | null,
        quantity: q.quantity,
        isQuickOrder: true,
      })),
    ];
    setSpotItems(spot);
    setInquiryItems(inquiry);
    setClassifiedKey(classificationKey);
  }, [items, classificationKey, cartPricingKey, cartPricingUnavailable]);

  useEffect(() => {
    if (!cartReady || classifiedKey !== classificationKey || cartPricingUnavailable || promotionIdentityReady === false || spotItems.length === 0) {
      setPricingPreview(null);
      setPricingResultKey('');
      setPricingRevision('');
      setPricingLoading(false);
      setPricingError('');
      return;
    }

    const controller = new AbortController();
    setPricingLoading(true);
    setPricingPreview(null);
    setPricingResultKey('');
    setPricingRevision('');
    setPricingError('');
    setPointsError('');
    setCouponError('');

    const previewItems = spotItems.map((item) => {
      const product = (item as { product: import('@/types/Product').Product }).product;
      return {
        productId: product.id,
        variantId: product.variantId || null,
        catalogNumber: product.catalogNumber,
        brand: product.brand,
        name: product.name,
        price: getEffectiveProductPrice(product),
        quantity: item.quantity,
        // 换购/赠品行促销标记（服务端定价预览据此按原价计价并计算活动优惠）
        promoMark: !item.isQuickOrder && item.addon ? { ruleId: item.addon.ruleId, price: item.addon.addonPrice, choice: product.catalogNumber } : null,
      };
    });

    const previewBody = isDualWalletMode
      ? {
          items: previewItems,
          promotionPreference: promotionPreference ?? undefined,
          paymentMethod: paymentMethod || undefined,
          pointsMode: 'dual_wallet' as const,
          requestedCashWalletCents: parsedCashWalletCents,
          requestedRebatePoints: parsedRebatePoints,
          useGroupWallets,
          groupId: pointsBalance?.dualWallet?.group?.usable && useGroupWallets ? pointsBalance.dualWallet.group.id : undefined,
          organizationId: organizationId || undefined,
          couponCode: couponCode.trim() || undefined,
        }
      : {
          items: previewItems,
          promotionPreference: promotionPreference ?? undefined,
          paymentMethod: paymentMethod || undefined,
          personalPoints: personalPointsInput,
          groupPoints: groupPointsInput,
          groupId: pointsBalance?.group?.usable ? pointsBalance.group.id : undefined,
          organizationId: organizationId || undefined,
          couponCode: couponCode.trim() || undefined,
        };

    fetch('/api/orders/pricing-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(previewBody),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (
            (isDualWalletMode && (parsedCashWalletCents > 0 || parsedRebatePoints > 0))
            || (!isDualWalletMode && (personalPointsInput > 0 || groupPointsInput > 0))
          ) {
            setPointsError(data.error || '积分抵扣无效');
          }
          if (couponCode.trim()) {
            setCouponError(data.error || '优惠券不可用');
          }
          throw new Error(data.error || '价格计算失败');
        }
        if (controller.signal.aborted) return;
        setPointsError('');
        setCouponError(data.couponError || '');
        setPricingPreview(data as PricingPreview);
        setPricingResultKey(pricingRequestKey);
        setPricingRevision(typeof data.checkoutRevision === 'string'
          ? data.checkoutRevision
          : typeof data.pricingRevision === 'string' ? data.pricingRevision : '');
      })
      .catch((previewError: unknown) => {
        if (controller.signal.aborted) return;
        setPricingPreview(null);
        setPricingResultKey('');
        setPricingRevision('');
        setPricingErrorKey(pricingRequestKey);
        setPricingError(previewError instanceof Error ? previewError.message : '价格计算失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) setPricingLoading(false);
      });

    return () => controller.abort();
  }, [spotItems, cartReady, classifiedKey, classificationKey, cartPricingUnavailable, promotionIdentityReady, pricingRequestKey,
    paymentMethod, isDualWalletMode, parsedCashWalletCents, parsedRebatePoints, useGroupWallets, personalPointsInput, groupPointsInput,
    pointsBalance?.group?.id, pointsBalance?.group?.usable, pointsBalance?.dualWallet?.group?.id, pointsBalance?.dualWallet?.group?.usable,
    couponCode, organizationId, pricingRefreshNonce, promotionPreference]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/points/balance')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setPointsBalance(data as PointsBalance);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (cartReady && items.filter(i => !i.isQuickOrder).length === 0) {
      router.replace('/cart');
    }
  }, [cartReady, items, router]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/addresses')
      .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data: unknown) => {
        if (cancelled || !Array.isArray(data)) return;
        const list = data as Address[];
        setAddresses(list);
        const defaultAddr = list.find(isDefaultAddress) || list[0];
        if (defaultAddr) setSelectedAddressId(defaultAddr.id);
      })
      .catch((status) => {
        if (cancelled) return;
        if (status === 401) {
          router.replace('/login?callbackUrl=/order');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  const pricingConfirmed = classifiedKey === classificationKey && !cartPricingUnavailable && !pricingLoading && !pricingError
    && (spotItems.length === 0 || pricingPreview !== null);
  const spotSubtotal = pricingPreview?.subtotal ?? 0;

  const promoDiscount = pricingPreview?.promotionDiscount ?? 0;
  const isPlatformPayment = paymentMethod === 'rjmart' || paymentMethod === 'casmart';
  const platformFee = pricingPreview?.adjustments.find((entry) => entry.type === 'platform_fee')?.amount ?? 0;
  const transferFee = pricingPreview?.adjustments.find((entry) => entry.type === 'transfer_fee')?.amount ?? 0;
  const cashWalletDiscount = pricingPreview?.dualWallet
    ? pricingPreview.dualWallet.totals.cashWalletCentsUsed / 100
    : 0;
  const rebatePointsDiscount = pricingPreview?.dualWallet
    ? pricingPreview.dualWallet.totals.redeemedRebatePoints / 100
    : 0;
  const dualWalletEarnedPoints = pricingPreview?.dualWallet?.totals.earnedRebatePoints ?? 0;
  const pointsDiscount = pricingPreview?.dualWallet
    ? Math.round((cashWalletDiscount + rebatePointsDiscount) * 100) / 100
    : (pricingPreview?.points?.pointsDiscount ?? 0);
  // 服务端 total 包含活动、优惠券、费用和积分，展示时保持原值。
  const total = pricingPreview?.total ?? spotSubtotal;

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  const getFulfillmentStatus = (product: Product) => {
    const leadTime = product.leadTime?.trim();
    if (!product.inStock) {
      return {
        label: '暂时缺货',
        detail: leadTime ? `预计 ${leadTime}` : '需确认交期',
        className: 'text-amber-800 dark:text-amber-200',
      };
    }
    return {
      label: leadTime === '现货' || !leadTime ? '现货' : '可订购',
      detail: leadTime && leadTime !== '现货' ? `货期 ${leadTime}` : '',
      className: uiSurfaces.textInteractive,
    };
  };

  const handleSaveNewAddress = async () => {
    if (!newAddress.name || !newAddress.phone || !newAddress.address) {
      setError('请填写收货人、手机和收货地址');
      return;
    }
    setError('');
    try {
      const res = await fetch('/api/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...newAddress, isDefault: addresses.length === 0 }),
      });
      const addr = await res.json();
      if (!res.ok) throw new Error(addr.error);
      setAddresses(prev => [addr, ...prev]);
      setSelectedAddressId(addr.id);
      setShowNewAddress(false);
      setNewAddress({ name: '', phone: '', address: '', institution: '' });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '保存地址失败');
    }
  };

  const handleSubmit = async () => {
    if (!pricingConfirmed) { setError('购物车价格尚未确认，请刷新后重试'); return; }
    if (!selectedAddressId && !showNewAddress) {
      setError('请选择或添加收货地址');
      return;
    }
    if (!paymentMethod) {
      setError('请选择付款方式');
      return;
    }

    const hasSpot = spotItems.length > 0;
    const hasInquiry = inquiryItems.length > 0;

    if (hasSpot && hasInquiry) {
      setPendingCheckoutAction('mixed');
      setShowLegalModal(true);
      return;
    }

    if (hasSpot) {
      setPendingCheckoutAction('spot');
      setShowLegalModal(true);
      return;
    } else if (hasInquiry) {
      router.push('/inquiry');
    }
  };

  const handleLegalConfirm = async (acceptedLegalIds: string[]) => {
    if (pendingCheckoutAction === 'mixed') {
      setCheckoutAcceptedLegalIds(acceptedLegalIds);
      setShowLegalModal(false);
      setShowInquiryModal(true);
      return;
    }
    setShowLegalModal(false);
    await createSpotOrder(acceptedLegalIds);
  };

  const createSpotOrder = async (acceptedLegalIds: string[] = []) => {
    if (submitInFlightRef.current || submitting) return;
    if (!pricingConfirmed || !pricingPreview) {
      setError('购物车价格尚未确认，请刷新后重试'); return;
    }
    submitInFlightRef.current = true;
    if (!selectedAddressId && !showNewAddress) {
      setError('请选择或添加收货地址');
      submitInFlightRef.current = false;
      return;
    }
    if (!paymentMethod) {
      setError('请选择付款方式');
      submitInFlightRef.current = false;
      return;
    }

    const addrToUse = showNewAddress
      ? newAddress
      : addresses.find(a => a.id === selectedAddressId);

    if (!addrToUse || !addrToUse.name || !addrToUse.phone || !addrToUse.address) {
      setError('请填写收货人、手机和收货地址');
      submitInFlightRef.current = false;
      return;
    }

    // Saving an address is the separate explicit action above. Checkout captures
    // the submitted address without creating another address on an uncertain retry.
    const addressId = showNewAddress ? null : selectedAddressId;

    setSubmitting(true);
    setError('');

    try {
      const orderItems = spotItems.map(item => ({
        productId: item.product.id,
        variantId: item.product.variantId || null,
        name: item.product.name,
        brand: item.product.brand,
        catalogNumber: item.product.catalogNumber,
        spec: item.product.spec || null,
        unit: item.product.salesUnit || null,
        price: getEffectiveProductPrice(item.product),
        quantity: item.quantity,
        shippedQty: 0,
        leadTime: null,
        status: 'pending',
        // 换购/赠品行促销标记（服务端据此校验额度并按原价计价）
        promoMark: item.addon
          ? { ruleId: item.addon.ruleId, price: item.addon.addonPrice, choice: item.product.catalogNumber }
          : null,
      }));

      const requestIntent = {
        items: orderItems,
        promotionPreference: promotionPreference ?? undefined,
        paymentMethod,
        addressId,
        addressName: addrToUse.name,
        addressPhone: addrToUse.phone,
        addressText: addrToUse.address,
        addressInstitution: addrToUse.institution || null,
        acceptedLegalIds: [...acceptedLegalIds].sort(),
        ...(isDualWalletMode
          ? {
              pointsMode: 'dual_wallet' as const,
              requestedCashWalletCents: parsedCashWalletCents,
              requestedRebatePoints: parsedRebatePoints,
              useGroupWallets,
              groupId: pointsBalance?.dualWallet?.group?.usable && useGroupWallets ? pointsBalance.dualWallet.group.id : undefined,
            }
          : {
              personalPoints: personalPointsInput,
              groupPoints: groupPointsInput,
              groupId: pointsBalance?.group?.usable ? pointsBalance.group.id : undefined,
            }),
        couponCode: couponCode.trim() || undefined,
        organizationId: organizationId || undefined,
      };
      const { attemptId: checkoutAttemptId } = await getOrCreateCheckoutAttempt('order', { ...requestIntent, actorId: session?.user?.id ?? null });
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': checkoutAttemptId },
        body: JSON.stringify({ ...requestIntent, checkoutAttemptId, checkoutRevision: pricingRevision }),
      });

      if (!res.ok) {
        const data = await res.json();
        if (res.status === 409 && (data.code === 'CHECKOUT_REVALIDATION_REQUIRED' || data.code === 'CHECKOUT_REVISION_MISMATCH')) {
          setPricingPreview(null);
          setPricingRevision('');
          setPricingRefreshNonce((value) => value + 1);
          throw new Error('价格或活动已变化，请重新确认后再提交');
        }
        if (res.status === 409) {
          setPricingPreview(null); setPricingResultKey(''); setPricingRevision('');
          setPricingErrorKey(pricingRequestKey); setPricingError(data.error || '价格或活动已变化，请重新确认');
        }
        throw new Error(data.error || '创建订单失败');
      }

      const data = await res.json();
      try { window.sessionStorage.setItem('libereal:last-checkout-order-id', data.orderId); } catch {}

      if (paymentMethod === 'alipay') {
        // Order creation already succeeded. Keep its durable id as the recovery
        // handle even when the payment request or response cannot be completed.
        try {
          const paymentRes = await fetch(`/api/orders/${encodeURIComponent(data.orderId)}/alipay`, { method: 'POST' });
          const paymentData = await paymentRes.json() as { redirectUrl?: unknown };
          if (!paymentRes.ok || typeof paymentData.redirectUrl !== 'string') {
            router.push(`/account/orders/${encodeURIComponent(data.orderId)}`);
            return;
          }
          spotItems.forEach(item => removeItem(getCartItemKey(item)));
          syncToDb(inquiryItems.length > 0 ? items.filter((item) => item.isQuickOrder || !spotItems.some((spot) => getCartItemKey(spot) === getCartItemKey(item))) : []);
          clearCheckoutAttempt('order');
          window.location.assign(paymentData.redirectUrl);
          return;
        } catch {
          router.push(`/account/orders/${encodeURIComponent(data.orderId)}`);
          return;
        }
      }

      spotItems.forEach(item => removeItem(getCartItemKey(item)));
      syncToDb(inquiryItems.length > 0 ? items.filter((item) => item.isQuickOrder || !spotItems.some((spot) => getCartItemKey(spot) === getCartItemKey(item))) : []);
      clearCheckoutAttempt('order');
      try { window.sessionStorage.removeItem('libereal:last-checkout-order-id'); } catch {}
      await new Promise(resolve => setTimeout(resolve, 600));

      if (inquiryItems.length > 0) {
        router.push('/inquiry');
      } else {
        router.push(`/account/orders?new=${data.orderId}`);
      }
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : '创建订单失败，请重试';
      setError(message);
      setSubmitting(false);
      submitInFlightRef.current = false;
    }
  };

  const handleConfirmWithInquiry = async () => {
    setShowInquiryModal(false);
    await createSpotOrder(checkoutAcceptedLegalIds);
  };

  const promotionReviewRows = spotItems.map((item, index) => {
    const product = item.product;
    const previewItem = pricingPreview?.items[index];
    return {
      product,
      quantity: item.quantity,
      isAddon: Boolean(item.addon),
      addonPrice: item.addon?.addonPrice,
      promotionDiscount: (previewItem?.promotionDiscount ?? 0) + (previewItem?.includedPromotionDiscount ?? 0),
      promotionLabels: previewItem?.promotionLabels ?? [],
      finalLineTotal: previewItem?.finalLineTotal,
    };
  }).filter((row) => row.isAddon || row.promotionDiscount > 0);

  if ((!cartReady || productItems.length === 0) && !showInquiryModal) {
    return null; // Will redirect
  }

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />

      <main className="flex-1 max-w-4xl mx-auto w-full px-4 py-8">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '购物车', href: '/cart' },
          { label: '确认订单' }
        ]} />

        <StepIndicator steps={['购物车', '确认订单', '提交完成']} currentStep={1} label="下单进度" className="mb-4" />
        <h1 className="mb-6 text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] text-[var(--brand-color-text)]">确认订单</h1>

        <div className="mb-6">
          <OrganizationContextSelect value={organizationId} onChange={setOrganizationId} />
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-4 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">
            {error}
          </div>
        )}

        <div className={`mb-6 rounded-xl p-5 ${uiSurfaces.panelStrong}`}>
          <h2 className="mb-4 flex items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
            <Package className="w-5 h-5 text-brand-600" />
            已选产品 {spotItems.length > 0 && inquiryItems.length > 0 && <span className="text-[length:var(--type-meta)] font-normal text-[var(--brand-color-text-secondary)]">（部分产品需询价）</span>}
          </h2>
          <div className="space-y-3">
            {spotItems.map((item, index) => {
              const product = (item as { product: import('@/types/Product').Product }).product;
              const previewItem = pricingPreview?.items[index];
              const fallbackUnitPrice = getEffectiveProductPrice(product);
              const finalLineTotal = previewItem?.finalLineTotal ?? fallbackUnitPrice * item.quantity;
              const finalUnitPrice = previewItem?.finalUnitPrice ?? finalLineTotal / item.quantity;
              const prePromotionUnitPrice = previewItem?.originalUnitPrice ?? previewItem?.unitPrice ?? fallbackUnitPrice;
              const promotionDiscount = (previewItem?.promotionDiscount ?? 0) + (previewItem?.includedPromotionDiscount ?? 0);
              const promotionLabels = previewItem?.promotionLabels ?? [];
              return (
                <div key={product.id} className="border-b border-gray-100 pb-3 last:border-b-0 last:pb-0 dark:border-slate-400/70">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="break-words text-[length:var(--type-body)] font-medium text-gray-900 dark:text-slate-900">{product.name}</p>
                      <p className="mt-0.5 text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">
                        {product.brand} · {product.catalogNumber}
                        {product.spec && <span className="ml-1">· {product.spec}</span>}
                      </p>
                      {(() => {
                        const fulfillment = getFulfillmentStatus(product);
                        return (
                          <p className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--type-meta)] ${fulfillment.className}`}>
                            <span className="font-medium">{fulfillment.label}</span>
                            {fulfillment.detail ? <span>{fulfillment.detail}</span> : null}
                          </p>
                        );
                      })()}
                    </div>
                    <div className="shrink-0 text-right">
                      {!previewItem || !pricingConfirmed ? <p className="text-[length:var(--type-body)] text-gray-600">价格待确认</p> : promotionDiscount > 0 && item.quantity === 1 ? (
                        <p className={`${uiSurfaces.textInteractive} font-medium tabular-nums`}>
                          <span className="mr-1 text-gray-500 line-through dark:text-slate-600">{formatPrice(prePromotionUnitPrice)}</span>
                          <span className="mr-1 text-[length:var(--type-body)] font-normal text-gray-600 dark:text-slate-700">活动价</span>
                          {formatPrice(finalLineTotal)}
                        </p>
                      ) : (
                        <>
                          <p className={`${uiSurfaces.textInteractive} font-medium tabular-nums`}>
                            {formatPrice(finalLineTotal)}
                          </p>
                          {item.quantity > 1 && (previewItem?.priceTiers?.length ?? 0) > 1 ? (
                            <div className="mt-0.5 text-[length:var(--type-body)] text-gray-600 dark:text-slate-700 tabular-nums">
                              {previewItem!.priceTiers!.map((tier) => (
                                <p key={tier.unitPrice}>{formatPrice(tier.unitPrice)} × {tier.quantity}</p>
                              ))}
                            </div>
                          ) : item.quantity > 1 && (
                            <p className="mt-0.5 text-[length:var(--type-body)] text-gray-600 dark:text-slate-700 tabular-nums">
                              {promotionDiscount > 0 && (
                                <span className="mr-1 text-gray-500 line-through dark:text-slate-600">
                                  {formatPrice(prePromotionUnitPrice)}
                                </span>
                              )}
                              {promotionDiscount > 0 && <span className="mr-1">活动价</span>}
                              {formatPrice(finalUnitPrice)} × {item.quantity}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {promotionDiscount > 0 && (
                    <div className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--brand-color-success-bg)] px-3 py-2 text-[length:var(--type-meta)] ${uiSurfaces.textInteractive}`}>
                      <span>
                        已享「{promotionLabels.length > 0 ? promotionLabels.join('、') : '活动优惠'}」
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">优惠 {formatPrice(promotionDiscount)}</span>
                    </div>
                  )}
                  <PricingBreakdown snapshot={previewItem?.pricingSnapshot} quantity={item.quantity} compact />
                </div>
              );
            })}
            {cartPricing.loading && <p className="text-[length:var(--type-body)] text-gray-700 dark:text-slate-800">正在确认购物车商品价格...</p>}
            {cartPricing.issues.filter((issue) => issue.ruleId === 'load' || issue.ruleId === 'invalid').map((issue) => <p key={issue.ruleId} role="alert" className="text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{issue.message}</p>)}
            {cartPricing.issues.length > 0 && <button type="button" onClick={cartPricing.retry} className={uiSurfaces.linkButton}>重新加载</button>}
            {cartPricing.issues.length > 0 && promotionPreference && <button type="button" onClick={() => setPromotionPreference(null)} className={uiSurfaces.linkButton}>恢复默认方案</button>}
            {pricingLoading && <p className="text-[length:var(--type-body)] text-gray-700 dark:text-slate-800">正在计算会员、品牌和活动价格...</p>}
            {pricingError && <p role="alert" className="text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{pricingError}</p>}
            {pricingError && <button type="button" onClick={() => setPricingRefreshNonce((value) => value + 1)} className={uiSurfaces.linkButton}>重新加载价格</button>}
            {pricingError && promotionPreference && <button type="button" onClick={() => setPromotionPreference(null)} className={uiSurfaces.linkButton}>恢复默认方案</button>}
          </div>
          {spotItems.length === 0 && (
            <p className="text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">无现货产品</p>
          )}
          <div className="mt-4 space-y-1 border-t border-gray-100 pt-4 tabular-nums dark:border-slate-400/70">
            <div className="flex justify-between items-center text-[length:var(--type-body)]">
              <span className="text-gray-700 dark:text-slate-800">商品金额</span>
              <span className="text-gray-900 dark:text-slate-900">{pricingConfirmed ? formatPrice(spotSubtotal) : '待确认'}</span>
            </div>
            {promoDiscount !== 0 && (
              <div className="flex justify-between items-center text-[length:var(--type-body)]">
                <span className="text-gray-700 dark:text-slate-800">{promoDiscount > 0 ? '活动优惠' : '活动金额增加'}</span>
                <span className={uiSurfaces.textInteractive}>{promoDiscount > 0 ? '- ' : '+ '}{formatPrice(Math.abs(promoDiscount))}</span>
              </div>
            )}
            {usableCoupons.length > 0 && (
              <div className="mt-3 space-y-1">
                <p className="text-[length:var(--type-meta)] text-gray-500 dark:text-slate-600">选择优惠券</p>
                {usableCoupons.map((coupon) => (
                  <button
                    key={coupon.instanceId}
                    type="button"
                    onClick={() => setCouponCode(coupon.code)}
                    className={`flex w-full min-h-11 flex-col items-start rounded-md border px-3 py-2 text-left text-[length:var(--type-body)] ${couponCode.trim() === coupon.code ? 'border-brand-500 bg-brand-50' : 'border-gray-200 dark:border-slate-400/70'}`}
                  >
                    <span className="text-gray-800 dark:text-slate-900">{coupon.name} · {coupon.type === 'threshold' ? `满 ${coupon.threshold} 减 ${coupon.discount}` : `减 ${coupon.discount}`}</span>
                    <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textInteractive}`}>{coupon.scopeLabel || '全站商品'}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="优惠券码（可选）"
                className="w-full rounded-md border border-gray-200 px-3 py-1.5 text-[length:var(--type-body)] focus:border-brand-500 focus:outline-none dark:border-slate-400/70 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            {(pricingPreview?.coupon?.scopeLabel || pricingPreview?.couponScopeLabel) && (
              <p className="text-[length:var(--type-meta)] text-gray-500 dark:text-slate-600">{pricingPreview?.coupon?.scopeLabel || pricingPreview?.couponScopeLabel}</p>
            )}
            {couponError && (
              <div className="mb-2 text-[length:var(--type-meta)] text-[var(--brand-color-error-text)] dark:text-red-200">{couponError}</div>
            )}
            {pricingPreview?.coupon && (
              <div className="flex justify-between items-center text-[length:var(--type-body)]">
                <span className="text-gray-700 dark:text-slate-800">{pricingPreview.coupon.label}</span>
                <span className={uiSurfaces.textInteractive}>- {formatPrice(Math.abs(pricingPreview.coupon.amount))}</span>
              </div>
            )}
            {platformFee > 0 && (
              <>
                <div className="flex justify-between items-center text-[length:var(--type-body)]">
                  <span className="text-gray-700 dark:text-slate-800">支付服务费</span>
                  <span className="text-gray-900 dark:text-slate-900">+ {formatPrice(platformFee)}</span>
                </div>
                {transferFee > 0 && <div className="flex justify-between items-center text-[length:var(--type-body)]">
                  <span className="text-gray-700 dark:text-slate-800">其他服务费</span>
                  <span className="text-gray-900 dark:text-slate-900">+ {formatPrice(transferFee)}</span>
                </div>}
              </>
            )}
            {pricingPreview?.dualWallet ? (
              <>
                {cashWalletDiscount > 0 && (
                  <div className="flex justify-between items-center text-[length:var(--type-body)] tabular-nums">
                    <span className="text-gray-700 dark:text-slate-800">现金充值钱包抵扣</span>
                    <span className={uiSurfaces.textInteractive}>- {formatPrice(cashWalletDiscount)}</span>
                  </div>
                )}
                {rebatePointsDiscount > 0 && (
                  <div className="flex justify-between items-center text-[length:var(--type-body)] tabular-nums">
                    <span className="text-gray-700 dark:text-slate-800">消费返利积分抵扣</span>
                    <span className={uiSurfaces.textInteractive}>- {formatPrice(rebatePointsDiscount)}</span>
                  </div>
                )}
                {dualWalletEarnedPoints > 0 && (
                  <div className="flex justify-between items-center text-[length:var(--type-body)] tabular-nums">
                    <span className="text-gray-700 dark:text-slate-800">预计实付获返积分</span>
                    <span className={`font-medium ${uiSurfaces.textInteractive}`}>+{dualWalletEarnedPoints} 积分</span>
                  </div>
                )}
              </>
            ) : (
              pointsDiscount > 0 && (
                <div className="flex justify-between items-center text-[length:var(--type-body)]">
                  <span className="text-gray-700 dark:text-slate-800">积分抵扣</span>
                  <span className={uiSurfaces.textInteractive}>- {formatPrice(pointsDiscount)}</span>
                </div>
              )
            )}
            {(pricingPreview?.promotionAdjustments.length ?? 0) > 0 && (
              <details className="border-t border-dashed pt-2">
                <summary className="cursor-pointer text-[length:var(--type-meta)] text-gray-500 dark:text-slate-600">
                  查看 {pricingPreview?.promotionAdjustments.length} 项活动优惠
                </summary>
                <ul className="mt-2 space-y-1">
                  {pricingPreview?.promotionAdjustments.map((l, idx) => (
                    <li key={idx} className="flex justify-between items-center text-[length:var(--type-meta)] text-gray-500 dark:text-slate-600">
                      <span className="truncate pr-2">{l.label}</span>
                      <span className="shrink-0">- {formatPrice(-l.amount)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <KeyValueList
              className={`border-t pt-3 tabular-nums ${uiSurfaces.border}`}
              items={[{
                label: '应付总额',
                value: <span className={`text-[length:var(--type-section-mobile)] font-medium ${uiSurfaces.textInteractive}`}>{pricingConfirmed ? formatPrice(total) : '待确认'}</span>,
              }]}
            />
          </div>
        </div>

        <section aria-label="活动与履约复核" className={`mb-6 rounded-xl p-5 ${uiSurfaces.panelStrong}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-medium text-gray-900 dark:text-slate-900">活动与履约复核</h2>
              <p className="mt-1 text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">提交前确认活动价格、加购品收费方式与可交付状态</p>
            </div>
            {pricingLoading ? (
              <span className="text-[length:var(--type-meta)] text-gray-600 dark:text-slate-700">正在核对</span>
            ) : pricingError ? (
              <span className="text-[length:var(--type-meta)] text-[var(--brand-color-error-text)] dark:text-red-200">待重新核验</span>
            ) : (
              <span className={`rounded-full bg-[var(--brand-color-success-bg)] px-2.5 py-1 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                {promotionReviewRows.length > 0 ? '已核对活动' : '无适用活动'}
              </span>
            )}
          </div>

          <div className="mt-4 space-y-3">
            {promotionReviewRows.map((row) => {
              const fulfillment = getFulfillmentStatus(row.product);
              const label = row.promotionLabels.length > 0
                ? row.promotionLabels.join('、')
                : row.isAddon ? '优惠加购活动' : '活动优惠';
              return (
                <div key={`${row.product.id}:${row.product.variantId ?? ''}:${row.isAddon ? 'addon' : 'regular'}`} className={`rounded-lg border p-3 tabular-nums ${uiSurfaces.border}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-words text-[length:var(--type-body)] font-medium text-gray-900 dark:text-slate-900">{row.product.name}</p>
                        {row.isAddon && <span className={`rounded bg-[var(--brand-color-warning-bg)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.text}`}>优惠加购</span>}
                      </div>
                      <p className="mt-0.5 text-[length:var(--type-meta)] text-gray-600 dark:text-slate-700">
                        {row.product.brand} · {row.product.catalogNumber}{row.product.spec ? ` · ${row.product.spec}` : ''} · 数量 {row.quantity}
                      </p>
                      <p className={`mt-1 text-[length:var(--type-meta)] ${fulfillment.className}`}>{fulfillment.label}{fulfillment.detail ? ` · ${fulfillment.detail}` : ''}</p>
                    </div>
                    <div className="shrink-0 text-right text-[length:var(--type-meta)]">
                      {row.finalLineTotal !== undefined && pricingConfirmed && (
                        <p className="mt-0.5 text-gray-700 dark:text-slate-800">计入订单 {formatPrice(row.finalLineTotal)}</p>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-dashed pt-2 text-[length:var(--type-meta)] text-gray-600 dark:border-slate-400/70 dark:text-slate-700">
                    <span>{label}</span>
                    {row.promotionDiscount > 0 && <span className={`font-medium ${uiSurfaces.textInteractive}`}>已优惠 {formatPrice(row.promotionDiscount)}</span>}
                    {row.isAddon && row.promotionDiscount === 0 && pricingError && <span className="text-[var(--brand-color-error-text)] dark:text-red-200">活动价格待核验</span>}
                  </div>
                </div>
              );
            })}
            {!pricingLoading && !pricingError && promotionReviewRows.length === 0 && (
              <p className="text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">本单没有需要单独复核的促销价格。</p>
            )}
            {inquiryItems.length > 0 && (
              <div className={`rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3 text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                <p className="font-medium">{inquiryItems.length} 项产品需询价</p>
                <p className="mt-1 text-[length:var(--type-meta)]">询价产品不计入现货订单金额，确认后将同时保留询价清单。</p>
              </div>
            )}
          </div>
        </section>

        <div className={`mb-6 rounded-xl p-5 ${uiSurfaces.panelStrong}`}>
          <h2 className="mb-4 flex items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
            <MapPin className="w-5 h-5 text-brand-600" />
            收货地址
          </h2>

          {!showNewAddress ? (
            <>
              {addresses.length > 0 ? (
                <div className="space-y-3 mb-4">
                  {addresses.map(addr => (
                    <label
                      key={addr.id}
                      className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                        selectedAddressId === addr.id
                          ? 'border-brand-400 bg-brand-50 dark:border-brand-600 dark:bg-brand-100/75'
                          : 'border-gray-200 hover:border-brand-200 hover:bg-gray-50 dark:border-slate-400 dark:bg-slate-200/55 dark:hover:border-brand-500 dark:hover:bg-slate-200/80'
                      }`}
                    >
                      <input
                        type="radio"
                        name="address"
                        value={addr.id}
                        checked={selectedAddressId === addr.id}
                        onChange={() => setSelectedAddressId(addr.id)}
                        className="mt-1 shrink-0 accent-brand-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="min-w-0 break-words font-medium text-gray-900 dark:text-slate-900">{addr.name}</span>
                          <span className="text-[length:var(--type-body)] text-gray-700 dark:text-slate-800">{addr.phone}</span>
                          {isDefaultAddress(addr) && (
                            <span className={`shrink-0 whitespace-nowrap rounded bg-[var(--brand-color-success-bg)] px-2 py-0.5 text-[length:var(--type-meta)] ${uiSurfaces.textInteractive}`}>默认</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">
                          {addr.institution && <span className="text-gray-700 dark:text-slate-800">{addr.institution} · </span>}
                          {addr.address}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="mb-4 text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">暂无保存的收货地址</p>
              )}

              <button
                type="button"
                onClick={() => setShowNewAddress(true)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-sm text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                <Plus className="w-4 h-4" />使用新地址
              </button>
            </>
          ) : (
            <>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1 block text-[length:var(--type-body)] font-medium text-gray-700 dark:text-slate-800">收货人 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                    <input
                      value={newAddress.name}
                      onChange={e => setNewAddress(newAddress => ({...newAddress, name: e.target.value }))}
                      placeholder="姓名"
                      className={`w-full px-3 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[length:var(--type-body)] font-medium text-gray-700 dark:text-slate-800">手机 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                    <input
                      value={newAddress.phone}
                      onChange={e => setNewAddress(newAddress => ({...newAddress, phone: e.target.value }))}
                      placeholder="手机号码"
                      className={`w-full px-3 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[length:var(--type-body)] font-medium text-gray-700 dark:text-slate-800">收货地址 <span className="text-[var(--brand-color-error-text)] dark:text-red-200">*</span></label>
                  <input
                    value={newAddress.address}
                    onChange={e => setNewAddress(newAddress => ({...newAddress, address: e.target.value }))}
                    placeholder="详细收货地址"
                    className={`w-full px-3 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[length:var(--type-body)] font-medium text-gray-700 dark:text-slate-800">单位/实验室 <span className="text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">(选填)</span></label>
                  <input
                    value={newAddress.institution}
                    onChange={e => setNewAddress(newAddress => ({...newAddress, institution: e.target.value }))}
                    placeholder="单位名称或实验室名称"
                    className={`w-full px-3 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                  />
                </div>
              </div>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={handleSaveNewAddress}
                  className={`rounded-lg bg-[var(--brand-color-success-bg)] px-4 py-2 text-[length:var(--type-body)] font-medium transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                >
                  保存此地址
                </button>
                {addresses.length > 0 && (
                  <button
                    onClick={() => { setShowNewAddress(false); setNewAddress({ name: '', phone: '', address: '', institution: '' }); }}
                    className="rounded-lg bg-gray-100 px-4 py-2 text-[length:var(--type-body)] font-medium text-gray-600 transition-colors hover:bg-gray-200 dark:bg-slate-200/75 dark:text-slate-800 dark:hover:bg-slate-200"
                  >
                    取消
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className={`mb-8 rounded-xl p-5 ${uiSurfaces.panelStrong}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
              <Coins className="w-5 h-5 text-brand-600" />
              {hasDualWalletPayload ? '双钱包与返利积分抵扣' : '积分抵扣'}
            </h2>
            {hasDualWalletPayload && ((pointsBalance?.personalPoints ?? 0) > 0 || (pointsBalance?.group?.usable && (pointsBalance.group.points ?? 0) > 0)) && (
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[length:var(--type-meta)] text-gray-600 dark:text-slate-700">
                <input
                  type="checkbox"
                  checked={useLegacyPointsFallback}
                  onChange={(e) => setUseLegacyPointsFallback(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                <span>改用历史积分账户</span>
              </label>
            )}
          </div>
          {isDualWalletMode && pointsBalance?.dualWallet ? (
            (() => {
              const dw = pointsBalance.dualWallet;
              const groupUsable = Boolean(dw.group?.usable);
              const availableCashCents = dw.personal.cashWalletCents + (useGroupWallets && groupUsable ? dw.group!.cashWalletCents : 0);
              const availableRebatePoints = dw.personal.rebatePoints + (useGroupWallets && groupUsable ? dw.group!.rebatePoints : 0);
              const orderBeforePointsCents = Math.max(0, Math.round((pricingPreview?.totalBeforePoints ?? spotSubtotal) * 100));
              const maxCashSuggestedYuan = (Math.min(availableCashCents, orderBeforePointsCents) / 100).toFixed(2);
              const dualBadges = pricingPreview?.dualWallet?.badges ?? [];

              return (
                <div className="space-y-4 tabular-nums">
                  <p className="text-[length:var(--type-body)] text-gray-600 dark:text-slate-700">
                    现金充值余额无比例限制且永不过期；消费返利积分（100 积分 = ¥1）按本单各商品可用上限优先抵扣高毛利商品，仅对外部现金实付部分计提返利。
                  </p>
                  {dw.group && (
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[length:var(--type-body)] text-gray-700 dark:text-slate-800">
                      <input
                        type="checkbox"
                        checked={useGroupWallets}
                        disabled={!groupUsable}
                        onChange={(e) => setUseGroupWallets(e.target.checked)}
                        className="h-4 w-4 accent-brand-600"
                      />
                      <span>
                        合并使用课题组钱包 · {dw.group.name}
                        {!groupUsable ? '（待审核不可用）' : `（现金 ¥${(dw.group.cashWalletCents / 100).toFixed(2)} · 返利 ${dw.group.rebatePoints} 积分）`}
                      </span>
                    </label>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-gray-200 bg-white/75 p-4 dark:border-slate-400 dark:bg-slate-100/75">
                      <div className="mb-2 flex items-center justify-between gap-2 text-[length:var(--type-body)]">
                        <label htmlFor="checkout-use-cash-wallet" className="flex min-h-[44px] cursor-pointer items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
                          <input
                            id="checkout-use-cash-wallet"
                            type="checkbox"
                            checked={useCashWallet}
                            disabled={availableCashCents <= 0}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setUseCashWallet(checked);
                              if (checked && (Number(cashWalletYuanInput) || 0) <= 0) {
                                setCashWalletYuanInput(maxCashSuggestedYuan);
                              }
                            }}
                            className="h-4 w-4 accent-brand-600"
                          />
                          <span>现金充值余额</span>
                        </label>
                        <span className="text-[length:var(--type-meta)] tabular-nums text-gray-600 dark:text-slate-700">
                          可用 ¥{(availableCashCents / 100).toFixed(2)} · 永不过期
                        </span>
                      </div>
                      <div className="flex items-end gap-2">
                        <InputAffix
                          type="number"
                          label="现金充值抵扣金额（元）"
                          prefix="¥"
                          min={0}
                          step="0.01"
                          disabled={!useCashWallet || availableCashCents <= 0}
                          value={useCashWallet ? cashWalletYuanInput : '0'}
                          onChange={(e) => setCashWalletYuanInput(e.target.value)}
                          className="flex-1 tabular-nums"
                          placeholder="输入现金钱包抵扣金额（元）"
                        />
                        <button
                          type="button"
                          disabled={availableCashCents <= 0}
                          onClick={() => {
                            setUseCashWallet(true);
                            setCashWalletYuanInput(maxCashSuggestedYuan);
                          }}
                          className={`min-h-[44px] shrink-0 rounded-lg border px-3 text-[length:var(--type-meta)] font-medium disabled:opacity-40 ${uiSurfaces.border}`}
                        >
                          全部使用
                        </button>
                      </div>
                      {pricingPreview?.dualWallet && (
                        <p className="mt-2 text-[length:var(--type-meta)] tabular-nums text-gray-600 dark:text-slate-700">
                          本单实际抵扣：¥{(pricingPreview.dualWallet.totals.cashWalletCentsUsed / 100).toFixed(2)}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-gray-200 bg-white/75 p-4 dark:border-slate-400 dark:bg-slate-100/75">
                      <div className="mb-2 flex items-center justify-between gap-2 text-[length:var(--type-body)]">
                        <label htmlFor="checkout-use-rebate-points" className="flex min-h-[44px] cursor-pointer items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
                          <input
                            id="checkout-use-rebate-points"
                            type="checkbox"
                            checked={useRebatePoints}
                            disabled={availableRebatePoints <= 0}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setUseRebatePoints(checked);
                              if (checked && (Number(rebatePointsInput) || 0) <= 0) {
                                setRebatePointsInput(String(availableRebatePoints));
                              }
                            }}
                            className="h-4 w-4 accent-brand-600"
                          />
                          <span>消费返利积分</span>
                        </label>
                        <span className="text-[length:var(--type-meta)] tabular-nums text-gray-600 dark:text-slate-700">
                          可用 {availableRebatePoints} 积分
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          aria-label="消费返利抵扣积分"
                          min={0}
                          step={1}
                          disabled={!useRebatePoints || availableRebatePoints <= 0}
                          value={useRebatePoints ? rebatePointsInput : '0'}
                          onChange={(e) => setRebatePointsInput(String(Math.max(0, Math.floor(Number(e.target.value) || 0))))}
                          className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums disabled:opacity-50 ${uiSurfaces.input}`}
                          placeholder="输入使用返利积分数"
                        />
                        <button
                          type="button"
                          disabled={availableRebatePoints <= 0}
                          onClick={() => {
                            setUseRebatePoints(true);
                            setRebatePointsInput(String(availableRebatePoints));
                          }}
                          className={`min-h-[44px] shrink-0 rounded-lg border px-3 text-[length:var(--type-meta)] font-medium disabled:opacity-40 ${uiSurfaces.border}`}
                        >
                          用满可用
                        </button>
                      </div>
                      {pricingPreview?.dualWallet && (
                        <p className="mt-2 text-[length:var(--type-meta)] tabular-nums text-gray-600 dark:text-slate-700">
                          本单实际抵扣：{pricingPreview.dualWallet.totals.redeemedRebatePoints} 积分（折 ¥{(pricingPreview.dualWallet.totals.redeemedRebatePoints / 100).toFixed(2)}）
                        </p>
                      )}
                    </div>
                  </div>
                  {dualBadges.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {dualBadges.map((badge) => (
                        <span
                          key={badge.lineId}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[length:var(--type-meta)] font-medium tabular-nums ${POINTS_BADGE_TONE_CLASSES[badge.badgeGroup]}`}
                        >
                          {badge.badgeLabel}
                          {badge.maxRedemptionCapPct > 0 ? ` · 最高抵 ${badge.maxRedemptionCapPct}%` : ''}
                          {badge.rebatePct > 0 ? ` · 返 ${badge.rebatePct}%` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                  {pricingPreview?.dualWallet && (
                    <p className={`text-[length:var(--type-body)] tabular-nums ${uiSurfaces.textInteractive}`}>
                      预计实付获返 <span className="font-medium">{pricingPreview.dualWallet.totals.earnedRebatePoints}</span> 积分
                      {pricingPreview.dualWallet.totals.redeemedRebatePoints + pricingPreview.dualWallet.totals.cashWalletCentsUsed > 0
                        ? ` · 合计双钱包抵扣 ${formatPrice((pricingPreview.dualWallet.totals.redeemedRebatePoints + pricingPreview.dualWallet.totals.cashWalletCentsUsed) / 100)}`
                        : ''}
                    </p>
                  )}
                </div>
              );
            })()
          ) : (
            <>
              <p className="mb-4 text-[length:var(--type-body)] tabular-nums text-gray-600 dark:text-slate-700">1 积分 = 1 元，可与个人积分、课题组积分合用，数量自行分配。</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-gray-200 bg-white/70 p-4 dark:border-slate-400 dark:bg-slate-100/70">
                  <div className="mb-2 flex items-center justify-between text-[length:var(--type-body)]">
                    <span className="font-medium text-gray-800 dark:text-slate-900">个人积分</span>
                    <span className="tabular-nums text-gray-600 dark:text-slate-700">
                      可用 {pointsBalance?.personalPoints ?? 0}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={pointsBalance?.personalPoints ?? 0}
                    value={personalPointsInput}
                    onChange={(e) => {
                      const next = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setPersonalPointsInput(next);
                    }}
                    className={`w-full px-3 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                    placeholder="输入抵扣积分"
                  />
                </div>
                <div className="rounded-xl border border-gray-200 bg-white/70 p-4 dark:border-slate-400 dark:bg-slate-100/70">
                  <div className="mb-2 flex items-center justify-between text-[length:var(--type-body)]">
                    <span className="font-medium text-gray-800 dark:text-slate-900">
                      课题组积分{pointsBalance?.group ? ` · ${pointsBalance.group.name}` : ''}
                    </span>
                    <span className="tabular-nums text-gray-600 dark:text-slate-700">
                      可用 {pointsBalance?.group?.usable ? (pointsBalance.group.points ?? 0) : 0}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={pointsBalance?.group?.usable ? (pointsBalance.group.points ?? 0) : 0}
                    value={groupPointsInput}
                    disabled={!pointsBalance?.group?.usable}
                    onChange={(e) => {
                      const next = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setGroupPointsInput(next);
                    }}
                    className={`w-full px-3 py-2.5 text-[length:var(--type-body)] disabled:opacity-50 ${uiSurfaces.input}`}
                    placeholder={
                      pointsBalance?.group?.status === 'pending'
                        ? '课题组待审核'
                        : pointsBalance?.group?.usable
                          ? '输入抵扣积分'
                          : '未加入课题组'
                    }
                  />
                </div>
              </div>
              {pointsDiscount > 0 && !pointsError && (
                <p className={`mt-3 text-[length:var(--type-body)] tabular-nums ${uiSurfaces.textInteractive}`}>
                  本单抵扣 {formatPrice(pointsDiscount)}
                  {paymentMethod === 'alipay' ? '（支付宝到账后扣减）' : '（下单后立即扣减）'}
                </p>
              )}
            </>
          )}
          {pointsError && (
            <p className="mt-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{pointsError}</p>
          )}
        </div>

        <div className={`mb-8 rounded-xl p-5 ${uiSurfaces.panelStrong}`}>
          <h2 className="mb-4 flex items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
            <CreditCard className="w-5 h-5 text-brand-600" />
            付款方式
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {PAYMENT_METHODS.map(method => (
              <label
                key={method.value}
                className={`flex items-center gap-2 p-3 rounded-xl border cursor-pointer transition-colors ${
                  paymentMethod === method.value
                    ? 'border-brand-400 bg-brand-50 dark:border-brand-600 dark:bg-brand-100/75'
                    : 'border-gray-200 hover:border-brand-200 hover:bg-gray-50 dark:border-slate-400 dark:bg-slate-200/55 dark:hover:border-brand-500 dark:hover:bg-slate-200/80'
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  value={method.value}
                  checked={paymentMethod === method.value}
                  onChange={() => setPaymentMethod(method.value)}
                  className="accent-brand-600"
                />
                {method.image ? (
                  <Image src={method.image} alt={method.label} width={210} height={39} className="h-auto w-full max-w-[210px]" />
                ) : (
                  <span className="text-[length:var(--type-body)] font-medium text-gray-800 dark:text-slate-900">{method.label}</span>
                )}
              </label>
            ))}
          </div>
          {isPlatformPayment && (
            <div className="mt-3 rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
              <p className={`text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                如有支付服务费，将在确认订单前显示。
              </p>
            </div>
          )}
        </div>

        <LoadingButton
          onClick={handleSubmit}
          loading={submitting}
          loadingLabel="正在提交订单"
          disabled={!pricingConfirmed || (spotItems.length > 0 && !pricingPreview) || (!selectedAddressId && !showNewAddress) || !paymentMethod}
          className={`w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
        >
          <span className="inline-flex items-center justify-center gap-2">
            <CheckCircle aria-hidden="true" className="h-5 w-5" /> 确认下单
          </span>
        </LoadingButton>
        <span className="sr-only" role="status">{submitting ? '正在提交订单' : ''}</span>
      </main>

      <SiteFooter />
      <MobileBottomNav />

      <Modal
        open={showInquiryModal}
        closeOnBackdrop={false}
        onClose={() => setShowInquiryModal(false)}
        title="以下产品需要询价"
        description="将同时创建现货订单和询价单"
      >
        <div className="my-4">
          <div className="space-y-3">
            {inquiryItems.map((item, idx) => (
              <div key={idx} className="rounded-xl bg-gray-50 p-4 dark:bg-slate-200/65">
                <div className="flex items-start justify-between gap-2 tabular-nums">
                  <div className="min-w-0 flex-1 break-words">
                    <p className="text-[length:var(--type-body)] font-medium text-gray-900 dark:text-slate-900">{item.name}</p>
                    <p className="mt-0.5 text-[length:var(--type-body)] text-gray-700 dark:text-slate-700">{item.brand} · {item.catalogNumber}</p>
                    <p className="mt-0.5 text-[length:var(--type-body)] text-gray-700 dark:text-slate-700">数量: {item.quantity}</p>
                  </div>
                  <span className="shrink-0 text-[length:var(--type-body)] font-medium text-[var(--brand-color-text-secondary)]">
                    {item.price === null ? '待报价' : item.price === 0 ? '¥0' : `¥${item.price}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className={`border-t pt-4 ${uiSurfaces.border}`}>
          <div className="flex gap-3">
            <button
              type="button"
              data-modal-initial-focus
              onClick={() => setShowInquiryModal(false)}
              className="min-h-[44px] flex-1 rounded-xl border border-gray-200 px-4 py-3 font-medium text-gray-600 transition-colors hover:bg-gray-100 dark:border-slate-400 dark:text-slate-800 dark:hover:bg-slate-200/80"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirmWithInquiry}
              className="min-h-[44px] flex-1 px-4 py-3 rounded-xl bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] font-medium hover:shadow-lg transition-shadow"
            >
              确认下单
            </button>
          </div>
        </div>
      </Modal>

      <LegalConsentModal
        open={showLegalModal}
        onClose={() => {
          setShowLegalModal(false);
          setPendingCheckoutAction(null);
        }}
        onConfirm={handleLegalConfirm}
        submitting={submitting}
      />
    </div>
  );
}
