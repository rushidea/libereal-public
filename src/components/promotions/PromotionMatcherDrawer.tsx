'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { getProductCartKey, useCart, type ProductCartItem } from '@/context/CartContext';
import type { HubBoundProduct, HubCartBinding, HubDetail, HubPage } from '@/lib/unified-promotion-hub-types';
import { usePromotionPreview } from './usePromotionPreview';
import { HubPagination, HubRequestError } from './PromotionHubCampaigns';
import { formatHubPeriod, hubApiUrl, hubProductToCartProduct, useHubRequest } from './promotion-hub-client';
import styles from './promotion-hub.module.css';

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

export function incrementDrawerQuantity(current: number, step: number): number {
  const safe = Math.max(1, Math.min(MAX_DRAWER_QTY, Math.floor(current) || 1));
  if (step <= 1) return Math.min(MAX_DRAWER_QTY, safe + 1);
  return Math.min(MAX_DRAWER_QTY, (Math.floor(safe / step) + 1) * step);
}

export function decrementDrawerQuantity(current: number, step: number): number {
  const safe = Math.max(1, Math.min(MAX_DRAWER_QTY, Math.floor(current) || 1));
  if (step <= 1) return Math.max(1, safe - 1);
  return Math.max(step, (Math.ceil(safe / step) - 1) * step);
}

function clampDrawerQuantity(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(MAX_DRAWER_QTY, parsed);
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
  allowed,
  actionLabel,
  buttonVariant = 'primary',
  defaultQty,
  step,
  inCartQty,
}: {
  title: string;
  quantityHint: string;
  page: HubPage<HubBoundProduct>;
  sku: string;
  onPage: (page: number) => void;
  onAdd: (entry: HubBoundProduct, quantity: number) => void;
  allowed?: (entry: HubBoundProduct) => boolean;
  actionLabel: string;
  buttonVariant?: 'primary' | 'secondary';
  defaultQty: number;
  step: number;
  inCartQty?: (entry: HubBoundProduct) => number;
}) {
  const [draftQty, setDraftQty] = useState<Record<string, string>>({});
  const minSteppable = step > 1 ? step : 1;

  const getRowQty = (rowKey: string): number => {
    const raw = draftQty[rowKey];
    if (raw === undefined) return defaultQty;
    return clampDrawerQuantity(raw, defaultQty);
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
        const eligible = allowed?.(item) ?? true;
        const qtyInCart = inCartQty?.(item) ?? 0;
        const reason = !item.inStock ? '暂时缺货' : item.requiresInquiry ? '请先询价' : !item.canAdd ? '暂不可加购'
          : !eligible ? '请先配齐主品' : '';
        const inputValue = draftQty[rowKey] ?? String(defaultQty);
        const numericQty = getRowQty(rowKey);

        return <li key={rowKey} className={focused ? styles.focusedSku : undefined}>
          <div className={styles.drawerItemInfo}>
            <div className={styles.drawerItemTop}>
              <span className={styles.code}>{item.catalogNumber}</span>
              <span className={styles.meta}>{item.brand}</span>
              {qtyInCart > 0 && <span className={styles.inCartBadge}>已加 {qtyInCart} 件</span>}
            </div>
            <strong>{item.name}</strong>
            {(item.spec || item.salesUnit) && <span className={styles.meta}>{[item.spec, item.salesUnit].filter(Boolean).join(' · ')}</span>}
            {!item.inStock && <span className={styles.outOfStock}>暂时缺货</span>}
            {item.inStock && item.displayPrice?.hasPrice && <span className={styles.meta}>常规价 {money.format(item.displayPrice.salePrice)}</span>}
          </div>
          <div className={styles.buyControl}>
            {reason ? (
              <button type="button" disabled className={styles.disabledAction}
                aria-label={`${reason}：${item.catalogNumber}`}>
                {reason}
              </button>
            ) : <>
              <div className={styles.stepper}>
                <button
                  type="button"
                  disabled={numericQty <= minSteppable}
                  onClick={() => setRowQty(rowKey, decrementDrawerQuantity(numericQty, step))}
                  aria-label={step > 1 ? `减少一套（${step} 件）：${item.catalogNumber}` : `减少数量：${item.catalogNumber}`}>
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={inputValue}
                  aria-label={`${item.catalogNumber} 数量（件）`}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, '').slice(0, 3);
                    setDraftQty((prev) => ({ ...prev, [rowKey]: digits }));
                  }}
                  onBlur={() => setRowQty(rowKey, clampDrawerQuantity(inputValue, defaultQty))}
                />
                <button
                  type="button"
                  disabled={numericQty >= MAX_DRAWER_QTY}
                  onClick={() => setRowQty(rowKey, incrementDrawerQuantity(numericQty, step))}
                  aria-label={step > 1 ? `增加一套（${step} 件）：${item.catalogNumber}` : `增加数量：${item.catalogNumber}`}>
                  +
                </button>
              </div>
              <button
                type="button"
                className={buttonVariant === 'secondary' ? styles.secondaryAction : styles.primary}
                onClick={() => onAdd(item, numericQty)}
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
  const ordinaryByKey = new Map<string, { catalogNumber: string; name: string; quantity: number }>();
  for (const { product, quantity } of ordinary) {
    const key = identity(product.id, product.variantId ?? null);
    current.set(key, (current.get(key) ?? 0) + quantity);
    const prev = ordinaryByKey.get(key);
    ordinaryByKey.set(key, {
      catalogNumber: product.catalogNumber || prev?.catalogNumber || product.id,
      name: product.name || prev?.name || '',
      quantity: (prev?.quantity ?? 0) + quantity,
    });
  }

  const campaign = detail.data?.campaign;
  const groups = campaign?.definition.groups ?? [];
  const qualifiers = groups.filter(({ role }) => role !== 'benefit');
  const qualifierGroupKeys = new Set(qualifiers.map((g) => g.key));
  const benefitGroupKeys = new Set(groups.filter(({ role }) => role === 'benefit').map((g) => g.key));
  const freeQuantity = campaign?.definition.freeQuantity ?? 0;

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
  const combined = new Map<string, number>();
  const addedMainsMap = new Map<string, { catalogNumber: string; name: string; quantity: number }>();
  const addedBenefitsMap = new Map<string, { catalogNumber: string; name: string; quantity: number }>();
  for (const { productId, variantId, groupKey } of bindingMap.values()) {
    const key = identity(productId, variantId);
    const quantity = current.get(key) ?? 0;
    if (quantity <= 0) continue;
    byGroup.set(groupKey, (byGroup.get(groupKey) ?? 0) + quantity);
    combined.set(groupKey, Math.max(combined.get(groupKey) ?? 0, quantity));
    const entry = ordinaryByKey.get(key);
    if (entry) {
      if (qualifierGroupKeys.has(groupKey)) addedMainsMap.set(key, entry);
      if (benefitGroupKeys.has(groupKey)) addedBenefitsMap.set(key, entry);
    }
  }

  const addedMains = [...addedMainsMap.values()];
  const addedBenefits = [...addedBenefitsMap.values()];
  const needed = (group: typeof qualifiers[number]) => group.quantity - (group.role === 'qualifier-and-benefit' ? freeQuantity : 0);
  const groupProgress = (group: typeof qualifiers[number]) => (group.role === 'qualifier-and-benefit' ? combined : byGroup).get(group.key) ?? 0;
  const allowed = (entry: HubBoundProduct) => Boolean(campaign) && qualifiers.every((group) => group.role === 'qualifier-and-benefit'
    ? (current.get(identity(entry.productId, entry.variantId)) ?? 0) >= needed(group)
    : groupProgress(group) >= needed(group));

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
  const benefitAddedLabel = isGift ? '已加赠品：' : '已加换购：';

  function add(entry: HubBoundProduct, count: number) {
    if (!entry.canAdd) return;
    const safeCount = Math.max(1, Math.min(MAX_DRAWER_QTY, Math.floor(count) || 1));
    setAddedBindings((prev) => ({
      ...prev,
      [`${identity(entry.productId, entry.variantId)}|${entry.groupKey}`]: {
        productId: entry.productId,
        variantId: entry.variantId,
        groupKey: entry.groupKey,
      },
    }));
    const payload = hubProductToCartProduct(entry);
    // Keep CartContext addItem contract; CartContext batches functional updates and debounces DB sync.
    void getProductCartKey(payload);
    for (let i = 0; i < safeCount; i += 1) cart.addItem(payload);
    setNotice(`已加入 ${entry.catalogNumber} × ${safeCount}`);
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
            key={`benefit-${campaign.id}`}
            title={benefitSectionTitle}
            quantityHint={unitRule.hint}
            page={detail.data.benefit}
            sku={sku}
            onPage={setBenefitPage}
            allowed={allowed}
            onAdd={add}
            actionLabel={benefitActionLabel}
            buttonVariant="secondary"
            defaultQty={unitRule.defaultQty}
            step={unitRule.step}
            inCartQty={(entry) => current.get(identity(entry.productId, entry.variantId)) ?? 0}
          />}
        </>)}
      </div>
      <footer className={styles.drawerFooterWrap}>
        {(addedMains.length > 0 || addedBenefits.length > 0) && <div className={styles.drawerCartSummary} aria-label="已加入本活动商品">
          {addedMains.length > 0 && <div className={styles.drawerCartRow}>
            <span className={styles.meta}>已加主品：</span>
            {addedMains.map((m) => <span key={`m-${m.catalogNumber}`} className={styles.drawerCartChip} title={m.name}>{m.catalogNumber} × {m.quantity}</span>)}
          </div>}
          {addedBenefits.length > 0 && <div className={styles.drawerCartRow}>
            <span className={styles.meta}>{benefitAddedLabel}</span>
            {addedBenefits.map((b) => <span key={`b-${b.catalogNumber}`} className={styles.drawerCartChip} title={b.name}>{b.catalogNumber} × {b.quantity}</span>)}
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
