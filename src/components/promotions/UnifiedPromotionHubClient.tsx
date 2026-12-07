'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import {
  HUB_DOMAINS, HUB_DOMAIN_KEYWORDS, readHubListParams,
  type HubCampaignCard, type HubConfig, type HubDomain, type HubFilters, type HubListResponse, type HubProduct, type HubProductCard,
} from '@/lib/unified-promotion-hub-types';
import {
  CampaignActionButton, CampaignHighlights, DomainIcon, HubPagination, HubRequestError, PromotionPairedTable,
  type DirectAddHandler,
} from './PromotionHubCampaigns';
import { PromotionMatcherDrawer } from './PromotionMatcherDrawer';
import { describeBenefit, describeThreshold, hubApiUrl, hubProductToCartProduct, useHubRequest } from './promotion-hub-client';
import styles from './promotion-hub.module.css';

type OpenCampaign = (id: string, sku?: string) => void;
const domains = Object.entries(HUB_DOMAINS) as Array<[HubDomain, string]>;

function changeSearch(values: Record<string, string>, replace = false) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href === window.location.href) return;
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}

function listSearch(filters: HubFilters) {
  const search = new URLSearchParams();
  for (const key of ['q', 'brand', 'domain', 'subcategory', 'type'] as const) {
    if (filters[key]) search.set(key, filters[key]);
  }
  if (filters.inStock) search.set('inStock', '1');
  return search;
}

function CampaignParticipation({ campaign, product, query, onOpen, onDirectAdd, justAddedId }: {
  campaign: HubCampaignCard; product: HubProductCard; query: string;
  onOpen: OpenCampaign; onDirectAdd: DirectAddHandler; justAddedId?: string;
}) {
  const participation = campaign.participation;
  const exact = participation?.identities.find(({ catalogNumber }) => catalogNumber.toLowerCase() === query.toLowerCase());
  const representative = participation?.identities.find(({ catalogNumber, variantId }) =>
    variantId === product.variantId && catalogNumber === product.catalogNumber);
  const focus = exact ?? representative ?? participation?.identities[0];
  const roleNames = (exact?.roles ?? participation?.roles)?.map((role) => role === 'main' ? '主品' : '权益');
  const directMain = campaign.type === 'same-sku-1yuan' && (exact?.roles ?? participation?.roles)?.includes('main');
  return <li>
    <div><strong>{campaign.title}</strong>
      <span className={styles.meta}>{describeThreshold(campaign.definition)} · {describeBenefit(campaign.definition)}</span>
      <div className={styles.badges}>
        {roleNames?.map((role) => <span className={styles.badge} key={role}>该货号作{role}</span>)}
      </div>
    </div>
    <CampaignActionButton campaign={campaign} onOpen={onOpen} onDirectAdd={onDirectAdd}
      directProduct={directMain ? product : focus ? { ...product, catalogNumber: focus.catalogNumber, variantId: focus.variantId } : null}
      justAdded={justAddedId === campaign.id} />
  </li>;
}

function ExpandedProductCampaigns({ hub, filters, product, onOpen, onDirectAdd, justAddedId, panelId }: {
  hub: string; filters: HubFilters; product: HubProductCard;
  onOpen: OpenCampaign; onDirectAdd: DirectAddHandler; justAddedId?: string; panelId: string;
}) {
  const [page, setPage] = useState(1);
  const search = listSearch(filters);
  search.set('view', 'promos');
  search.set('productId', product.productId);
  search.set('page', String(page));
  search.set('pageSize', '12');
  const list = useHubRequest<HubListResponse>(hubApiUrl(hub, search));
  return <div id={panelId}>
    {list.loading && <p role="status" className={styles.meta}>正在加载可选活动…</p>}
    {list.error && <HubRequestError error={list.error} retry={list.retry} />}
    {list.data && <>
      <ul className={styles.participations}>
        {list.data.promotions.items.map((campaign) => <CampaignParticipation key={campaign.id} campaign={campaign}
          product={product} query={filters.q} onOpen={onOpen} onDirectAdd={onDirectAdd} justAddedId={justAddedId} />)}
      </ul>
      <HubPagination page={list.data.promotions} onPage={setPage} label={`${product.catalogNumber} 活动分页`} />
    </>}
  </div>;
}

function ProductGroupCard({ hub, filters, product, onOpen, onDirectAdd, justAddedId }: {
  hub: string; filters: HubFilters; product: HubProductCard;
  onOpen: OpenCampaign; onDirectAdd: DirectAddHandler; justAddedId?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return <article className={styles.productGroup}>
    <div className={styles.productGroupHeader}>
      <div>
        <div className={styles.badges}>
          <span className={styles.code}>{product.catalogNumber}</span>
          <span className={styles.meta}>{product.brand}</span>
          {!product.inStock && <span className={styles.outOfStock}>暂时缺货</span>}
        </div>
        <h3>{product.name}</h3>
        {(product.spec || product.salesUnit) && <p className={styles.meta}>{[product.spec, product.salesUnit].filter(Boolean).join(' · ')}</p>}
      </div>
      <button type="button" className={styles.chip} aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
        onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起可选活动' : `该货号享 ${product.promoCount} 项可选`}
      </button>
    </div>
    {expanded ? <ExpandedProductCampaigns hub={hub} filters={filters} product={product}
      onOpen={onOpen} onDirectAdd={onDirectAdd} justAddedId={justAddedId} panelId={panelId} />
      : <ul className={styles.participations}>
        {product.campaigns.map((campaign) => <CampaignParticipation key={campaign.id} campaign={campaign}
          product={product} query={filters.q} onOpen={onOpen} onDirectAdd={onDirectAdd} justAddedId={justAddedId} />)}
      </ul>}
  </article>;
}

export function UnifiedPromotionHubClient({ hub }: { hub: HubConfig }) {
  const cart = useCart();
  const ready = cart.promotionIdentityReady && !cart.promotionIdentityError;
  return <HubForViewer hub={hub} ready={ready} identityError={cart.promotionIdentityError}
    key={JSON.stringify([hub.key, ready, cart.promotionViewerKey])} />;
}

function HubForViewer({ hub, ready, identityError }: { hub: HubConfig; ready: boolean; identityError: boolean }) {
  const cart = useCart();
  const location = useSearchParams();
  const browse = readHubListParams(new URLSearchParams(location.toString()));
  const typed = location.get('q') ?? '';
  const searchable = Array.from(browse.q).length >= 2;
  const choice = location.get('view');
  const atProducts = choice === 'products' || (choice !== 'promos' && searchable);
  const domain = browse.domain || 'reagents';
  const filters = { ...browse, q: searchable ? browse.q : '', domain: atProducts ? '' as const : domain,
    subcategory: atProducts ? '' : browse.subcategory };
  const listing = listSearch(filters);
  listing.set('view', atProducts ? 'products' : 'promos');
  listing.set('page', String(browse.page));
  listing.set('pageSize', '16');
  if (!atProducts) listing.set('facets', '1');
  const results = useHubRequest<HubListResponse>(ready ? hubApiUrl(hub.key, listing) : '', searchable ? 180 : 0);
  const spotParams = listSearch({ ...filters, q: '', domain: '', subcategory: '', type: '' });
  spotParams.set('view', 'promos');
  spotParams.set('spotlight', '1');
  spotParams.set('pageSize', '24');
  const spotlight = useHubRequest<HubListResponse>(atProducts || !ready ? '' : hubApiUrl(hub.key, spotParams));
  const campaignId = (location.get('promo') ?? '').slice(0, 128);
  const sku = (location.get('sku') ?? '').slice(0, 120);
  const activeFacet = results.data?.facets.find((facet) => facet.domain === domain);
  const [showAllOneYuan, setShowAllOneYuan] = useState(false);
  const [justAddedId, setJustAddedId] = useState('');
  const [toastText, setToastText] = useState('');
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (feedbackTimer.current) clearTimeout(feedbackTimer.current); }, []);

  function narrow(values: Record<string, string>) {
    changeSearch({ ...values, page: '' });
  }

  const open: OpenCampaign = (id, targetSku) => changeSearch({ promo: id, sku: targetSku ?? '' });
  const directAdd: DirectAddHandler = (product: HubProduct, quantity: number, targetCampaignId: string) => {
    if (!product.canAdd || quantity <= 0) return;
    const item = hubProductToCartProduct(product);
    for (let i = 0; i < quantity; i++) cart.addItem(item);
    setJustAddedId(targetCampaignId);
    setToastText(`已直接加购 ${product.catalogNumber} × ${quantity}（含第 2 件 ¥1）`);
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => { setJustAddedId(''); setToastText(''); }, 3200);
  };
  const keywords = HUB_DOMAIN_KEYWORDS[domain];
  const oneYuanItems = spotlight.data?.promotions.items ?? [];
  const oneYuanTotal = spotlight.data?.promotions.total ?? oneYuanItems.length;
  const visibleOneYuan = showAllOneYuan ? oneYuanItems : oneYuanItems.slice(0, 3);
  const categoryPanel = (content: ReactNode) => <div id="promotion-domain-panel" role="tabpanel" tabIndex={0}
    aria-labelledby={`promotion-domain-${domain}`}>{content}</div>;

  return <main className={styles.hub}>
    <nav aria-label="面包屑" className={styles.breadcrumb}><Link href="/">首页</Link><span aria-hidden="true">/</span>
      <Link href="/promotions">促销活动</Link><span aria-hidden="true">/</span><span aria-current="page">{hub.title}</span></nav>
    <header className={styles.hero}>
      <div>
        <h1>{hub.title}</h1>
        <p className={styles.meta}>
          {hub.description ?? `${hub.brands.map((b) => b.label ?? b.name).join(' / ')} 常买试剂与耗材直降加购，选中商品一键加车`}
        </p>
      </div>
      <div className={styles.filters}>
        <div className={styles.searchbar}>
          <label htmlFor="promotion-hub-search" className={styles.srOnly}>搜索货号或常买产品</label>
          <input id="promotion-hub-search" type="search" value={typed} maxLength={120}
            placeholder="搜货号或常买产品（如 离心管 / PCR Mix / 培养基）"
            onChange={(event) => changeSearch({ q: event.target.value, view: '', page: '' }, true)} />
        </div>
        <label className={styles.select}><span className={styles.srOnly}>品牌</span>
          <select value={browse.brand} onChange={(event) => narrow({ brand: event.target.value, subcategory: '' })}>
            <option value="">全部品牌</option>
            {hub.brands.map(({ name, label }) => <option key={name} value={label ?? name}>{label ?? name}</option>)}
            <option value="external">组合内其他品牌</option>
          </select>
        </label>
        <label className={styles.checkbox}><input type="checkbox" checked={browse.inStock}
          onChange={(event) => narrow({ inStock: event.target.checked ? '1' : '', subcategory: '' })} />仅看有货</label>
      </div>
      <div className={styles.keywordStrip} aria-label="常买产品快搜">
        <span className={styles.keywordLabel}>常买产品快搜：</span>
        <button type="button" className={styles.kwChip} aria-pressed={!typed}
          onClick={() => narrow({ q: '', view: atProducts ? 'products' : 'promos', subcategory: '' })}>全部</button>
        {keywords.map((kw) => <button key={kw} type="button" className={styles.kwChip} aria-pressed={typed === kw}
          onClick={() => narrow({ q: kw, view: atProducts ? 'products' : 'promos', domain, subcategory: '' })}>{kw}</button>)}
      </div>
      {typed && !searchable && <p className={styles.meta}>输入至少两个字符即可搜索。</p>}
      {!ready && <p className={styles.meta} role="status">{identityError ? '暂时无法确认登录身份。' : '正在核对登录身份…'}</p>}
      <div className={styles.mode} aria-label="浏览方式">
        <button type="button" aria-pressed={!atProducts} onClick={() => narrow({ view: 'promos' })}>按分类看活动</button>
        <button type="button" aria-pressed={atProducts} onClick={() => narrow({ view: 'products' })}>按货号看优惠</button>
      </div>
    </header>

    {!atProducts && (spotlight.loading || oneYuanItems.length > 0 || spotlight.error) && <section className={styles.section} aria-labelledby="promotion-spotlight">
      <div className={styles.sectionRow}>
        <div>
          <h2 id="promotion-spotlight">热门产品 + 1元多得一件</h2>
          <p className={styles.meta}>买常规包装同款，第 2 件仅需 ¥1</p>
        </div>
        {oneYuanTotal > 3 && <button type="button" className={styles.chip} aria-expanded={showAllOneYuan}
          onClick={() => setShowAllOneYuan(!showAllOneYuan)}>
          {showAllOneYuan ? '收起部分 ↑' : `查看全部 ${oneYuanTotal} 项 →`}
        </button>}
      </div>
      {spotlight.loading && <p className={styles.state} role="status">正在加载 1 元加购活动…</p>}
      {spotlight.error && <HubRequestError error={spotlight.error} retry={spotlight.retry} />}
      {spotlight.data && oneYuanItems.length > 0 && <div className={styles.spotlight}>
        <CampaignHighlights items={visibleOneYuan} onOpen={open} onDirectAdd={directAdd} justAddedId={justAddedId} />
      </div>}
    </section>}

    {!atProducts && <section className={styles.section} aria-label="按实验领域看活动">
      <div className={styles.tabs} role="tablist" aria-label="实验领域">
        {domains.map(([key, title], index) => <button type="button" id={`promotion-domain-${key}`} key={key}
          role="tab" aria-selected={key === domain} tabIndex={key === domain ? 0 : -1} aria-controls="promotion-domain-panel"
          onClick={() => narrow({ domain: key, subcategory: '', q: '', view: 'promos' })}
          onKeyDown={(event) => {
            const next = event.key === 'ArrowRight' ? (index + 1) % domains.length
              : event.key === 'ArrowLeft' ? (index + domains.length - 1) % domains.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? domains.length - 1 : -1;
            if (next < 0) return;
            event.preventDefault();
            const [target] = domains[next];
            narrow({ domain: target, subcategory: '', q: '', view: 'promos' });
            document.getElementById(`promotion-domain-${target}`)?.focus();
          }}>
          <DomainIcon domain={key} />
          {title}
        </button>)}
      </div>
      {categoryPanel(<>
        {results.loading && <p className={styles.state} role="status">正在加载活动…</p>}
        {results.error && <HubRequestError error={results.error} retry={results.retry} />}
        {!!results.data?.recommended.length && <section className={styles.section} aria-labelledby="promotion-recommended">
          <h2 id="promotion-recommended">热门活动推荐</h2>
          <div className={styles.recommendations}>
            <CampaignHighlights items={results.data.recommended} onOpen={open} onDirectAdd={directAdd} justAddedId={justAddedId} />
          </div>
        </section>}
        <div className={styles.filters} aria-label="产品子分类" style={{ marginBlockStart: '18px' }}>
          <button type="button" className={`${styles.chip} ${styles.subPill}`} aria-pressed={!filters.subcategory}
            onClick={() => narrow({ subcategory: '' })}>全部{activeFacet ? `（${activeFacet.count}）` : ''}</button>
          {activeFacet?.subcategories.map(({ name, count }) => <button type="button" key={name}
            className={`${styles.chip} ${styles.subPill}`} aria-pressed={filters.subcategory === name}
            onClick={() => narrow({ subcategory: name })}>{name}（{count}）</button>)}
        </div>
        {results.data && <section className={styles.section} aria-label="当前分类活动明细">
          {results.data.promotions.items.length
            ? <PromotionPairedTable items={results.data.promotions.items} onOpen={open} onDirectAdd={directAdd} justAddedId={justAddedId} />
            : <p className={styles.state}>当前没有符合筛选条件的活动。</p>}
          <HubPagination page={results.data.promotions} label="活动分页" onPage={(value) => changeSearch({ page: String(value) })} />
        </section>}
      </>)}
    </section>}

    {atProducts && <section className={styles.section} aria-labelledby="promotion-group-by-product">
      <div className={styles.sectionRow}><h2 id="promotion-group-by-product">按货号看优惠</h2>
        {results.data && <span className={styles.meta}>{results.data.products.total} 款商品</span>}</div>
      {results.loading && <p className={styles.state} role="status">正在搜索活动商品…</p>}
      {results.error && <HubRequestError error={results.error} retry={results.retry} />}
      {results.data && (results.data.products.items.length ? <>
        <div className={styles.productGroups}>
          {results.data.products.items.map((item) => <ProductGroupCard key={item.productId}
            hub={hub.key} filters={filters} product={item} onOpen={open} onDirectAdd={directAdd} justAddedId={justAddedId} />)}
        </div>
        <HubPagination page={results.data.products} label="商品分页" onPage={(value) => changeSearch({ page: String(value) })} />
      </> : <p className={styles.state}>没有符合筛选条件的商品。可换个货号或品名再试。</p>)}
    </section>}

    {toastText && <div className={styles.toast} role="status" aria-live="polite">
      <span>{toastText}</span>
      <Link href="/cart">查看购物车 →</Link>
    </div>}

    {campaignId && <PromotionMatcherDrawer key={JSON.stringify([campaignId, sku])} hub={hub.key} campaignId={campaignId}
      sku={sku} onClose={() => changeSearch({ promo: '', sku: '' }, true)} />}
  </main>;
}
