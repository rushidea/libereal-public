'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { getProductCartKey, useCart, type ProductCartItem } from '@/context/CartContext';
import type { Product } from '@/types/Product';
import type { HubBoundProduct, HubCartBinding, HubDetail, HubPage } from '@/lib/unified-promotion-hub-types';
import { usePromotionPreview } from './usePromotionPreview';
import { HubPagination, HubRequestError } from './PromotionHubCampaigns';
import { describeBenefit, describeThreshold, formatHubPeriod, hubApiUrl, hubProductToCartProduct, useHubRequest } from './promotion-hub-client';
import styles from './promotion-hub.module.css';

const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
type DrawerProps = { hub: string; campaignId: string; sku: string; onClose: () => void };

function candidateCart(items: ProductCartItem[], product: Product) {
  const key = getProductCartKey(product);
  const index = items.findIndex((item) => !item.addon && getProductCartKey(item.product) === key);
  if (index < 0) return { items: [...items, { product, quantity: 1 }], index: items.length };
  return { items: items.map((item, i) => i === index ? { ...item, product, quantity: item.quantity + 1 } : item), index };
}

function identity(productId: string, variantId: string | null) {
  return JSON.stringify([productId, variantId]);
}

function DrawerProductList({ title, page, sku, onPage, onSelect, allowed, benefit, inCartQty }: {
  title: string; page: HubPage<HubBoundProduct>; sku: string; onPage: (page: number) => void;
  onSelect: (entry: HubBoundProduct) => void; allowed?: (entry: HubBoundProduct) => boolean; benefit?: boolean;
  inCartQty?: (entry: HubBoundProduct) => number;
}) {
  return <section className={styles.drawerSection} aria-label={title}>
    <div className={styles.sectionRow}><h3>{title}</h3><span className={styles.meta}>{page.total} 款</span></div>
    {page.items.length === 0 ? <p className={styles.meta}>没有符合条件的商品。</p> : <ul className={styles.drawerProducts}>
      {page.items.map((item) => {
        const focused = Boolean(sku) && item.catalogNumber.toLowerCase() === sku.toLowerCase();
        const eligible = allowed?.(item) ?? true;
        const qty = inCartQty?.(item) ?? 0;
        const reason = !item.inStock ? '暂时缺货' : item.requiresInquiry ? '请先询价' : !item.canAdd ? '暂不可加购'
          : !eligible ? '请先配齐主品' : '';
        return <li key={identity(item.productId, item.variantId) + item.groupKey} className={focused ? styles.focusedSku : undefined}>
          <div>
            <div>
              <span className={styles.code}>{item.catalogNumber}</span>{' '}
              <span className={styles.meta}>{item.brand}</span>
              {qty > 0 && <> <span className={styles.inCartBadge}>已加 {qty} 件</span></>}
            </div>
            <strong>{item.name}</strong>
            {(item.spec || item.salesUnit) && <span className={styles.meta}>{[item.spec, item.salesUnit].filter(Boolean).join(' · ')}</span>}
            {!item.inStock && <span className={styles.outOfStock}>暂时缺货</span>}
            {item.displayPrice?.hasPrice && <span className={styles.meta}>常规展示价 {money.format(item.displayPrice.salePrice)}</span>}
          </div>
          <button type="button" disabled={Boolean(reason)} onClick={() => onSelect(item)}
            aria-label={`${reason || (benefit ? '核算权益' : '加入主品')}：${item.catalogNumber}`}>
            {reason || (benefit ? '核算权益' : '加入主品')}
          </button>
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
  const [pendingItem, setPendingItem] = useState<HubBoundProduct | null>(null);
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
  const detailParams = new URLSearchParams({ skuQ: search.trim(), focusSku: sku, mainPage: String(mainPage),
    benefitPage: String(benefitPage), pageSize: '12' });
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

  // Merge server-matched bindings with already-loaded drawer items and locally added items for instant UI feedback.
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
  const existingQuote = usePromotionPreview(items, cart.promotionViewerKey, { ...quoteOptions, enabled: Boolean(campaign) });
  const pending = pendingItem?.canAdd && allowed(pendingItem) ? candidateCart(items, hubProductToCartProduct(pendingItem)) : undefined;
  const quote = usePromotionPreview(pending?.items ?? [], cart.promotionViewerKey, { ...quoteOptions, enabled: Boolean(pending) });
  const lineOffers = pending ? quote.linePromotions?.[pending.index] ?? [] : [];
  const targetOffer = lineOffers.some(({ id, role }) => id === campaignId && role === 'benefit');
  const bands = targetOffer && pending && lineOffers.every(({ id, role }) => role !== 'benefit' || id === campaignId)
    ? quote.serverLineBands?.[pending.index] : undefined;
  const candidateTotal = pending ? quote.serverLineTotals?.[pending.index] : undefined;
  const stockProblem = quote.errorCode === 'UNIFIED_PRODUCT_OUT_OF_STOCK' ? '部分商品已缺货，请调整购物车后重新核算。'
    : quote.errorCode === 'UNIFIED_INSUFFICIENT_STOCK' ? '库存不足以加入当前数量，请调整购物车后重新核算。' : '';
  const canConfirm = Boolean(pending && !quote.loading && !quote.errorCode && candidateTotal != null);

  function add(entry: HubBoundProduct) {
    if (!entry.canAdd) return;
    setAddedBindings((prev) => ({
      ...prev,
      [`${identity(entry.productId, entry.variantId)}|${entry.groupKey}`]: {
        productId: entry.productId,
        variantId: entry.variantId,
        groupKey: entry.groupKey,
      },
    }));
    cart.addItem(hubProductToCartProduct(entry));
    setPendingItem(null);
    setNotice(`已加入 ${entry.catalogNumber}`);
  }

  return <dialog ref={dialog} className={styles.drawer} aria-labelledby="promotion-matcher-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.drawerBody}>
      <header className={styles.drawerHeader}>
        <div><h2 id="promotion-matcher-title">{campaign?.title ?? '配对 / 加购'}</h2>
          {campaign && <p className={styles.meta}>{formatHubPeriod(campaign)}</p>}</div>
        <button type="button" ref={closeButton} onClick={onClose} aria-label="关闭活动抽屉">关闭</button>
      </header>
      <div className={styles.drawerContent}>
        {!ready && <p className={styles.state} role="status">
          {cart.promotionIdentityError ? '暂时无法确认登录身份。' : '正在核对登录身份…'}
        </p>}
        {detail.error && <HubRequestError error={detail.error} retry={detail.retry} />}
        {ready && detail.error !== 404 && <div className={styles.searchbar}>
          <label className={styles.srOnly} htmlFor="promotion-matcher-sku">在本活动搜索货号或品名</label>
          <input id="promotion-matcher-sku" placeholder="在本活动搜索货号或品名" value={search}
            maxLength={120} onChange={(event) => { setSearch(event.target.value); setMainPage(1); setBenefitPage(1); }} />
          {search && <button type="button" onClick={() => { setSearch(''); setMainPage(1); setBenefitPage(1); }}>清除</button>}
        </div>}
        {detail.loading && <p className={styles.state} role="status">正在加载活动商品…</p>}
        {campaign && detail.data && <>
          <section className={styles.progress} aria-label="购物车配对进度">
            <strong>{describeThreshold(campaign.definition)}</strong>
            <span>{describeBenefit(campaign.definition)}，以购物车核算为准</span>
            {matched.error && <HubRequestError error={matched.error} retry={matched.retry} />}
            {!matched.error && qualifiers.map((group, index) =>
              <span key={group.key}>{group.role === 'qualifier-and-benefit' ? '同一规格主品' : qualifiers.length === 1 ? '购物车主品' : `第 ${index + 1} 组主品`}
                {' '}{Math.min(groupProgress(group), needed(group))} / {needed(group)} {group.unit}
                {matched.loading ? '（同步中…）' : ''}</span>)}
            {(addedMains.length > 0 || addedBenefits.length > 0) && <div className={styles.drawerCartSummary} aria-label="已加入本活动商品">
              {addedMains.length > 0 && <div className={styles.drawerCartRow}>
                <span className={styles.meta}>已加主品：</span>
                {addedMains.map((m) => <span key={`m-${m.catalogNumber}`} className={styles.drawerCartChip} title={m.name}>{m.catalogNumber} × {m.quantity}</span>)}
              </div>}
              {addedBenefits.length > 0 && <div className={styles.drawerCartRow}>
                <span className={styles.meta}>已加赠品/换购：</span>
                {addedBenefits.map((b) => <span key={`b-${b.catalogNumber}`} className={styles.drawerCartChip} title={b.name}>{b.catalogNumber} × {b.quantity}</span>)}
              </div>}
            </div>}
            {!!existingQuote.appliedGroups?.some(({ id }) => id === campaignId) && <span>购物车已应用此活动</span>}
          </section>
          {detail.data.main.total > 0 && <DrawerProductList title="选择主品" page={detail.data.main} sku={sku}
            onPage={setMainPage} onSelect={add} inCartQty={(entry) => current.get(identity(entry.productId, entry.variantId)) ?? 0} />}
          <DrawerProductList title="选择赠品 / 换购" page={detail.data.benefit} sku={sku} onPage={setBenefitPage}
            allowed={allowed} benefit onSelect={(entry) => { setPendingItem(entry); setNotice(''); }}
            inCartQty={(entry) => current.get(identity(entry.productId, entry.variantId)) ?? 0} />
        </>}
        {pendingItem && <section className={styles.candidate} aria-label="权益核算">
          <h3>权益核算 · {pendingItem.catalogNumber}</h3>
          {!pending ? <p>请先配齐主品，再核算该权益。</p>
            : quote.loading ? <p role="status">正在核算加入后的价格…</p>
              : stockProblem ? <p role="alert">{stockProblem}</p>
              : candidateTotal == null ? <p role="alert">暂时无法核算优惠。<button type="button" onClick={quote.retry}>重试核算</button></p>
              : bands?.length ? <p>加入后该商品小计 {money.format(candidateTotal)}{' '}
                （{bands.map(({ quantity, unitPrice }) => `${quantity} × ${money.format(unitPrice)}`).join(' + ')}）</p>
                : targetOffer ? <p>此活动已参与报价，购物车可查看完整价格。</p>
                  : <p>本次报价暂未应用该权益，加入后可在购物车继续配对。</p>}
          <div className={styles.filters}>
            <button type="button" onClick={() => setPendingItem(null)}>取消</button>
            <button type="button" className={styles.primary} disabled={!canConfirm}
              onClick={() => { if (canConfirm) add(pendingItem); }}>{targetOffer ? '确认加入购物车' : '加入购物车'}</button>
          </div>
        </section>}
      </div>
      <footer className={styles.drawerFooter}>
        <span role="status">{notice}</span>
        <Link href="/cart">查看购物车</Link>
      </footer>
    </div>
  </dialog>;
}
