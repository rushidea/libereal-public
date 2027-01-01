'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import { useState, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useCart, getCartItemKey, ProductCartItem, QuickOrderItem } from '@/context/CartContext';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';

import SiteFooter from '@/components/SiteFooter';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ProductImage from '@/components/ProductImage';
import { CheckCircle, Plus, Package } from 'lucide-react';
import type { Product } from '@/types/Product';
import Breadcrumb from '@/components/Breadcrumb';
import LegalConsentModal, { type OrderSubmitPreview } from '@/components/legal/LegalConsentModal';
import KycVerificationModal from '@/components/kyc/KycVerificationModal';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { isPostDeliveryPaymentMethod, isThirdPartyPaymentMethod, normalizeOrderPaymentMethod, ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { DEFAULT_KYC_CREDIT_ORDER_THRESHOLD_YUAN, type KycDocType, type KycStatus } from '@/lib/kyc';
import {
  isFullyPaidByBluePointsOrder,
  normalizeInvoiceTaxId,
  normalizeInvoiceTitle,
  requiresOrderInvoice,
  validateCorporateInvoiceInput,
} from '@/lib/order-invoice';
import InvoiceProfileSelector from '@/components/checkout/InvoiceProfileSelector';
import PricingBreakdown from '@/components/order/PricingBreakdown';
import OrganizationContextSelect from '@/components/account/OrganizationContextSelect';
import { KeyValueList, LoadingButton, Modal, StepIndicator } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { clearCheckoutAttempt, getOrCreateCheckoutAttempt } from '@/lib/checkout-attempt';
import type { CartPromotionPlan } from '@/lib/cart-promotions/cart-pricing-view';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import type { CheckoutDualWalletBalance } from '@/components/checkout/CheckoutPaymentFields';
import CheckoutPointsInlineControls from '@/components/checkout/CheckoutPointsInlineControls';
import { formatPoints, parseBluePointsToCents, formatYuanFromCents } from '@/lib/points';
import type { CustomerSafeDualWalletSummary } from '@/lib/points-dual-wallet-checkout';
import type { DualWalletSource } from '@/lib/points-tier-engine';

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
  adjustments: { type: string; amount: number; label?: string; reason?: string | null }[];
  shipping?: {
    enabled: boolean;
    fee: number;
    standardFee: number;
    zone: string;
    zoneLabel: string;
    addressRecognized: boolean;
    rateLevel: 'free' | 'half' | 'standard';
    estimatedWeightKg: number;
    billableWeightKg: number;
    hasEstimatedWeight: boolean;
    hasColdChain: boolean;
    freeThreshold: number;
    halfRateThreshold: number;
    shortfallForHalf: number;
    shortfallForFree: number;
    reason: string | null;
  } | null;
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
  spotIndices?: number[];
  inquiryIndices?: number[];
  alternativePlans?: CartPromotionPlan[];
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
    promotionViewerKey, promotionIdentityReady, promotionIdentityError } = useCart();
  const { data: session } = useSession();
  const [approvalPending, setApprovalPending] = useState(false);
  useEffect(() => {
    if (!session?.user) return;
    const controller = new AbortController();
    fetch('/api/profile', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        const p = data?.profile;
        setApprovalPending(Boolean(p && p.approvalStatus === 'pending' && !p.isAdmin));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [session?.user]);
  const productItems = items.filter((item): item is ProductCartItem => !item.isQuickOrder);
  const quickOrderItems = items.filter((item): item is QuickOrderItem => Boolean(item.isQuickOrder));
  const cartIdentityUnavailable = promotionIdentityReady === false || Boolean(promotionIdentityError);
  const classificationKey = JSON.stringify([
    productItems.map((item) => [getCartItemKey(item), item.quantity, item.addon?.addonPrice ?? null]),
    promotionViewerKey,
    promotionPreference,
  ]);
  const router = useRouter();
  const [cartReady, setCartReady] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [newAddress, setNewAddress] = useState({ name: '', phone: '', address: '', institution: '' });
  const [debouncedNewAddressText, setDebouncedNewAddressText] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedNewAddressText(newAddress.address.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [newAddress.address]);
  const selectedAddressObj = !showNewAddress ? addresses.find((a) => a.id === selectedAddressId) ?? null : null;
  const activeAddressId = showNewAddress ? null : selectedAddressId;
  const activeAddressText = showNewAddress ? debouncedNewAddressText : (selectedAddressObj?.address ?? '');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [invoiceTitle, setInvoiceTitle] = useState('');
  const [invoiceTaxId, setInvoiceTaxId] = useState('');
  const [invoiceFieldErrors, setInvoiceFieldErrors] = useState<{ invoiceTitle?: string; invoiceTaxId?: string }>({});
  const invoiceTitleRef = useRef<HTMLInputElement>(null);
  const invoiceTaxIdRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [showInquiryModal, setShowInquiryModal] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [showKycModal, setShowKycModal] = useState(false);
  const [kycStatus, setKycStatus] = useState<KycStatus>('none');
  const [kycExpired, setKycExpired] = useState(false);
  const [kycThresholdYuan, setKycThresholdYuan] = useState(DEFAULT_KYC_CREDIT_ORDER_THRESHOLD_YUAN);
  const [kycDocType, setKycDocType] = useState<KycDocType | null>(null);
  const [kycRejectReason, setKycRejectReason] = useState<string | null>(null);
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
  const [bluePointsInput, setBluePointsInput] = useState('0');
  const [useRebatePoints, setUseRebatePoints] = useState(false);
  const [rebatePointsInput, setRebatePointsInput] = useState('0');
  const [walletSource, setWalletSource] = useState<DualWalletSource>('personal');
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
  const isPlatformPayment = isThirdPartyPaymentMethod(paymentMethod);
  const hasDualWalletPayload = Boolean(pointsBalance?.dualWallet);
  const isDualWalletMode = hasDualWalletPayload;
  const blueInput = isDualWalletMode && useCashWallet && !isPlatformPayment ? parseBluePointsToCents(bluePointsInput) : 0;
  const parsedCashWalletCents = blueInput ?? 0;
  const parsedRebatePoints = isDualWalletMode && useRebatePoints
    ? Math.max(0, Math.floor(Number(rebatePointsInput) || 0))
    : 0;
  // Debounce typed coupon/points inputs by 300ms so rapid typing does not flood pricing-preview.
  const [debouncedCouponCode, setDebouncedCouponCode] = useState('');
  const [debouncedCashWalletCents, setDebouncedCashWalletCents] = useState(0);
  const [debouncedRebatePoints, setDebouncedRebatePoints] = useState(0);
  const [debouncedPersonalPoints, setDebouncedPersonalPoints] = useState(0);
  const [debouncedGroupPoints, setDebouncedGroupPoints] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedCouponCode(couponCode.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [couponCode]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedCashWalletCents(parsedCashWalletCents);
      setDebouncedRebatePoints(parsedRebatePoints);
      setDebouncedPersonalPoints(personalPointsInput);
      setDebouncedGroupPoints(groupPointsInput);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [parsedCashWalletCents, parsedRebatePoints, personalPointsInput, groupPointsInput]);
  const liveInputsSettled =
    couponCode.trim() === debouncedCouponCode
    && (isDualWalletMode
      ? parsedCashWalletCents === debouncedCashWalletCents && parsedRebatePoints === debouncedRebatePoints
      : personalPointsInput === debouncedPersonalPoints && groupPointsInput === debouncedGroupPoints);
  const pricingRequestKey = JSON.stringify([
    classificationKey,
    promotionPreference,
    paymentMethod,
    isDualWalletMode ? 'dual_wallet' : 'legacy',
    isDualWalletMode ? debouncedCashWalletCents : debouncedPersonalPoints,
    isDualWalletMode ? debouncedRebatePoints : debouncedGroupPoints,
    walletSource,
    pointsBalance?.group?.id ?? null,
    pointsBalance?.group?.usable ?? false,
    pointsBalance?.dualWallet?.group?.id ?? null,
    pointsBalance?.dualWallet?.group?.usable ?? false,
    debouncedCouponCode,
    organizationId,
    activeAddressId,
    activeAddressText,
    pricingRefreshNonce,
  ]);
  // Never expose or submit a quote made for another cart, identity, option or checkout input.
  const pricingPreview = pricingResultKey === pricingRequestKey && !cartIdentityUnavailable && liveInputsSettled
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
    if (!session?.user?.id) return;
    let active = true;
    fetch('/api/kyc/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.kycStatus) setKycStatus(data.kycStatus as KycStatus);
        setKycExpired(Boolean(data.kycExpired));
        if (typeof data.thresholdYuan === 'number' && data.thresholdYuan > 0) setKycThresholdYuan(data.thresholdYuan);
        setKycDocType(data.kycDocType ?? null);
        setKycRejectReason(data.kycRejectReason ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!cartReady || cartIdentityUnavailable || productItems.length === 0) {
      setSpotItems([]);
      setInquiryItems([]);
      setClassifiedKey('');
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

    const previewItems = productItems.map((item) => {
      const product = item.product;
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
          classifyMixedCart: true,
          promotionPreference: promotionPreference ?? undefined,
          paymentMethod: paymentMethod || undefined,
          addressId: activeAddressId || undefined,
          addressText: activeAddressText || undefined,
          pointsMode: 'dual_wallet' as const,
          requestedCashWalletCents: debouncedCashWalletCents,
          requestedRebatePoints: debouncedRebatePoints,
          walletSource,
          useGroupWallets: walletSource === 'group',
          groupId: pointsBalance?.dualWallet?.group?.usable && walletSource === 'group' ? pointsBalance.dualWallet.group.id : undefined,
          organizationId: organizationId || undefined,
          couponCode: debouncedCouponCode || undefined,
        }
      : {
          items: previewItems,
          classifyMixedCart: true,
          promotionPreference: promotionPreference ?? undefined,
          paymentMethod: paymentMethod || undefined,
          addressId: activeAddressId || undefined,
          addressText: activeAddressText || undefined,
          personalPoints: debouncedPersonalPoints,
          groupPoints: debouncedGroupPoints,
          groupId: pointsBalance?.group?.usable ? pointsBalance.group.id : undefined,
          organizationId: organizationId || undefined,
          couponCode: debouncedCouponCode || undefined,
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
            (isDualWalletMode && (debouncedCashWalletCents > 0 || debouncedRebatePoints > 0))
            || (!isDualWalletMode && (debouncedPersonalPoints > 0 || debouncedGroupPoints > 0))
          ) {
            setPointsError(data.error || '积分抵扣无效');
          }
          if (debouncedCouponCode) {
            setCouponError(data.error || '优惠券不可用');
          }
          throw new Error(data.error || '价格计算失败');
        }
        if (controller.signal.aborted) return;
        const preview = data as PricingPreview;
        const spotIndexList = Array.isArray(preview.spotIndices)
          ? preview.spotIndices
          : productItems.flatMap((item, idx) => (isPricedProduct(item.product) ? [idx] : []));
        const inquiryIndexList = Array.isArray(preview.inquiryIndices)
          ? preview.inquiryIndices
          : productItems.flatMap((item, idx) => (isPricedProduct(item.product) ? [] : [idx]));
        const nextSpot = spotIndexList.flatMap((idx) => (productItems[idx] ? [productItems[idx]] : []));
        const nextInquiry: InquiryProduct[] = [
          ...inquiryIndexList.flatMap((idx) => {
            const i = productItems[idx];
            return i ? [{
              name: i.product.name,
              brand: i.product.brand,
              catalogNumber: i.product.catalogNumber,
              price: getEffectiveProductPrice(i.product) || null,
              quantity: i.quantity,
              isQuickOrder: false,
            }] : [];
          }),
          ...quickOrderItems.map((q) => ({
            name: q.name,
            brand: q.brand,
            catalogNumber: q.catalogNumber,
            price: null as number | null,
            quantity: q.quantity,
            isQuickOrder: true,
          })),
        ];
        setSpotItems(nextSpot);
        setInquiryItems(nextInquiry);
        setClassifiedKey(classificationKey);
        setPointsError('');
        setCouponError(preview.couponError || '');
        setPricingPreview(preview);
        setPricingResultKey(pricingRequestKey);
        setPricingRevision(typeof preview.checkoutRevision === 'string'
          ? preview.checkoutRevision
          : typeof preview.pricingRevision === 'string' ? preview.pricingRevision : '');
      })
      .catch((previewError: unknown) => {
        if (controller.signal.aborted) return;
        setSpotItems([]);
        setInquiryItems([]);
        setClassifiedKey('');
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
  }, [cartReady, cartIdentityUnavailable, classificationKey, pricingRequestKey,
    paymentMethod, isDualWalletMode, debouncedCashWalletCents, debouncedRebatePoints, walletSource, debouncedPersonalPoints, debouncedGroupPoints,
    pointsBalance?.group?.id, pointsBalance?.group?.usable, pointsBalance?.dualWallet?.group?.id, pointsBalance?.dualWallet?.group?.usable,
    debouncedCouponCode, organizationId, activeAddressId, activeAddressText, pricingRefreshNonce, promotionPreference]);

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

  const pricingConfirmed = blueInput !== null && classifiedKey === classificationKey && !cartIdentityUnavailable && liveInputsSettled && !pricingLoading && !pricingError
    && (spotItems.length === 0 || pricingPreview !== null);
  const spotSubtotal = pricingPreview?.subtotal ?? 0;

  const promoDiscount = pricingPreview?.promotionDiscount ?? 0;
  const shippingInfo = pricingPreview?.shipping ?? null;
  const shippingFee = pricingPreview?.adjustments.find((entry) => entry.type === 'shipping')?.amount ?? 0;
  const platformFeeEntry = pricingPreview?.adjustments.find((entry) => entry.type === 'platform_fee');
  const platformFee = platformFeeEntry?.amount ?? 0;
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
  const fallbackBeforePointsCents = spotItems.reduce(
    (sum, item) => sum + Math.round(getEffectiveProductPrice(item.product) * 100) * item.quantity,
    0,
  );
  const totalBeforePointsCents = pricingPreview
    ? Math.max(0, Math.round((pricingPreview.totalBeforePoints ?? pricingPreview.subtotal) * 100))
    : fallbackBeforePointsCents;
  const isFullyPaidByBluePoints = isFullyPaidByBluePointsOrder({
    cashWalletCentsUsed: isDualWalletMode
      ? (pricingPreview?.dualWallet?.totals.cashWalletCentsUsed ?? parsedCashWalletCents)
      : 0,
    totalYuan: pricingConfirmed ? total : null,
  });
  const needsOrderInvoice = requiresOrderInvoice({
    paymentMethod,
    fullyPaidByBluePoints: isFullyPaidByBluePoints,
  });

  const handleWalletSourceChange = (nextSource: DualWalletSource) => {
    if (nextSource === walletSource) return;
    setWalletSource(nextSource);
    setUseRebatePoints(false);
    setRebatePointsInput('0');
    setUseCashWallet(false);
    setBluePointsInput('0');
    setPointsError('');
  };

  const handleUseRebatePointsChange = (checked: boolean, suggestedPoints: number) => {
    setUseRebatePoints(checked);
    setRebatePointsInput(checked && suggestedPoints > 0 ? String(suggestedPoints) : '0');
  };

  const handleUseCashWalletChange = (checked: boolean, suggestedBluePoints: string) => {
    if (checked && isPlatformPayment) return;
    setUseCashWallet(checked);
    setBluePointsInput(checked && Number(suggestedBluePoints) > 0 ? suggestedBluePoints : '0');
  };

  const handlePaymentMethodChange = (nextMethod: string) => {
    if (isThirdPartyPaymentMethod(nextMethod) && useCashWallet) return;
    setPaymentMethod(nextMethod);
    setInvoiceFieldErrors({});
    if (isThirdPartyPaymentMethod(nextMethod)) {
      setUseCashWallet(false);
      setBluePointsInput('0');
    }
  };

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  const getFulfillmentStatus = (product: Product) => {
    const leadTime = product.leadTime?.trim();
    if (!product.inStock) {
      return {
        label: '暂时缺货',
        detail: leadTime ? `预计 ${leadTime}` : '需确认交期',
        dotClass: 'bg-[var(--brand-color-warning-text)]',
        className: 'text-[var(--brand-color-warning-text)]',
      };
    }
    return {
      label: leadTime === '现货' || !leadTime ? '现货' : '可订购',
      detail: leadTime && leadTime !== '现货' ? `货期 ${leadTime}` : '',
      dotClass: 'bg-[var(--brand-color-primary)]',
      className: uiSurfaces.textSecondary,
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
    if (approvalPending) {
      setError('您的账户正在等待管理员审核确认，审核通过后即可直接下单；审核期间可先提交询价或联系客服。');
      return;
    }
    if (!pricingConfirmed) { setError('购物车价格尚未确认，请刷新后重试'); return; }
    if (!selectedAddressId && !showNewAddress) {
      setError('请选择或添加收货地址');
      return;
    }
    const addrCandidate = showNewAddress
      ? newAddress
      : addresses.find((a) => a.id === selectedAddressId);
    if (!addrCandidate || !addrCandidate.name || !addrCandidate.phone || !addrCandidate.address) {
      setError('请填写收货人、手机和收货地址');
      return;
    }
    if (!paymentMethod) {
      setError('请选择付款方式');
      return;
    }
    const invoiceCheck = validateCorporateInvoiceInput({
      paymentMethod,
      invoiceTitle,
      invoiceTaxId,
      required: true,
      fullyPaidByBluePoints: isFullyPaidByBluePoints,
    });
    if (!invoiceCheck.ok) {
      setInvoiceFieldErrors({ [invoiceCheck.field]: invoiceCheck.error });
      setError(invoiceCheck.error);
      if (invoiceCheck.field === 'invoiceTitle') invoiceTitleRef.current?.focus();
      else invoiceTaxIdRef.current?.focus();
      return;
    }
    setInvoiceFieldErrors({});
    setError('');

    const needsKyc = isPostDeliveryPaymentMethod(paymentMethod)
      && total > kycThresholdYuan
      && kycStatus !== 'approved';
    if (needsKyc) {
      setShowKycModal(true);
      return;
    }

    const hasSpot = spotItems.length > 0;
    const hasInquiry = inquiryItems.length > 0;

    if (hasSpot) {
      setPendingCheckoutAction(hasInquiry ? 'mixed' : 'spot');
      setShowLegalModal(true);
      return;
    } else if (hasInquiry) {
      router.push('/inquiry');
    }
  };

  const handleLegalConfirm = async (acceptedLegalIds: string[]) => {
    setCheckoutAcceptedLegalIds(acceptedLegalIds);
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
    const invoiceCheck = validateCorporateInvoiceInput({
      paymentMethod,
      invoiceTitle,
      invoiceTaxId,
      required: true,
      fullyPaidByBluePoints: isFullyPaidByBluePoints,
    });
    if (!invoiceCheck.ok) {
      setInvoiceFieldErrors({ [invoiceCheck.field]: invoiceCheck.error });
      setError(invoiceCheck.error);
      if (invoiceCheck.field === 'invoiceTitle') invoiceTitleRef.current?.focus();
      else invoiceTaxIdRef.current?.focus();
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
        ...(invoiceCheck.invoiceTitle ? { invoiceTitle: invoiceCheck.invoiceTitle } : {}),
        ...(invoiceCheck.invoiceTaxId ? { invoiceTaxId: invoiceCheck.invoiceTaxId } : {}),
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
              walletSource,
              useGroupWallets: walletSource === 'group',
              groupId: pointsBalance?.dualWallet?.group?.usable && walletSource === 'group' ? pointsBalance.dualWallet.group.id : undefined,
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
        if (res.status === 403 && data.code === 'KYC_REQUIRED') {
          if (data.kycStatus) setKycStatus(data.kycStatus as KycStatus);
          setKycExpired(Boolean(data.kycExpired));
          if (typeof data.thresholdYuan === 'number') setKycThresholdYuan(data.thresholdYuan);
          setShowKycModal(true);
          setSubmitting(false);
          submitInFlightRef.current = false;
          return;
        }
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

      if (paymentMethod === 'alipay' && total > 0) {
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

  const hasOrderStickyBar = cartReady && productItems.length > 0;
  useEffect(() => {
    if (!hasOrderStickyBar) return;
    document.body.dataset.stickyCheckoutBar = 'true';
    return () => {
      delete document.body.dataset.stickyCheckoutBar;
    };
  }, [hasOrderStickyBar]);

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

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-36 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '购物车', href: '/cart' },
          { label: '确认订单' }
        ]} />

        <div className="mb-6 mt-2 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
            确认订单
          </h1>
          <StepIndicator steps={['购物车', '确认订单', '提交完成']} currentStep={1} label="下单进度" />
        </div>

        {error && (
          <div role="alert" className="mb-6 rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-4 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">
            {error}
          </div>
        )}

        <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-3">
          {/* Left Column (2fr): Address & Org -> Payment & Invoice -> Consolidated Items & Fulfillment Review */}
          <div className="min-w-0 space-y-6 lg:col-span-2">
            <section
              aria-labelledby="checkout-address-heading"
              className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 id="checkout-address-heading" className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                  收货地址
                </h2>
                {!showNewAddress && (
                  <button
                    type="button"
                    onClick={() => setShowNewAddress(true)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius-sm)] text-[length:var(--type-card-body)] font-medium lg:min-h-0 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    <Plus aria-hidden="true" className="h-4 w-4" />
                    <span>使用新地址</span>
                  </button>
                )}
              </div>

              {!showNewAddress ? (
                addresses.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {addresses.map(addr => {
                      const selected = selectedAddressId === addr.id;
                      return (
                        <label
                          key={addr.id}
                          className={`relative flex cursor-pointer flex-col gap-1.5 rounded-[var(--brand-border-radius)] border p-4 transition-colors ${
                            selected
                              ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-hover)]'
                              : 'border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-subtle)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                              <input
                                type="radio"
                                name="address"
                                value={addr.id}
                                checked={selected}
                                onChange={() => setSelectedAddressId(addr.id)}
                                className="shrink-0 accent-[var(--brand-color-primary)]"
                              />
                              <span className="min-w-0 break-words text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                                {addr.name}
                              </span>
                              <span className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                                {addr.phone}
                              </span>
                            </div>
                            {isDefaultAddress(addr) && (
                              <span className="shrink-0 whitespace-nowrap rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-success-text)]">
                                默认
                              </span>
                            )}
                          </div>
                          <p className="pl-5 text-[length:var(--type-card-body)] leading-relaxed text-[var(--brand-color-text-secondary)]">
                            {addr.institution && <span className="text-[var(--brand-color-text)]">{addr.institution} · </span>}
                            {addr.address}
                          </p>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                    暂无保存的收货地址，请点击右上角添加收货信息
                  </p>
                )
              ) : (
                <div>
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                          收货人 <span className="text-[var(--brand-color-error-text)]">*</span>
                        </label>
                        <input
                          value={newAddress.name}
                          onChange={e => setNewAddress(prev => ({ ...prev, name: e.target.value }))}
                          placeholder="姓名"
                          className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                          手机 <span className="text-[var(--brand-color-error-text)]">*</span>
                        </label>
                        <input
                          value={newAddress.phone}
                          onChange={e => setNewAddress(prev => ({ ...prev, phone: e.target.value }))}
                          placeholder="手机号码"
                          className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums ${uiSurfaces.input}`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                        收货地址 <span className="text-[var(--brand-color-error-text)]">*</span>
                      </label>
                      <input
                        value={newAddress.address}
                        onChange={e => setNewAddress(prev => ({ ...prev, address: e.target.value }))}
                        placeholder="详细收货地址"
                        className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                        单位 / 实验室 <span className="font-normal text-[var(--brand-color-text-secondary)]">（选填）</span>
                      </label>
                      <input
                        value={newAddress.institution}
                        onChange={e => setNewAddress(prev => ({ ...prev, institution: e.target.value }))}
                        placeholder="单位名称或实验室名称"
                        className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                      />
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={handleSaveNewAddress}
                      className={`min-h-[44px] rounded-[var(--brand-border-radius)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-4 py-2 text-[length:var(--type-button)] font-medium transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                    >
                      保存此地址
                    </button>
                    {addresses.length > 0 && (
                      <button
                        type="button"
                        onClick={() => { setShowNewAddress(false); setNewAddress({ name: '', phone: '', address: '', institution: '' }); }}
                        className={`min-h-[44px] rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] px-4 py-2 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                      >
                        取消
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-4 border-t border-[var(--brand-color-hairline)] pt-4 empty:hidden">
                <OrganizationContextSelect value={organizationId} onChange={setOrganizationId} />
              </div>
            </section>

            <section
              aria-labelledby="checkout-payment-heading"
              className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5"
            >
              <h2 id="checkout-payment-heading" className="mb-4 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                付款方式
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {PAYMENT_METHODS.map((method) => {
                  const disabledByBluePoints = useCashWallet && isThirdPartyPaymentMethod(method.value);
                  const selected = paymentMethod === method.value;
                  return (
                    <label
                      key={method.value}
                      className={`flex min-h-[44px] items-center gap-2 rounded-[var(--brand-border-radius)] border px-3 py-2.5 transition-colors ${
                        disabledByBluePoints
                          ? `cursor-not-allowed opacity-55 ${uiSurfaces.border}`
                          : selected
                            ? 'cursor-pointer border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-hover)]'
                            : 'cursor-pointer border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-subtle)]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment"
                        value={method.value}
                        checked={selected}
                        disabled={disabledByBluePoints}
                        onChange={() => handlePaymentMethodChange(method.value)}
                        className="shrink-0 accent-[var(--brand-color-primary)]"
                        aria-label={method.label}
                      />
                      {method.image ? (
                        <Image src={method.image} alt={method.label} width={210} height={39} className="h-auto w-full max-w-[140px]" />
                      ) : (
                        <span className={`text-[length:var(--type-card-body)] font-medium ${selected ? uiSurfaces.textInteractive : 'text-[var(--brand-color-text)]'}`}>
                          {method.label}
                        </span>
                      )}
                      {disabledByBluePoints && (
                        <span className="ml-auto text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)]">
                          暂不支持蓝分混付
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>

              {useCashWallet && (
                <div className={`mt-3 ${uiSurfaces.statusWarning}`}>
                  <p className="text-[length:var(--type-meta)]">
                    已启用蓝色积分，暂不支持与锐竞、喀斯玛混合支付，请选择对公转账或支付宝。
                  </p>
                </div>
              )}

              {isPlatformPayment && (
                <div className="mt-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
                  <p className={`text-[length:var(--type-card-body)] ${uiSurfaces.text}`}>
                    如有支付服务费，将在右侧结算明细中实时显示。
                  </p>
                </div>
              )}

              {needsOrderInvoice && (
                <div className="mt-4 border-t border-[var(--brand-color-hairline)] pt-4">
                  <InvoiceProfileSelector
                    invoiceTitle={invoiceTitle}
                    invoiceTaxId={invoiceTaxId}
                    onInvoiceTitleChange={(value) => {
                      setInvoiceTitle(value);
                      if (invoiceFieldErrors.invoiceTitle) {
                        setInvoiceFieldErrors((prev) => ({ ...prev, invoiceTitle: undefined }));
                      }
                    }}
                    onInvoiceTaxIdChange={(value) => {
                      setInvoiceTaxId(value);
                      if (invoiceFieldErrors.invoiceTaxId) {
                        setInvoiceFieldErrors((prev) => ({ ...prev, invoiceTaxId: undefined }));
                      }
                    }}
                    fieldErrors={invoiceFieldErrors}
                    requireInvoice
                    titleInputId="checkout-invoice-title"
                    taxIdInputId="checkout-invoice-tax-id"
                    titleInputRef={invoiceTitleRef}
                    taxIdInputRef={invoiceTaxIdRef}
                  />
                </div>
              )}

              {Boolean(normalizeOrderPaymentMethod(paymentMethod)) && isFullyPaidByBluePoints && (
                <div className="mt-4 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] p-3 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                  本单由蓝色积分全额抵扣（应付 ¥0.00），无需填写发票抬头。
                </div>
              )}
            </section>

            {/* Consolidated Single-Pass Items, Fulfillment & Promotion Review Section */}
            <section
              aria-label="活动与履约复核"
              className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] tabular-nums"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-5 py-3.5">
                <h2 className="flex flex-wrap items-baseline gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                  <span>商品与履约清单</span>
                  {spotItems.length > 0 && inquiryItems.length > 0 && (
                    <span className="text-[length:var(--type-meta)] font-normal text-[var(--brand-color-warning-text)]">
                      （部分产品需询价）
                    </span>
                  )}
                </h2>

                {pricingLoading ? (
                  <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">正在核对</span>
                ) : pricingError ? (
                  <span className="text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]">待重新核验</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-2.5 py-0.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-success-text)]">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" />
                    <span>
                      {promoDiscount > 0
                        ? `已享优惠 ${formatPrice(promoDiscount)}`
                        : promotionReviewRows.length > 0
                          ? '已核对活动'
                          : '无适用活动'}
                    </span>
                  </span>
                )}
              </div>

              <div className="divide-y divide-[var(--brand-color-hairline)]">
                {spotItems.map((item, index) => {
                  const product = (item as { product: import('@/types/Product').Product }).product;
                  const previewItem = pricingPreview?.items[index];
                  const fallbackUnitPrice = getEffectiveProductPrice(product);
                  const finalLineTotal = previewItem?.finalLineTotal ?? fallbackUnitPrice * item.quantity;
                  const finalUnitPrice = previewItem?.finalUnitPrice ?? finalLineTotal / item.quantity;
                  const prePromotionUnitPrice = previewItem?.originalUnitPrice ?? previewItem?.unitPrice ?? fallbackUnitPrice;
                  const promotionDiscount = (previewItem?.promotionDiscount ?? 0) + (previewItem?.includedPromotionDiscount ?? 0);
                  const promotionLabels = previewItem?.promotionLabels ?? [];
                  const isAddon = Boolean(item.addon);
                  const fulfillment = getFulfillmentStatus(product);

                  return (
                    <div key={`${product.id}:${product.variantId ?? ''}:${isAddon ? 'addon' : 'regular'}`} className="px-5 py-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex min-w-0 items-start gap-3.5">
                          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-white p-1">
                            <ProductImage
                              product={product}
                              alt={product.name}
                              sizes="48px"
                              className="object-contain p-0.5"
                              fallback={<Package aria-hidden="true" className="h-5 w-5 text-[var(--brand-color-text-quaternary)]" />}
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="break-words text-[length:var(--type-body)] font-medium leading-[var(--type-leading-card-title)] text-[var(--brand-color-text)]">
                                {product.name}
                              </p>
                              {isAddon && (
                                <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-warning-text)]">
                                  优惠加购
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                {product.brand} · {product.catalogNumber}
                                {product.spec && <span> · {product.spec}</span>}
                                <PriceTraceCode itemKey={`order:${product.catalogNumber || product.id}`} separator=" ·" />
                              </span>
                              <span className={`inline-flex flex-wrap items-center gap-1.5 text-[length:var(--type-card-meta)] ${fulfillment.className}`}>
                                <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${fulfillment.dotClass}`} />
                                <span className="font-medium">{fulfillment.label}</span>
                                {fulfillment.detail ? <span>· {fulfillment.detail}</span> : null}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="relative isolate -mx-1.5 shrink-0 overflow-hidden rounded px-1.5 py-0.5 text-right">
                          <PriceTraceSurface itemKey={`order:${product.catalogNumber || product.id}`} />
                          <div className="relative z-10">
                            {!previewItem || !pricingConfirmed ? (
                              <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">价格待确认</p>
                            ) : promotionDiscount > 0 && item.quantity === 1 ? (
                              <p className={`${uiSurfaces.textInteractive} font-medium`}>
                                <span className="mr-1.5 text-[length:var(--type-card-meta)] font-normal text-[var(--brand-color-text-tertiary)] line-through">
                                  {formatPrice(prePromotionUnitPrice)}
                                </span>
                                <span className="mr-1 text-[length:var(--type-card-meta)] font-normal text-[var(--brand-color-text-secondary)]">
                                  活动价
                                </span>
                                {formatPrice(finalLineTotal)}
                              </p>
                            ) : (
                              <>
                                <p className={`${uiSurfaces.textInteractive} font-medium`}>
                                  {formatPrice(finalLineTotal)}
                                </p>
                                {item.quantity > 1 && (previewItem?.priceTiers?.length ?? 0) > 1 ? (
                                  <div className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                    {previewItem!.priceTiers!.map((tier) => (
                                      <p key={tier.unitPrice}>{formatPrice(tier.unitPrice)} × {tier.quantity}</p>
                                    ))}
                                  </div>
                                ) : item.quantity > 1 ? (
                                  <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                    {promotionDiscount > 0 && (
                                      <span className="mr-1 text-[var(--brand-color-text-tertiary)] line-through">
                                        {formatPrice(prePromotionUnitPrice)}
                                      </span>
                                    )}
                                    {promotionDiscount > 0 && <span className="mr-1">活动价</span>}
                                    {formatPrice(finalUnitPrice)} × {item.quantity}
                                  </p>
                                ) : (
                                  <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                                    × {item.quantity}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {(isAddon || promotionDiscount > 0) && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-3 py-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-success-text)]">
                          <span>
                            {promotionLabels.length > 0
                              ? `已享「${promotionLabels.join('、')}」`
                              : isAddon
                                ? '优惠加购活动'
                                : '已享活动优惠'}
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            {promotionDiscount > 0 && (
                              <span className="font-medium">优惠 {formatPrice(promotionDiscount)}</span>
                            )}
                            {isAddon && previewItem?.finalLineTotal !== undefined && pricingConfirmed && (
                              <span>计入订单 {formatPrice(previewItem.finalLineTotal)}</span>
                            )}
                            {isAddon && promotionDiscount === 0 && pricingError && (
                              <span className="text-[var(--brand-color-error-text)]">活动价格待核验</span>
                            )}
                          </div>
                        </div>
                      )}

                      <PricingBreakdown snapshot={previewItem?.pricingSnapshot} quantity={item.quantity} compact />
                    </div>
                  );
                })}
              </div>

              {(promotionIdentityError || pricingLoading || pricingError || (!pricingLoading && !pricingError && spotItems.length === 0 && pricingPreview !== null)) && (
                <div className="space-y-2 border-t border-[var(--brand-color-hairline)] px-5 py-3.5">
                  {promotionIdentityError && (
                    <p role="alert" className="text-[length:var(--type-card-body)] text-[var(--brand-color-error-text)]">
                      无法确认登录身份，请重新登录后重试
                    </p>
                  )}
                  {spotItems.length === 0 && !pricingLoading && !pricingError && pricingPreview !== null && (
                    <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">无现货产品</p>
                  )}
                  {pricingLoading && (
                    <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">正在核对会员、品牌和活动价格...</p>
                  )}
                  {pricingError && (
                    <p role="alert" className="text-[length:var(--type-card-body)] text-[var(--brand-color-error-text)]">
                      {pointsDisplayText(pricingError)}
                    </p>
                  )}
                  {pricingError && (
                    <div className="flex flex-wrap gap-3">
                      <button type="button" onClick={() => setPricingRefreshNonce((value) => value + 1)} className={uiSurfaces.linkButton}>重新加载价格</button>
                      <Link href="/cart" className={uiSurfaces.linkButton}>返回购物车调整</Link>
                      {promotionPreference && (
                        <button type="button" onClick={() => setPromotionPreference(null)} className={uiSurfaces.linkButton}>恢复默认方案</button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(Boolean(pricingPreview?.alternativePlans?.length) || Boolean(promotionPreference)) && (
                <div className="space-y-2 border-t border-[var(--brand-color-hairline)] px-5 py-3.5">
                  {Boolean(pricingPreview?.alternativePlans?.length) && (
                    <label className="flex flex-wrap items-center gap-2.5 text-[length:var(--type-body)] text-[var(--brand-color-text)]">
                      <span>切换其他方案</span>
                      <select
                        aria-label="切换其他方案"
                        disabled={pricingLoading}
                        value="current"
                        onChange={(event) => {
                          if (event.target.value === 'current') return;
                          const ids = JSON.parse(event.target.value) as string[];
                          setPromotionPreference(ids.length ? { excludedPromotionIds: ids } : null);
                        }}
                        className={`min-h-[44px] max-w-full rounded-[var(--brand-border-radius)] border px-3 py-0 leading-none tabular-nums ${uiSurfaces.input} ${uiSurfaces.border}`}
                      >
                        <option value="current">当前方案</option>
                        {pricingPreview?.alternativePlans?.map((plan) => {
                          const names = plan.promotionNames.join('、');
                          const label = plan.excludedPromotionIds.length ? names || plan.label : [plan.label, names].filter(Boolean).join(' · ');
                          return (
                            <option key={plan.id} value={JSON.stringify(plan.excludedPromotionIds)}>
                              {label} · 应付 ¥{(plan.totalCents / 100).toFixed(2)} · {plan.savedCents >= 0 ? `省 ¥${(plan.savedCents / 100).toFixed(2)}` : `增加 ¥${(-plan.savedCents / 100).toFixed(2)}`}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  )}
                  {promotionPreference && (
                    <button
                      type="button"
                      disabled={pricingLoading}
                      onClick={() => setPromotionPreference(null)}
                      className={`${uiSurfaces.linkButton} text-[length:var(--type-body)]`}
                    >
                      恢复默认方案
                    </button>
                  )}
                </div>
              )}

              {inquiryItems.length > 0 && (
                <div className="flex items-start gap-2.5 border-t border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-5 py-3 text-[length:var(--type-meta)] text-[var(--brand-color-warning-text)]">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-warning-text)]" />
                  <p>
                    另有 {inquiryItems.length} 项产品需询价，不计入现货订单金额；确认下单时将同时保留询价清单。
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Right Column (1fr, Sticky Summary Card): Coupons + Points/Wallet + Price Breakdown + Primary CTA */}
          <aside
            aria-label="结算明细"
            className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5 tabular-nums lg:col-span-1 lg:sticky lg:top-20"
          >
            <h2 className="mb-4 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
              结算明细
            </h2>

            <div className="space-y-4">
              {/* Coupons */}
              <div className="space-y-2">
                <label htmlFor="checkout-coupon-code" className="block text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                  优惠券
                </label>
                {usableCoupons.length > 0 && (
                  <div className="space-y-1.5">
                    {usableCoupons.map((coupon) => {
                      const active = couponCode.trim() === coupon.code;
                      return (
                        <button
                          key={coupon.instanceId}
                          type="button"
                          onClick={() => setCouponCode(coupon.code)}
                          className={`flex min-h-[44px] w-full flex-col items-start rounded-[var(--brand-border-radius)] border px-3 py-2 text-left text-[length:var(--type-card-body)] transition-colors ${
                            active
                              ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-hover)]'
                              : 'border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] hover:border-[var(--brand-color-primary-border-hover)]'
                          } ${uiSurfaces.focusRing}`}
                        >
                          <span className="font-medium text-[var(--brand-color-text)]">
                            {coupon.name} · {coupon.type === 'threshold' ? `满 ${coupon.threshold} 减 ${coupon.discount}` : `减 ${coupon.discount}`}
                          </span>
                          <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textInteractive}`}>
                            {coupon.scopeLabel || '全站商品'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  id="checkout-coupon-code"
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="优惠券码（可选）"
                  className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-card-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
                />
                {(pricingPreview?.coupon?.scopeLabel || pricingPreview?.couponScopeLabel) && (
                  <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    {pricingPreview?.coupon?.scopeLabel || pricingPreview?.couponScopeLabel}
                  </p>
                )}
                {couponError && (
                  <div className="text-[length:var(--type-card-meta)] text-[var(--brand-color-error-text)]">
                    {couponError}
                  </div>
                )}
              </div>

              {/* Points & Dual Wallet */}
              <div className="border-t border-[var(--brand-color-hairline)] pt-3">
                <CheckoutPointsInlineControls
                  pointsBalance={pointsBalance}
                  pricingPreviewDualWallet={pricingPreview?.dualWallet ?? null}
                  pricingPreviewLoading={pricingLoading}
                  orderLines={spotItems.map((item) => ({
                    key: getCartItemKey(item),
                    name: item.product.name,
                    brand: item.product.brand,
                    catalogNumber: item.product.catalogNumber,
                  }))}
                  totalBeforePointsCents={totalBeforePointsCents}
                  paymentMethod={paymentMethod}
                  walletSource={walletSource}
                  onWalletSourceChange={handleWalletSourceChange}
                  useRebatePoints={useRebatePoints}
                  onUseRebatePointsChange={handleUseRebatePointsChange}
                  rebatePointsInput={rebatePointsInput}
                  onRebatePointsInputChange={setRebatePointsInput}
                  useCashWallet={useCashWallet}
                  onUseCashWalletChange={handleUseCashWalletChange}
                  bluePointsInput={bluePointsInput}
                  onBluePointsInputChange={setBluePointsInput}
                  blueInputValid={blueInput !== null}
                  personalPointsInput={personalPointsInput}
                  onPersonalPointsInputChange={setPersonalPointsInput}
                  groupPointsInput={groupPointsInput}
                  onGroupPointsInputChange={setGroupPointsInput}
                  legacyPointsDiscount={pointsDiscount}
                  pointsError={pointsError}
                />
              </div>

              {/* Price Breakdown */}
              <div className="space-y-2 border-t border-[var(--brand-color-hairline)] pt-3 text-[length:var(--type-card-body)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--brand-color-text-secondary)]">商品金额</span>
                  <span className="text-[var(--brand-color-text)]">{pricingConfirmed ? formatPrice(spotSubtotal) : '待确认'}</span>
                </div>
                {promoDiscount !== 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--brand-color-text-secondary)]">{promoDiscount > 0 ? '活动优惠' : '活动金额增加'}</span>
                    <span className={promoDiscount > 0 ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.text}>
                      {promoDiscount > 0 ? '−' : '+'}{formatPrice(Math.abs(promoDiscount))}
                    </span>
                  </div>
                )}
                {pricingPreview?.coupon && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--brand-color-text-secondary)]">{pricingPreview.coupon.label}</span>
                    <span className="text-[var(--brand-color-error-text)]">−{formatPrice(Math.abs(pricingPreview.coupon.amount))}</span>
                  </div>
                )}
                {(shippingInfo?.enabled || shippingFee > 0) && (
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">运费</span>
                      <span className={shippingFee === 0 ? 'font-medium text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-text)]'}>
                        {shippingFee === 0 ? '免运费' : `+${formatPrice(shippingFee)}`}
                      </span>
                    </div>
                    {shippingInfo?.enabled && (
                      <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                        {shippingInfo.reason || `${shippingInfo.zoneLabel} · 约 ${shippingInfo.billableWeightKg} kg`}
                        {shippingInfo.shortfallForHalf > 0
                          ? ` · 再购 ${formatPrice(shippingInfo.shortfallForHalf)} 享半价`
                          : shippingInfo.shortfallForFree > 0
                            ? ` · 再购 ${formatPrice(shippingInfo.shortfallForFree)} 包邮`
                            : ''}
                      </p>
                    )}
                    {shippingInfo?.enabled && shippingFee > 0 && shippingInfo.hasEstimatedWeight && (
                      <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                        重量按规格估算，大件/超重或特殊冷链以客服复核为准
                      </p>
                    )}
                  </div>
                )}
                {platformFee > 0 && (
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">支付服务费</span>
                      <span className="text-[var(--brand-color-text)]">+{formatPrice(platformFee)}</span>
                    </div>
                    {platformFeeEntry?.reason && (
                      <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                        {platformFeeEntry.reason}
                      </p>
                    )}
                  </div>
                )}
                {transferFee > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--brand-color-text-secondary)]">其他服务费</span>
                    <span className="text-[var(--brand-color-text)]">+{formatPrice(transferFee)}</span>
                  </div>
                )}
                {pricingPreview?.dualWallet && dualWalletEarnedPoints > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--brand-color-text-secondary)]">预计获得</span>
                    <span className="font-medium text-[var(--brand-color-success-text)]">
                      +{formatPoints(dualWalletEarnedPoints)} Green Points
                    </span>
                  </div>
                )}
                {(pricingPreview?.promotionAdjustments.length ?? 0) > 0 && (
                  <details className="border-t border-dashed border-[var(--brand-color-hairline)] pt-2">
                    <summary className="cursor-pointer text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                      查看 {pricingPreview?.promotionAdjustments.length} 项活动优惠
                    </summary>
                    <ul className="mt-1.5 space-y-1">
                      {pricingPreview?.promotionAdjustments.map((l, idx) => (
                        <li key={idx} className="flex items-center justify-between gap-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          <span className="truncate pr-2">{l.label}</span>
                          <span className="shrink-0">−{formatPrice(-l.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>

              {approvalPending && (
                <div role="status" className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3 text-[length:var(--type-meta)] leading-relaxed text-[var(--brand-color-text)]">
                  <p className="text-[length:var(--type-body)] font-medium">账户待管理员审核，暂不可直接下单</p>
                  <p className="mt-1 text-[var(--brand-color-text-secondary)]">您的注册资料已提交审核，审核通过后即可直接下单。审核期间可先提交询价，由顾问为您报价。</p>
                  <Link
                    href="/inquiry"
                    className={`${uiSurfaces.buttonSecondary} mt-2 flex min-h-[44px] w-full items-center justify-center px-3 text-[length:var(--type-button)]`}
                  >
                    转为询价
                  </Link>
                </div>
              )}

              {/* High-privilege credit KYC prompt (> ¥1,000 post-delivery orders) */}
              {!approvalPending && pricingConfirmed && isPostDeliveryPaymentMethod(paymentMethod) && total > kycThresholdYuan && kycStatus !== 'approved' && (
                <div className="mb-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3 text-xs leading-relaxed text-[var(--brand-color-text)]">
                  <p className="font-medium mb-1">
                    {kycStatus === 'pending'
                      ? '身份认证审核中'
                      : kycExpired
                        ? '身份认证已到期'
                        : '先货后款/授信超限需完成一次身份认证'}
                  </p>
                  <p className="text-[var(--brand-color-text-secondary)]">
                    {kycStatus === 'pending'
                      ? '审核通过后即可提交本单，您也可以先改用支付宝支付。'
                      : kycExpired
                        ? '您的身份认证已到期，请重新完成一次认证后再提交本单，也可改用支付宝支付。'
                        : '请先完成身份认证后再提交本单，您也可以改用支付宝直接支付。'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowKycModal(true)}
                      className={`${uiSurfaces.buttonPrimary} min-h-[44px] px-3 text-xs`}
                    >
                      {kycStatus === 'pending' ? '查看审核说明' : kycExpired ? '重新认证' : '立即认证'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePaymentMethodChange('alipay')}
                      className={`${uiSurfaces.buttonSecondary} min-h-[44px] px-3 text-xs`}
                    >
                      改用支付宝支付
                    </button>
                  </div>
                </div>
              )}

              {/* Total + Responsive Mobile Sticky Bar / Desktop Full-Width CTA */}
              <div className="border-t border-[var(--brand-color-hairline)] pt-3 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] max-lg:z-30 max-lg:flex max-lg:items-center max-lg:justify-between max-lg:gap-3.5 max-lg:rounded-[var(--brand-border-radius-lg)] max-lg:border max-lg:border-[var(--brand-color-border)] max-lg:bg-[var(--brand-color-bg-container)] max-lg:px-3.5 max-lg:py-2.5 lg:space-y-4">
                <div className="min-w-0 flex-1 pr-1 lg:pr-0">
                  <KeyValueList
                    className="tabular-nums max-lg:[&_.dv-kv-row]:flex! max-lg:[&_.dv-kv-row]:flex-col! max-lg:[&_.dv-kv-row]:items-start! max-lg:[&_.dv-kv-row]:gap-0!"
                    items={[{
                      label: <>应付总额<PriceTraceCode itemKey="order:summary" separator=" ·" /></>,
                      value: (
                        <span className={`relative isolate inline-block overflow-hidden rounded px-1.5 py-0.5 text-[length:var(--type-section-mobile)] font-medium ${uiSurfaces.textInteractive}`}>
                          <PriceTraceSurface itemKey="order:summary" guardTamper />
                          <span className="relative z-10">
                            {pricingConfirmed ? formatYuanFromCents(Math.round(total * 100)) : '待确认'}
                          </span>
                        </span>
                      ),
                    }]}
                  />
                </div>

                <LoadingButton
                  onClick={handleSubmit}
                  loading={submitting}
                  loadingLabel="正在提交订单"
                  disabled={approvalPending || !pricingConfirmed || (spotItems.length > 0 && !pricingPreview) || (!selectedAddressId && !showNewAddress) || !paymentMethod}
                  className={`flex min-h-[44px] shrink-0 items-center justify-center gap-2 px-5 text-[length:var(--type-button)] lg:w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <CheckCircle aria-hidden="true" className="h-4 w-4" />
                    <span>{approvalPending ? '待审核，暂不可下单' : '确认下单'}</span>
                  </span>
                </LoadingButton>
              </div>
              <span className="sr-only" role="status">{submitting ? '正在提交订单' : ''}</span>
            </div>
          </aside>
        </div>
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
              <div key={idx} className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] p-4">
                <div className="flex items-start justify-between gap-2 tabular-nums">
                  <div className="min-w-0 flex-1 break-words">
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{item.name}</p>
                    <p className="mt-0.5 font-mono text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{item.brand} · {item.catalogNumber}</p>
                    <p className="mt-0.5 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">数量：{item.quantity}</p>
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
              className={`min-h-[44px] flex-1 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] px-4 py-3 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirmWithInquiry}
              className={`min-h-[44px] flex-1 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-primary)] px-4 py-3 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-hover)] ${uiSurfaces.focusRing}`}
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
        orderPreview={(() => {
          const previewAddr = showNewAddress
            ? newAddress
            : addresses.find((a) => a.id === selectedAddressId) ?? null;
          const preview: OrderSubmitPreview = {
            paymentMethod,
            fullyPaidByBluePoints: isFullyPaidByBluePoints,
            invoiceTitle: isFullyPaidByBluePoints ? null : normalizeInvoiceTitle(invoiceTitle),
            invoiceTaxId: isFullyPaidByBluePoints ? null : normalizeInvoiceTaxId(invoiceTaxId),
            recipient: previewAddr && previewAddr.name && previewAddr.address
              ? {
                  name: previewAddr.name,
                  phone: previewAddr.phone,
                  address: previewAddr.address,
                  institution: previewAddr.institution || null,
                }
              : null,
            lines: spotItems.map((item, idx) => {
              const previewItem = pricingPreview?.items[idx];
              const fallbackUnit = getEffectiveProductPrice(item.product);
              const finalLineTotal = previewItem?.finalLineTotal ?? fallbackUnit * item.quantity;
              const unitPrice = previewItem?.finalUnitPrice ?? finalLineTotal / item.quantity;
              return {
                key: `${getCartItemKey(item)}:${item.addon ? 'addon' : 'regular'}`,
                name: item.product.name,
                brand: item.product.brand,
                catalogNumber: item.product.catalogNumber,
                spec: item.product.spec || null,
                quantity: item.quantity,
                unitPrice,
                finalLineTotal,
                isAddon: Boolean(item.addon),
              };
            }),
            inquiryLines: pendingCheckoutAction === 'mixed' ? inquiryItems : [],
            summary: {
              subtotal: spotSubtotal,
              promoDiscount,
              couponLabel: pricingPreview?.coupon?.label ?? null,
              couponAmount: pricingPreview?.coupon?.amount ?? 0,
              shippingEnabled: Boolean(shippingInfo?.enabled),
              shippingFee,
              platformFee,
              transferFee,
              pointsDiscount,
              total,
            },
          };
          return preview;
        })()}
      />

      <KycVerificationModal
        open={showKycModal}
        triggerContext="checkout_credit"
        thresholdYuan={kycThresholdYuan}
        kycStatus={kycStatus}
        kycExpired={kycExpired}
        initialDocType={kycDocType}
        rejectReason={kycRejectReason}
        onClose={() => setShowKycModal(false)}
        onSubmitted={({ kycStatus: nextStatus, docType }) => {
          setKycStatus(nextStatus);
          setKycExpired(false);
          setKycDocType(docType);
        }}
        onSwitchToAlipay={() => handlePaymentMethodChange('alipay')}
      />
    </div>
  );
}
