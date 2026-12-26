import { Fragment } from 'react';
import {
  HUB_OFFER_TYPES, type HubCampaignCard, type HubDomain, type HubPage, type HubProduct, type HubSkuPreview,
} from '@/lib/unified-promotion-hub-types';
import { describeBenefit, describeOfferAnchor, describeThreshold, formatHubPeriod, optionalCardSubtitle, optionalFocusName, pageCount } from './promotion-hub-client';
import styles from './promotion-hub.module.css';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';

export type DirectAddHandler = (product: HubProduct, quantity: number, campaignId: string) => void;

export function DomainIcon({ domain }: { domain: HubDomain }) {
  if (domain === 'culture') {
    return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8" /><circle cx="10" cy="10" r="2" /><circle cx="14.5" cy="13.5" r="1.5" />
    </svg>;
  }
  if (domain === 'pipette') {
    return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M18 3l3 3-9 9-4 1 1-4 9-9zM4 20h16" />
    </svg>;
  }
  if (domain === 'equipment') {
    return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="4" y="6" width="16" height="12" rx="2" /><circle cx="12" cy="12" r="3" />
    </svg>;
  }
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M9 3h6M10 3v5l-5 9a2 2 0 0 0 1.7 3h10.6A2 2 0 0 0 19 17l-5-9V3" />
  </svg>;
}

export function HubPagination({ page, onPage, label }: { page: HubPage<unknown>; onPage: (value: number) => void; label: string }) {
  if (pageCount(page) < 2) return null;
  return <nav className={styles.pagination} aria-label={label}>
    <button type="button" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>上一页</button>
    <span aria-live="polite">第 {page.page} / {pageCount(page)} 页</span>
    <button type="button" disabled={page.page >= pageCount(page)} onClick={() => onPage(page.page + 1)}>下一页</button>
  </nav>;
}

export function HubRequestError({ error, retry }: { error: number; retry: () => void }) {
  return <div className={styles.state} role="alert">
    {error === 404 ? '活动暂不可用。' : '活动加载失败。'}
    {error !== 404 && <button type="button" onClick={retry}>重试</button>}
  </div>;
}

function Preview({ items, total, limit }: { items: HubSkuPreview[]; total: number; limit: number }) {
  if (!items.length) return <span className={styles.meta}>无单独商品</span>;
  return <div className={styles.codes}>
    {items.slice(0, limit).map(({ catalogNumber, name }, index) =>
      <span key={`${catalogNumber}-${index}`} className={styles.code} title={name}>{catalogNumber}</span>)}
    {total > limit && <span className={styles.meta} aria-label={`另有 ${total - limit} 款`}>+{total - limit}</span>}
  </div>;
}

export function CampaignActionButton({ campaign, onOpen, onDirectAdd, directProduct, directQuantity, justAdded }: {
  campaign: HubCampaignCard;
  onOpen: (campaignId: string, sku?: string) => void;
  onDirectAdd: DirectAddHandler;
  directProduct?: HubProduct | null;
  directQuantity?: number;
  justAdded?: boolean;
}) {
  const target = directProduct ?? campaign.directAdd?.product ?? null;
  const qty = directQuantity ?? campaign.directAdd?.quantity ?? (campaign.definition.groups[0]?.quantity || 2);
  if (campaign.type === 'same-sku-1yuan' && target) {
    const blocked = !target.canAdd;
    const label = blocked ? (!target.inStock ? '暂时缺货' : '暂不可加购') : justAdded ? `已加 ${qty} 件 ✓` : '去选购';
    return <button type="button" className={styles.primaryCta} disabled={blocked}
      aria-label={`去选购：${campaign.title}`} onClick={() => onDirectAdd(target, qty, campaign.id)}>
      {label}
    </button>;
  }
  const focusSku = directProduct?.catalogNumber ?? campaign.mainPreview[0]?.catalogNumber;
  return <button type="button" className={styles.primaryCta} aria-label={`去选购：${campaign.title}`}
    onClick={() => onOpen(campaign.id, focusSku)}>去选购</button>;
}

export function CampaignHighlights({ items, onOpen, onDirectAdd, justAddedId }: {
  items: HubCampaignCard[];
  onOpen: (campaignId: string, sku?: string) => void;
  onDirectAdd: DirectAddHandler;
  justAddedId?: string;
}) {
  return items.map((campaign) => {
    const focus = campaign.mainPreview[0] ?? campaign.benefitPreview[0];
    const focusName = optionalFocusName(focus, campaign.title);
    const regularPrice = campaign.directAdd?.product.displayPrice;
    const subtitle = optionalCardSubtitle(campaign);
    return <article className={styles.highlight} key={campaign.id}>
      <div className={styles.cardHead}>
        <div className={styles.cardTop}>
          <div className={styles.badges}>
            {focus?.catalogNumber && <span className={styles.code}>{focus.catalogNumber}</span>}
            {!campaign.inStock && <span className={styles.outOfStock}>暂时缺货</span>}
          </div>
          <span className={styles.badge}>{HUB_OFFER_TYPES[campaign.type]}</span>
        </div>
        {focusName && <p className={styles.cardFocusName}>{focusName}</p>}
      </div>
      <div className={styles.cardSplit}>
        <div className={styles.cardCopy}>
          <h3 className={styles.cardTitle}>{campaign.title}</h3>
          {subtitle && <p className={styles.cardBenefit}>{subtitle}</p>}
          <PriceTraceCode itemKey={`hub-card:${campaign.id}`} className="mt-1 inline-block" />
        </div>
        <div className={styles.cardMedia}>
          {campaign.imageUrl
            /* eslint-disable-next-line @next/next/no-img-element -- DB/CDN product URLs may come from unconfigured supplier hosts */
            ? <img src={campaign.imageUrl} alt={focus?.name ?? campaign.title} loading="lazy" />
            : <div className={styles.cardMediaFallback}>
              <DomainIcon domain={campaign.domain ?? 'reagents'} />
              <span>{focus?.catalogNumber ?? '实验耗材'}</span>
            </div>}
        </div>
      </div>
      <div className={styles.highlightFoot}>
        <div className={`${styles.priceStack} relative isolate -mx-1 -my-0.5 overflow-hidden rounded px-1 py-0.5`}>
          <PriceTraceSurface itemKey={`hub-card:${campaign.id}`} />
          <span className={`${styles.offerAnchor} relative z-10`}>{describeOfferAnchor(campaign.definition)}</span>
          {regularPrice?.hasPrice
            ? <span className={`${styles.meta} relative z-10 tabular-nums`}>常规展示价 ¥{regularPrice.salePrice.toFixed(2)}</span>
            : <small className="relative z-10">{formatHubPeriod(campaign)}</small>}
        </div>
        <CampaignActionButton campaign={campaign} onOpen={onOpen} onDirectAdd={onDirectAdd}
          justAdded={justAddedId === campaign.id} />
      </div>
    </article>;
  });
}

const columns = ['优惠', '活动名称与门槛', '主品', '赠品 / 换购权益', '有效期', '操作'];

function campaignCells(campaign: HubCampaignCard, onOpen: (id: string, sku?: string) => void,
  onDirectAdd: DirectAddHandler, justAddedId?: string) {
  return [
    <Fragment key="type"><span className={styles.badge}>{HUB_OFFER_TYPES[campaign.type]}</span>
      {!campaign.inStock && <span className={styles.outOfStock}>暂时缺货</span>}</Fragment>,
    <Fragment key="title"><strong>{campaign.title}</strong><p className={styles.meta}>{describeThreshold(campaign.definition)}<PriceTraceCode itemKey={`hub-row:${campaign.id}`} separator=" ·" /></p></Fragment>,
    <Preview key="main" items={campaign.mainPreview} total={campaign.mainCount} limit={2} />,
    <Fragment key="benefit"><Preview items={campaign.benefitPreview} total={campaign.benefitCount} limit={2} />
      <div className="relative isolate -mx-1 overflow-hidden rounded px-1">
        <PriceTraceSurface itemKey={`hub-row:${campaign.id}`} />
        <p className={`${styles.meta} relative z-10`}>{describeBenefit(campaign.definition)}</p>
      </div></Fragment>,
    <span key="period" className={styles.meta}>{formatHubPeriod(campaign)}</span>,
    <CampaignActionButton key="action" campaign={campaign} onOpen={onOpen} onDirectAdd={onDirectAdd}
      justAdded={justAddedId === campaign.id} />,
  ];
}

export function PromotionPairedTable({ items, onOpen, onDirectAdd, justAddedId }: {
  items: HubCampaignCard[];
  onOpen: (id: string, sku?: string) => void;
  onDirectAdd: DirectAddHandler;
  justAddedId?: string;
}) {
  return <>
    <table className={styles.pairedTable} aria-label="当前分类促销活动">
      <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{items.map((campaign) => <tr key={campaign.id}>
        {campaignCells(campaign, onOpen, onDirectAdd, justAddedId).map((cell, index) => <td key={columns[index]}>{cell}</td>)}
      </tr>)}</tbody>
    </table>
    <div className={styles.pairedCards}>
      {items.map((campaign) => {
        const cells = campaignCells(campaign, onOpen, onDirectAdd, justAddedId);
        return <article className={styles.highlight} key={campaign.id} aria-label={campaign.title}>
          <div className={styles.badges}>{cells[0]}</div>
          <h3>{campaign.title}</h3>
          <p className={styles.meta}>{describeThreshold(campaign.definition)}</p>
          <dl className={styles.previewPairs}>
            <div><dt>{columns[2]}</dt><dd>{cells[2]}</dd></div>
            <div><dt>{columns[3]}</dt><dd>{cells[3]}</dd></div>
          </dl>
          <div className={styles.highlightFoot}>{cells[4]}{cells[5]}</div>
        </article>;
      })}
    </div>
  </>;
}
