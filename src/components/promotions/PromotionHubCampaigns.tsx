import { Fragment } from 'react';
import { HUB_OFFER_TYPES, type HubCampaignCard, type HubPage, type HubSkuPreview } from '@/lib/unified-promotion-hub-types';
import { describeBenefit, describeThreshold, formatHubPeriod, pageCount } from './promotion-hub-client';
import styles from './promotion-hub.module.css';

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

function MatchButton({ campaign, onOpen, className }: {
  campaign: HubCampaignCard; onOpen: (campaignId: string, sku?: string) => void; className?: string;
}) {
  return <button type="button" className={className} aria-label={`配对 / 加购：${campaign.title}`}
    onClick={() => onOpen(campaign.id)}>配对 / 加购</button>;
}

export function CampaignHighlights({ items, onOpen }: {
  items: HubCampaignCard[]; onOpen: (campaignId: string, sku?: string) => void;
}) {
  return items.map((campaign) => <article className={styles.highlight} key={campaign.id}>
    <div className={styles.badges}>
      <span className={styles.badge}>{HUB_OFFER_TYPES[campaign.type]}</span>
      {!campaign.inStock && <span className={styles.outOfStock}>暂时缺货</span>}
    </div>
    <h3>{campaign.title}</h3>
    <p>{describeThreshold(campaign.definition)}</p>
    <dl className={styles.previewPairs}>
      <div><dt>主品</dt><dd><Preview items={campaign.mainPreview} total={campaign.mainCount} limit={3} /></dd></div>
      <div><dt>权益</dt><dd><Preview items={campaign.benefitPreview} total={campaign.benefitCount} limit={3} /></dd></div>
    </dl>
    <div className={styles.highlightFoot}>
      <small>{formatHubPeriod(campaign)}</small>
      <MatchButton campaign={campaign} onOpen={onOpen} />
    </div>
  </article>);
}

const columns = ['优惠方式', '活动标题与门槛', '主品', '赠品 / 换购及优惠价', '有效期', '操作'];

function campaignCells(campaign: HubCampaignCard, onOpen: (id: string) => void) {
  return [
    <Fragment key="type"><span className={styles.badge}>{HUB_OFFER_TYPES[campaign.type]}</span>
      {!campaign.inStock && <span className={styles.outOfStock}>暂时缺货</span>}</Fragment>,
    <Fragment key="title"><strong>{campaign.title}</strong><p className={styles.meta}>{describeThreshold(campaign.definition)}</p></Fragment>,
    <Preview key="main" items={campaign.mainPreview} total={campaign.mainCount} limit={2} />,
    <Fragment key="benefit"><Preview items={campaign.benefitPreview} total={campaign.benefitCount} limit={2} />
      <p className={styles.meta}>{describeBenefit(campaign.definition)}</p></Fragment>,
    <span key="period" className={styles.meta}>{formatHubPeriod(campaign)}</span>,
    <MatchButton key="action" campaign={campaign} onOpen={onOpen} />,
  ];
}

export function PromotionPairedTable({ items, onOpen }: { items: HubCampaignCard[]; onOpen: (id: string) => void }) {
  return <>
    <table className={styles.pairedTable}>
      <caption className={styles.srOnly}>本分类全量活动一览表</caption>
      <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{items.map((campaign) => <tr key={campaign.id}>
        {campaignCells(campaign, onOpen).map((cell, index) => <td key={columns[index]}>{cell}</td>)}
      </tr>)}</tbody>
    </table>
    <div className={styles.pairedCards}>
      {items.map((campaign) => {
        const cells = campaignCells(campaign, onOpen);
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
