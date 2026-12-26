'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { getProductCartKey, useCart, type ProductCartItem } from '@/context/CartContext';
import type { PromotionDefinition } from '@/data/promotion-foundation';
import type { HubBoundProduct, HubCartBinding, HubDetail, HubPage } from '@/lib/unified-promotion-hub-types';
import { usePromotionPreview } from './usePromotionPreview';
import { HubPagination, HubRequestError } from './PromotionHubCampaigns';
import { formatHubPeriod, hubApiUrl, hubProductToCartProduct, useHubRequest } from './promotion-hub-client';
import styles from './promotion-hub.module.css';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';

const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const MAX_DRAWER_QTY = 999;

type DrawerProps = { hub: string; campaignId: string; sku: string; onClose: () => void };

/**
 * Quantity rule for drawer rows:
 * - Same-SKU bundle offers (`same-sku-gift`): always display unit count (件数), default to
 *   one complete bundle (`step = bundleQty`, e.g. 2 for "+1元两件" or 3 for "买2送1"),
 *   stepper +/- jumps to whole bundles, while direct input still allows any integer 1..999.
 * - Cross-SKU main / benefit rows: display unit count (件数), default 1, step 1.
 */
export function resolveDrawerQuantityRule(isSameSku: boolean, bundleQty: number) {
  if (isSameSku) {
    const step = Math.max(2, bundleQty);
    return {
      defaultQty: step,
      step,
      hint: `数量为件数 · 点 +/- 按整套（${step} 件/套）增减，可手输`,
    };
  }
  return {
    defaultQty: 1,
    step: 1,
    hint: '数量为件数',
  };
}

export function resolveBenefitQuantityRule(definition: PromotionDefinition | undefined, benefitGroupKey: string) {
  const benefitGroup = definition?.groups.find((g) => g.role === 'benefit' && g.key === benefitGroupKey)
    ?? definition?.groups.find((g) => g.role === 'benefit');
  const groupQty = benefitGroup?.quantity ?? 1;
  const wholeGroupLocked = Boolean(
    definition
    && definition.template !== 'same-sku-gift'
    && !definition.partialBenefit
    && groupQty > 1,
  );
  if (wholeGroupLocked) {
    return {
      wholeGroupLocked: true as const,
      defaultQty: groupQty,
      step: groupQty,
      unit: benefitGroup?.unit ?? '件',
    };
  }
  return {
    wholeGroupLocked: false as const,
    defaultQty: 1,
    step: 1,
    unit: benefitGroup?.unit ?? '件',
  };
}

export function incrementDrawerQuantity(current: number, step: number, max = MAX_DRAWER_QTY): number {
  const cap = Math.max(1, Math.min(MAX_DRAWER_QTY, Math.floor(max) || MAX_DRAWER_QTY));
  const safe = Math.max(1, Math.min(cap, Math.floor(current) || 1));
  if (step <= 1) return Math.min(cap, safe + 1);
  return Math.min(cap, (Math.floor(safe / step) + 1) * step);
}

export function decrementDrawerQuantity(current: number, step: number): number {
  const safe = Math.max(1, Math.min(MAX_DRAWER_QTY, Math.floor(current) || 1));
  if (step <= 1) return Math.max(1, safe - 1);
  return Math.max(step, (Math.ceil(safe / step) - 1) * step);
}

export type BenefitQuotaSummary = {
  applications: number;
  maxAllowed: number;
  used: number;
  remaining: number;
  overflow: number;
  unit: string;
};

/**
 * Computes the exact benefit quota for a benefit group from current cart qualifier counts.
 * Prevents customers from selecting more benefit items than their main-product purchases earn.
 */
export function computeBenefitQuota(
  definition: PromotionDefinition,
  byGroup: Map<string, number>,
  benefitGroupKey: string,
): BenefitQuotaSummary {
  const qualifiers = definition.groups.filter((g) => g.role === 'qualifier');
  const benefitGroup = definition.groups.find((g) => g.role === 'benefit' && g.key === benefitGroupKey)
    ?? definition.groups.find((g) => g.role === 'benefit');
  const unit = benefitGroup?.unit ?? '件';
  const perApp = benefitGroup?.quantity ?? 1;
  const used = benefitGroup ? (byGroup.get(benefitGroup.key) ?? 0) : 0;

  let rawApps = 0;
  if (qualifiers.length > 0) {
    rawApps = Math.min(...qualifiers.map((g) => Math.floor((byGroup.get(g.key) ?? 0) / g.quantity)));
  }
  const cappedApps = !definition.repeat
    ? Math.min(1, rawApps)
    : definition.maxApplications != null
      ? Math.min(definition.maxApplications, rawApps)
      : rawApps;
  const applications = Math.max(0, cappedApps);
  const maxAllowed = applications * perApp;
  const remaining = Math.max(0, maxAllowed - used);
  const overflow = Math.max(0, used - maxAllowed);

  return { applications, maxAllowed, used, remaining, overflow, unit };
}

function clampDrawerQuantity(raw: string, fallback: number, max = MAX_DRAWER_QTY): number {
  const cap = Math.max(1, Math.min(MAX_DRAWER_QTY, max));
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return Math.min(fallback, cap);
  return Math.min(cap, parsed);
}

function identity(productId: string, variantId: string | null) {
  return JSON.stringify([productId, variantId]);
}

function DrawerProductList({
  title,
  quantityHint,
  page,
  sku,
  onPage,
  onAdd,
  onSetCartQty,
  onCancel,
  benefitMode = false,
  quotaFor,
  actionLabel,
  selectedActionLabel,
  limitReachedLabel = '已达换购上限',
  buttonVariant = 'primary',
  defaultQty,
  step,
  wholeGroupLocked = false,
  inCartQty,
}: {
  title: string;
  quantityHint: string;
  page: HubPage<HubBoundProduct>;
  sku: string;
  onPage: (page: number) => void;
  onAdd: (entry: HubBoundProduct, quantity: number) => void;
  onSetCartQty?: (entry: HubBoundProduct, nextQuantity: number) => void;
  onCancel?: (entry: HubBoundProduct) => void;
  benefitMode?: boolean;
  quotaFor?: (entry: HubBoundProduct) => BenefitQuotaSummary;
  actionLabel: string;
  selectedActionLabel?: string;
  limitReachedLabel?: string;
  buttonVariant?: 'primary' | 'secondary';
  defaultQty: number;
  step: number;
  wholeGroupLocked?: boolean;
  inCartQty?: (entry: HubBoundProduct) => number;
}) {
  const [draftQty, setDraftQty] = useState<Record<string, string>>({});
  const minSteppable = step > 1 ? step : 1;

  const getRowQty = (rowKey: string, maxCap: number): number => {
    const raw = draftQty[rowKey];
    if (raw === undefined) return Math.min(defaultQty, Math.max(1, maxCap));
    return clampDrawerQuantity(raw, defaultQty, maxCap);
  };

  const setRowQty = (rowKey: string, next: number) => {
    setDraftQty((prev) => ({ ...prev, [rowKey]: String(next) }));
  };

  return <section className={styles.drawerSection} aria-label={title}>
    <div className={styles.sectionRow}>
      <div className={styles.sectionTitleGroup}>
        <h3>{title}</h3>
        <span className={styles.quantityRuleHint}>{quantityHint}</span>
      </div>
      <span className={styles.meta}>{page.total} 款</span>
    </div>
    {page.items.length === 0 ? <p className={styles.meta}>没有符合条件的商品。</p> : <ul className={styles.drawerProducts}>
      {page.items.map((item) => {
        const rowKey = identity(item.productId, item.variantId) + item.groupKey;
        const focused = Boolean(sku) && item.catalogNumber.toLowerCase() === sku.toLowerCase();
        const qtyInCart = inCartQty?.(item) ?? 0;
        const quota = benefitMode ? quotaFor?.(item) : undefined;
        const isSelectedBenefit = benefitMode && qtyInCart > 0;

        let reason = '';
        if (!item.inStock) reason = '暂时缺货';
        else if (item.requiresInquiry) reason = '请先询价';
        else if (!item.canAdd) reason = '暂不可加购';
        else if (benefitMode && quota) {
          if (quota.maxAllowed <= 0 && !isSelectedBenefit) reason = '请先配齐主品';
          else if ((wholeGroupLocked ? quota.remaining < step : quota.remaining <= 0) && !isSelectedBenefit) {
            reason = limitReachedLabel;
          }
        }

        const rawMaxCap = benefitMode && quota ? Math.max(1, quota.remaining) : MAX_DRAWER_QTY;
        const addMaxCap = wholeGroupLocked && step > 1
          ? Math.max(step, Math.floor(rawMaxCap / step) * step)
          : rawMaxCap;
        const rawDraft = draftQty[rowKey];
        const numericQty = getRowQty(rowKey, addMaxCap);
        const inputValue = rawDraft === undefined ? String(numericQty) : (rawDraft === '' ? '' : String(numericQty));

        // When a benefit item is already selected, stepper controls its live cart quantity directly
        // and the highlighted toggle button lets the buyer cancel/unselect it in one click.
        const selectedMaxCap = benefitMode && quota ? qtyInCart + quota.remaining : MAX_DRAWER_QTY;
        const prevSelectedQty = wholeGroupLocked && step > 1
          ? Math.max(0, (Math.ceil(qtyInCart / step) - 1) * step)
          : qtyInCart - 1;
        const nextSelectedQty = wholeGroupLocked && step > 1
          ? (Math.floor(qtyInCart / step) + 1) * step
          : Math.min(selectedMaxCap, qtyInCart + 1);
        const disableSelectedIncrement = wholeGroupLocked && step > 1
          ? nextSelectedQty > selectedMaxCap
          : qtyInCart >= selectedMaxCap;
        const disableAddIncrement = wholeGroupLocked && step > 1
          ? numericQty + step > addMaxCap
          : numericQty >= addMaxCap;

        const rowClassName = [
          focused ? styles.focusedSku : '',
          isSelectedBenefit ? styles.selectedBenefitRow : '',
        ].filter(Boolean).join(' ') || undefined;

        return <li key={rowKey} className={rowClassName}>
          <div className={styles.drawerItemInfo}>
            <div className={styles.drawerItemTop}>
              <span className={styles.code}>{item.catalogNumber}</span>
              <span className={styles.meta}>{item.brand}</span>
              {qtyInCart > 0 && <span className={styles.inCartBadge}>已加 {qtyInCart} 件</span>}
            </div>
            <strong>{item.name}</strong>
            {(item.spec || item.salesUnit) ? (
              <span className={styles.meta}>
                {[item.spec, item.salesUnit].filter(Boolean).join(' · ')}
                <PriceTraceCode itemKey={`matcher:${item.catalogNumber || item.productId}`} separator=" ·" />
              </span>
            ) : (
              <PriceTraceCode itemKey={`matcher:${item.catalogNumber || item.productId}`} />
            )}
            {!item.inStock && <span className={styles.outOfStock}>暂时缺货</span>}
            {item.inStock && item.displayPrice?.hasPrice && (
              <span className="relative isolate -mx-1 inline-block overflow-hidden rounded px-1">
                <PriceTraceSurface itemKey={`matcher:${item.catalogNumber || item.productId}`} />
                <span className={`${styles.meta} relative z-10 tabular-nums`}>常规价 {money.format(item.displayPrice.salePrice)}</span>
              </span>
            )}
          </div>
          <div className={styles.buyControl}>
            {reason ? (
              <button type="button" disabled className={styles.disabledAction}
                aria-label={`${reason}：${item.catalogNumber}`}>
                {reason}
              </button>
            ) : isSelectedBenefit ? <>
              <div className={styles.stepper}>
                <button
                  type="button"
                  onClick={() => onSetCartQty?.(item, prevSelectedQty)}
                  aria-label={`减少已选数量：${item.catalogNumber}`}>
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={String(qtyInCart)}
                  readOnly
                  aria-label={`${item.catalogNumber} 已选数量（件）`}
                />
                <button
                  type="button"
                  disabled={disableSelectedIncrement}
                  onClick={() => onSetCartQty?.(item, nextSelectedQty)}
                  aria-label={`增加已选数量：${item.catalogNumber}`}>
                  +
                </button>
              </div>
              <button
                type="button"
                className={styles.selectedBenefitBtn}
                aria-pressed="true"
                title="点击取消所选"
                onClick={() => onCancel?.(item)}
                aria-label={`取消${actionLabel}：${item.catalogNumber}`}>
                {selectedActionLabel ?? `✓ 已${actionLabel}`}
              </button>
            </> : <>
              <div className={styles.stepper}>
                <button
                  type="button"
                  disabled={numericQty <= minSteppable}
                  onClick={() => setRowQty(rowKey, decrementDrawerQuantity(numericQty, step))}
                  aria-label={step > 1 ? `减少${wholeGroupLocked ? '一组' : '一套'}（${step} 件）：${item.catalogNumber}` : `减少数量：${item.catalogNumber}`}>
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={inputValue}
                  readOnly={wholeGroupLocked}
                  aria-label={`${item.catalogNumber} 数量（件）`}
                  onChange={(event) => {
                    if (wholeGroupLocked) return;
                    const digits = event.target.value.replace(/\D/g, '').slice(0, 3);
                    if (digits === '') {
                      setDraftQty((prev) => ({ ...prev, [rowKey]: '' }));
                      return;
                    }
                    const clamped = clampDrawerQuantity(digits, defaultQty, addMaxCap);
                    setDraftQty((prev) => ({ ...prev, [rowKey]: String(clamped) }));
                  }}
                  onBlur={() => {
                    if (wholeGroupLocked) return;
                    setRowQty(rowKey, clampDrawerQuantity(rawDraft ?? String(defaultQty), defaultQty, addMaxCap));
                  }}
                />
                <button
                  type="button"
                  disabled={disableAddIncrement}
                  onClick={() => setRowQty(rowKey, incrementDrawerQuantity(numericQty, step, addMaxCap))}
                  aria-label={step > 1 ? `增加${wholeGroupLocked ? '一组' : '一套'}（${step} 件）：${item.catalogNumber}` : `增加数量：${item.catalogNumber}`}>
                  +
                </button>
              </div>
              <button
                type="button"
                className={buttonVariant === 'secondary' ? styles.secondaryAction : styles.primary}
                aria-pressed={benefitMode ? 'false' : undefined}
                onClick={() => {
                  onAdd(item, numericQty);
                  if (benefitMode) {
                    setDraftQty((prev) => {
                      const next = { ...prev };
                      delete next[rowKey];
                      return next;
                    });
                  }
                }}
                aria-label={`${actionLabel}：${item.catalogNumber}`}>
                {actionLabel}
              </button>
            </>}
          </div>
        </li>;
      })}
    </ul>}
    <HubPagination page={page} onPage={onPage} label={`${title}分页`} />
  </section>;
}

export function PromotionMatcherDrawer(props: DrawerProps) {
  const cart = useCart();
  const ready = cart.promotionIdentityReady && !cart.promotionIdentityError;
  return <MatcherForViewer {...props} cart={cart} ready={ready} key={JSON.stringify([ready, cart.promotionViewerKey])} />;
}

function MatcherForViewer({ hub, campaignId, sku, onClose, cart, ready }: DrawerProps & {
  cart: ReturnType<typeof useCart>; ready: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState('');
  const [mainPage, setMainPage] = useState(1);
  const [benefitPage, setBenefitPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [addedBindings, setAddedBindings] = useState<Record<string, HubCartBinding>>({});

  useEffect(() => {
    const node = dialog.current;
    const trigger = document.activeElement;
    if (!node) return;
    if (typeof node.showModal === 'function') node.showModal();
    else node.setAttribute('open', '');
    closeButton.current?.focus();
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
      if (trigger instanceof HTMLElement && document.contains(trigger)) trigger.focus();
    };
  }, []);

  const items = cart.items.filter((item): item is ProductCartItem => !item.isQuickOrder);
  const ordinary = items.filter((item) => !item.addon);
  const allIdentities = [...new Set(ordinary.map(({ product }) => identity(product.id, product.variantId ?? null)))].sort();
  const detailParams = new URLSearchParams({
    skuQ: search.trim(), focusSku: sku, mainPage: String(mainPage),
    benefitPage: String(benefitPage), pageSize: '12',
  });
  const detail = useHubRequest<HubDetail>(ready ? hubApiUrl(hub, detailParams, campaignId) : '', search ? 160 : 0);
  const matched = useHubRequest<{ bindings: HubCartBinding[] }>(
    ready && allIdentities.length ? hubApiUrl(hub, new URLSearchParams(), campaignId) : '', 0, `[${allIdentities.join(',')}]`,
  );

  const current = new Map<string, number>();
  const ordinaryByKey = new Map<string, { productId: string; variantId: string | null; catalogNumber: string; name: string; quantity: number; cartKey: string }>();
  for (const { product, quantity } of ordinary) {
    const key = identity(product.id, product.variantId ?? null);
    current.set(key, (current.get(key) ?? 0) + quantity);
    const prev = ordinaryByKey.get(key);
    ordinaryByKey.set(key, {
      productId: product.id,
      variantId: product.variantId ?? null,
      catalogNumber: product.catalogNumber || prev?.catalogNumber || product.id,
      name: product.name || prev?.name || '',
      quantity: (prev?.quantity ?? 0) + quantity,
      cartKey: prev?.cartKey ?? getProductCartKey(product),
    });
  }

  const campaign = detail.data?.campaign;
  const groups = campaign?.definition.groups ?? [];
  const qualifiers = groups.filter(({ role }) => role !== 'benefit');
  const qualifierGroupKeys = new Set(qualifiers.map((g) => g.key));
  const benefitGroups = groups.filter(({ role }) => role === 'benefit');
  const benefitGroupKeys = new Set(benefitGroups.map((g) => g.key));

  // Merge server-matched bindings with loaded drawer rows and locally added items for instant feedback.
  const bindingMap = new Map<string, HubCartBinding>();
  const registerBinding = (b: HubCartBinding) => {
    bindingMap.set(`${identity(b.productId, b.variantId)}|${b.groupKey}`, b);
  };
  for (const b of matched.data?.bindings ?? []) registerBinding(b);
  for (const item of detail.data?.main?.items ?? []) {
    registerBinding({ productId: item.productId, variantId: item.variantId, groupKey: item.groupKey });
  }
  for (const item of detail.data?.benefit?.items ?? []) {
    registerBinding({ productId: item.productId, variantId: item.variantId, groupKey: item.groupKey });
  }
  for (const b of Object.values(addedBindings)) registerBinding(b);

  const byGroup = new Map<string, number>();
  const addedMainsMap = new Map<string, { productId: string; variantId: string | null; catalogNumber: string; name: string; quantity: number; cartKey: string }>();
  const addedBenefitsMap = new Map<string, { productId: string; variantId: string | null; catalogNumber: string; name: string; quantity: number; cartKey: string }>();
  for (const { productId, variantId, groupKey } of bindingMap.values()) {
    const key = identity(productId, variantId);
    const quantity = current.get(key) ?? 0;
    if (quantity <= 0) continue;
    byGroup.set(groupKey, (byGroup.get(groupKey) ?? 0) + quantity);
    const entry = ordinaryByKey.get(key);
    if (entry) {
      if (qualifierGroupKeys.has(groupKey)) addedMainsMap.set(key, entry);
      if (benefitGroupKeys.has(groupKey)) addedBenefitsMap.set(key, entry);
    }
  }

  const addedMains = [...addedMainsMap.values()];
  const addedBenefits = [...addedBenefitsMap.values()];

  const quoteOptions = {
    promotionPreference: cart.promotionPreference, viewerReady: cart.promotionIdentityReady,
    identityError: cart.promotionIdentityError, quoteGeneration: cart.promotionQuoteGeneration,
  };
  const existingQuote = usePromotionPreview(items, cart.promotionViewerKey, { ...quoteOptions, enabled: Boolean(campaign && items.length > 0) });
  const stockProblem = existingQuote.errorCode === 'UNIFIED_PRODUCT_OUT_OF_STOCK'
    ? '购物车中部分商品已缺货，请调整购物车后再试。'
    : existingQuote.errorCode === 'UNIFIED_INSUFFICIENT_STOCK'
      ? '当前库存不足，请减少数量或在购物车中调整。'
      : '';

  const isSameSku = campaign?.definition.template === 'same-sku-gift';
  const sameSkuBundleQty = Math.max(2, campaign?.definition.groups[0]?.quantity ?? 2);
  const sameSkuRule = resolveDrawerQuantityRule(true, sameSkuBundleQty);
  const unitRule = resolveDrawerQuantityRule(false, 1);
  const isGift = campaign?.definition.benefit.kind === 'gift';
  const benefitSectionTitle = isGift ? '选择赠品' : '选择换购品';
  const benefitActionLabel = isGift ? '选赠品' : '换购';
  const benefitSelectedLabel = isGift ? '✓ 已选赠品' : '✓ 已换购';
  const benefitLimitLabel = isGift ? '已达赠送上限' : '已达换购上限';
  const benefitAddedLabel = isGift ? '已加赠品：' : '已加换购：';

  const primaryBenefitKey = benefitGroups[0]?.key ?? 'benefit';
  const benefitRule = resolveBenefitQuantityRule(isSameSku ? undefined : campaign?.definition, primaryBenefitKey);
  const isWholeGroupBenefit = benefitRule.wholeGroupLocked;
  const benefitBundleQty = benefitRule.step;
  const primaryBenefitQuota = campaign && !isSameSku
    ? computeBenefitQuota(campaign.definition, byGroup, primaryBenefitKey)
    : null;

  const quotaForEntry = (entry: HubBoundProduct): BenefitQuotaSummary => {
    if (!campaign) return { applications: 0, maxAllowed: 0, used: 0, remaining: 0, overflow: 0, unit: '件' };
    return computeBenefitQuota(campaign.definition, byGroup, entry.groupKey);
  };

  const benefitHint = (() => {
    if (!primaryBenefitQuota) return unitRule.hint;
    const verb = isGift ? '可领' : '可换购';
    const groupPrefix = isWholeGroupBenefit
      ? `整组换购（每组 ${benefitBundleQty} ${primaryBenefitQuota.unit}，不可拆分） · `
      : '';
    if (primaryBenefitQuota.maxAllowed <= 0) {
      return `${groupPrefix}请先配齐主品 · ${isWholeGroupBenefit ? `每组 ${benefitBundleQty} ${primaryBenefitQuota.unit}` : unitRule.hint}`;
    }
    if (primaryBenefitQuota.overflow > 0) {
      return `${groupPrefix}已选 ${primaryBenefitQuota.used} / ${verb} ${primaryBenefitQuota.maxAllowed} ${primaryBenefitQuota.unit}（超出 ${primaryBenefitQuota.overflow} ${primaryBenefitQuota.unit}，请取消多余项）`;
    }
    if (primaryBenefitQuota.remaining === 0) {
      return `${groupPrefix}已选 ${primaryBenefitQuota.used} / ${verb} ${primaryBenefitQuota.maxAllowed} ${primaryBenefitQuota.unit}（已满额，点“${benefitSelectedLabel}”可取消）`;
    }
    if (isWholeGroupBenefit && primaryBenefitQuota.remaining < benefitBundleQty) {
      return `${groupPrefix}已选 ${primaryBenefitQuota.used} / ${verb} ${primaryBenefitQuota.maxAllowed} ${primaryBenefitQuota.unit}（剩余额度不足一组）`;
    }
    return `${groupPrefix}已选 ${primaryBenefitQuota.used} / ${verb} ${primaryBenefitQuota.maxAllowed} ${primaryBenefitQuota.unit}（还可再选 ${primaryBenefitQuota.remaining} ${primaryBenefitQuota.unit}）`;
  })();

  function add(entry: HubBoundProduct, count: number) {
    if (!entry.canAdd) return;
    let safeCount = Math.max(1, Math.min(MAX_DRAWER_QTY, Math.floor(count) || 1));
    if (!isSameSku && campaign && benefitGroupKeys.has(entry.groupKey)) {
      const q = quotaForEntry(entry);
      if (isWholeGroupBenefit) {
        const maxGroups = Math.floor(q.remaining / benefitBundleQty);
        if (maxGroups <= 0) {
          setNotice(`剩余可换购额度不足一整组（需满 ${benefitBundleQty} ${q.unit}）`);
          return;
        }
        const groupsToAdd = Math.max(1, Math.min(maxGroups, Math.floor(safeCount / benefitBundleQty) || 1));
        safeCount = groupsToAdd * benefitBundleQty;
      } else {
        if (q.remaining <= 0) {
          setNotice(`已达${isGift ? '赠送' : '换购'}上限（最多 ${q.maxAllowed} ${q.unit}），如需更换请先取消已选商品`);
          return;
        }
        safeCount = Math.min(safeCount, q.remaining);
      }
    }
    setAddedBindings((prev) => ({
      ...prev,
      [`${identity(entry.productId, entry.variantId)}|${entry.groupKey}`]: {
        productId: entry.productId,
        variantId: entry.variantId,
        groupKey: entry.groupKey,
      },
    }));
    const payload = hubProductToCartProduct(entry);
    for (let i = 0; i < safeCount; i += 1) cart.addItem(payload);
    setNotice(`已加入 ${entry.catalogNumber} × ${safeCount}`);
  }

  function setBenefitCartQuantity(entry: HubBoundProduct, nextQuantity: number) {
    const key = identity(entry.productId, entry.variantId);
    const payload = hubProductToCartProduct(entry);
    const cartKey = ordinaryByKey.get(key)?.cartKey ?? getProductCartKey(payload);
    const existingQty = current.get(key) ?? 0;
    if (nextQuantity <= 0) {
      cart.removeItem?.(cartKey);
      setNotice(`已取消 ${entry.catalogNumber}`);
      return;
    }
    if (!isSameSku && campaign && benefitGroupKeys.has(entry.groupKey)) {
      const q = quotaForEntry(entry);
      if (isWholeGroupBenefit) {
        if (nextQuantity < benefitBundleQty) {
          cart.removeItem?.(cartKey);
          setNotice(`已取消 ${entry.catalogNumber}`);
          return;
        }
        if (nextQuantity % benefitBundleQty !== 0) {
          setNotice(`整组换购数量必须为 ${benefitBundleQty} ${q.unit}的整数倍`);
          return;
        }
        const maxGroupsForThisItem = Math.floor((existingQty + q.remaining) / benefitBundleQty);
        if (nextQuantity > maxGroupsForThisItem * benefitBundleQty) {
          setNotice(`已达${isGift ? '赠送' : '换购'}上限（最多 ${q.maxAllowed} ${q.unit}）`);
          return;
        }
      } else {
        const maxForThisItem = existingQty + q.remaining;
        if (nextQuantity > maxForThisItem) {
          setNotice(`已达${isGift ? '赠送' : '换购'}上限（最多 ${q.maxAllowed} ${q.unit}）`);
          return;
        }
      }
    }
    if (cart.updateQuantity) {
      cart.updateQuantity(cartKey, nextQuantity);
    } else if (nextQuantity > existingQty) {
      for (let i = 0; i < nextQuantity - existingQty; i += 1) cart.addItem(payload);
    }
    setNotice(`已更新 ${entry.catalogNumber} 为 ${nextQuantity} 件`);
  }

  function cancelItemByIdentity(productId: string, variantId: string | null, catalogNumber: string, explicitCartKey?: string) {
    const key = identity(productId, variantId);
    const cartKey = explicitCartKey ?? ordinaryByKey.get(key)?.cartKey ?? getProductCartKey({ id: productId, variantId: variantId ?? undefined, brand: '', catalogNumber });
    cart.removeItem?.(cartKey);
    setNotice(`已取消 ${catalogNumber}`);
  }

  return <dialog ref={dialog} className={styles.drawer} aria-labelledby="promotion-matcher-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.drawerBody}>
      <header className={styles.drawerHeader}>
        <div>
          <h2 id="promotion-matcher-title">{campaign?.title ?? '配对 / 加购'}</h2>
          {campaign && <p className={styles.meta}>{formatHubPeriod(campaign)}</p>}
        </div>
        <button type="button" ref={closeButton} onClick={onClose} aria-label="关闭活动抽屉">关闭</button>
      </header>
      <div className={styles.drawerContent}>
        {!ready && <p className={styles.state} role="status">
          {cart.promotionIdentityError ? '暂时无法确认登录身份。' : '正在核对登录身份…'}
        </p>}
        {detail.error && <HubRequestError error={detail.error} retry={detail.retry} />}
        {ready && detail.error !== 404 && <div className={styles.searchbar}>
          <label className={styles.srOnly} htmlFor="promotion-matcher-sku">按货号或品名筛选本活动商品</label>
          <input id="promotion-matcher-sku" placeholder="按货号或品名筛选本活动商品" value={search}
            maxLength={120} onChange={(event) => { setSearch(event.target.value); setMainPage(1); setBenefitPage(1); }} />
          {search && <button type="button" onClick={() => { setSearch(''); setMainPage(1); setBenefitPage(1); }}>清除</button>}
        </div>}
        {detail.loading && <p className={styles.state} role="status">正在加载活动商品…</p>}
        {matched.error && <HubRequestError error={matched.error} retry={matched.retry} />}
        {stockProblem && <p className={styles.stockAlert} role="alert">{stockProblem}</p>}
        {primaryBenefitQuota && primaryBenefitQuota.overflow > 0 && (
          <p className={styles.stockAlert} role="alert">
            当前已选 {primaryBenefitQuota.used} {primaryBenefitQuota.unit}，超出本活动可{isGift ? '领' : '换购'}上限（{primaryBenefitQuota.maxAllowed} {primaryBenefitQuota.unit}），请点击「{benefitSelectedLabel}」或「−」取消超出部分。
          </p>
        )}
        {campaign && detail.data && (isSameSku ? (
          <DrawerProductList
            key={`same-${campaign.id}-${sameSkuRule.step}`}
            title="选择同款商品"
            quantityHint={sameSkuRule.hint}
            page={detail.data.main.total > 0 ? detail.data.main : detail.data.benefit}
            sku={sku}
            onPage={detail.data.main.total > 0 ? setMainPage : setBenefitPage}
            onAdd={add}
            actionLabel="加入购物车"
            defaultQty={sameSkuRule.defaultQty}
            step={sameSkuRule.step}
            inCartQty={(entry) => current.get(identity(entry.productId, entry.variantId)) ?? 0}
          />
        ) : <>
          {detail.data.main.total > 0 && <DrawerProductList
            key={`main-${campaign.id}`}
            title="选择主品"
            quantityHint={unitRule.hint}
            page={detail.data.main}
            sku={sku}
            onPage={setMainPage}
            onAdd={add}
            actionLabel="加入购物车"
            defaultQty={unitRule.defaultQty}
            step={unitRule.step}
            inCartQty={(entry) => current.get(identity(entry.productId, entry.variantId)) ?? 0}
          />}
          {(detail.data.benefit.total > 0 || detail.data.main.total === 0) && <DrawerProductList
            key={`benefit-${campaign.id}-${benefitRule.step}-${isWholeGroupBenefit ? 'group' : 'unit'}`}
            title={benefitSectionTitle}
            quantityHint={benefitHint}
            page={detail.data.benefit}
            sku={sku}
            onPage={setBenefitPage}
            benefitMode
            quotaFor={quotaForEntry}
            onAdd={add}
            onSetCartQty={setBenefitCartQuantity}
            onCancel={(entry) => cancelItemByIdentity(entry.productId, entry.variantId, entry.catalogNumber)}
            actionLabel={benefitActionLabel}
            selectedActionLabel={benefitSelectedLabel}
            limitReachedLabel={benefitLimitLabel}
            buttonVariant="secondary"
            defaultQty={benefitRule.defaultQty}
            step={benefitRule.step}
            wholeGroupLocked={isWholeGroupBenefit}
            inCartQty={(entry) => current.get(identity(entry.productId, entry.variantId)) ?? 0}
          />}
        </>)}
      </div>
      <footer className={styles.drawerFooterWrap}>
        {(addedMains.length > 0 || addedBenefits.length > 0) && <div className={styles.drawerCartSummary} aria-label="已加入本活动商品">
          {addedMains.length > 0 && <div className={styles.drawerCartRow}>
            <span className={styles.meta}>已加主品：</span>
            {addedMains.map((m) => (
              <span key={`m-${m.catalogNumber}`} className={styles.drawerCartChip} title={m.name}>
                {m.catalogNumber} × {m.quantity}
                <button
                  type="button"
                  className={styles.chipRemove}
                  onClick={() => cancelItemByIdentity(m.productId, m.variantId, m.catalogNumber, m.cartKey)}
                  aria-label={`移除主品 ${m.catalogNumber}`}>
                  ×
                </button>
              </span>
            ))}
          </div>}
          {addedBenefits.length > 0 && <div className={styles.drawerCartRow}>
            <span className={styles.meta}>{benefitAddedLabel}</span>
            {addedBenefits.map((b) => (
              <span key={`b-${b.catalogNumber}`} className={styles.drawerCartChip} title={b.name}>
                {b.catalogNumber} × {b.quantity}
                <button
                  type="button"
                  className={styles.chipRemove}
                  onClick={() => cancelItemByIdentity(b.productId, b.variantId, b.catalogNumber, b.cartKey)}
                  aria-label={`取消已选 ${b.catalogNumber}`}>
                  ×
                </button>
              </span>
            ))}
          </div>}
        </div>}
        <div className={styles.drawerFooter}>
          <span role="status" className={notice ? styles.footerNotice : styles.meta}>{notice}</span>
          <Link href="/cart" className={styles.cartLink}>查看购物车</Link>
        </div>
      </footer>
    </div>
  </dialog>;
}
