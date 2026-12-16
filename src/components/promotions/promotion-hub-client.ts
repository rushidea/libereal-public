'use client';

import { useEffect, useState } from 'react';
import { isOpenEndedPromotionEnd } from '@/lib/promotion-dates';
import type { PromotionDefinition } from '@/data/promotion-foundation';
import type { Product } from '@/types/Product';
import type { HubCampaignCard, HubPage, HubProduct } from '@/lib/unified-promotion-hub-types';

export function useHubRequest<T>(url: string, delay = 0, body?: string) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ request: string; data?: T; error?: number }>();
  const request = url ? JSON.stringify([url, revision, body]) : '';
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(url, { signal: controller.signal, cache: 'no-store',
        ...(body === undefined ? {} : { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }) })
        .then(async (response) => response.ok
          ? { data: await response.json() as T }
          : { error: response.status })
        .then((outcome) => { if (!controller.signal.aborted) setResult({ request, ...outcome }); })
        .catch(() => { if (!controller.signal.aborted) setResult({ request, error: 503 }); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [url, request, delay, body]);
  const current = result?.request === request ? result : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(request) && !current,
    retry: () => setRevision((previous) => previous + 1) };
}

export function hubApiUrl(hub: string, parameters: URLSearchParams, id?: string) {
  const search = new URLSearchParams(parameters);
  search.set('hub', hub);
  return `/api/promotions/hub${id ? `/${encodeURIComponent(id)}` : ''}?${search}`;
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric',
});

export function formatHubPeriod({ startsAt, endsAt }: Pick<HubCampaignCard, 'startsAt' | 'endsAt'>) {
  return isOpenEndedPromotionEnd(endsAt) ? '售完即止'
    : `${dateFormat.format(new Date(startsAt))} 至 ${dateFormat.format(new Date(endsAt))}`;
}

export function describeBenefit(definition: PromotionDefinition) {
  const { benefit, template, groups } = definition;
  switch (benefit.kind) {
    case 'gift': return '赠品';
    case 'fixed-price': return `活动价 ¥${benefit.unitPriceCents / 100}/件`;
    case 'amount-off': return `减 ¥${benefit.amountCents / 100}`;
    case 'percentage': return `${benefit.basisPoints / 1000} 折`;
    case 'group-price': {
      const benefitGroup = groups.find((group) => group.role === 'benefit');
      if (template === 'addon' && benefitGroup && benefitGroup.quantity > 1) {
        return `整组换购 ¥${benefit.groupPriceCents / 100}（${benefitGroup.quantity}${benefitGroup.unit}）`;
      }
      return `组合价 ¥${benefit.groupPriceCents / 100}`;
    }
  }
}

/** Concise red benefit anchor for 50/50 cards and compact offer tables. */
export function describeOfferAnchor(definition: PromotionDefinition) {
  const { benefit, template, groups } = definition;
  if (template === 'same-sku-gift' && benefit.kind === 'fixed-price' && benefit.unitPriceCents === 100) {
    const qty = groups[0]?.quantity ?? 2;
    return qty === 2 ? '¥1 / 第2件' : `¥1 加购同款`;
  }
  return describeBenefit(definition);
}

/** Convert a hub bound product record to a CartContext product payload. */
export function hubProductToCartProduct(entry: HubProduct): Product {
  return {
    id: entry.productId,
    variantId: entry.variantId ?? undefined,
    catalogNumber: entry.catalogNumber,
    name: entry.name,
    brand: entry.brand,
    spec: entry.spec ?? undefined,
    salesUnit: entry.salesUnit ?? undefined,
    inStock: entry.inStock,
    imageUrl: entry.imageUrl ?? undefined,
    displayPrice: entry.displayPrice ?? undefined,
  };
}

export function describeThreshold(definition: PromotionDefinition) {
  const combined = definition.groups.find(({ role }) => role === 'qualifier-and-benefit');
  if (combined && definition.freeQuantity) {
    const quantity = definition.freeQuantity;
    const buy = combined.quantity - quantity;
    if (definition.benefit.kind === 'gift') return `买 ${buy} ${combined.unit}赠同款 ${quantity} ${combined.unit}`;
    if (definition.benefit.kind === 'fixed-price' && definition.benefit.unitPriceCents === 100) {
      return `买 ${buy} ${combined.unit}可 +1 元多得 ${quantity} ${combined.unit}`;
    }
    return `买 ${buy} ${combined.unit}可优惠加购 ${quantity} ${combined.unit}`;
  }
  const qualifiers = definition.groups.filter(({ role }) => role === 'qualifier');
  const benefits = definition.groups.filter(({ role }) => role === 'benefit');
  const quantity = (group: { quantity: number; unit: string }) => `${group.quantity} ${group.unit}`;
  if (qualifiers.length === 0) return `选购 ${benefits.map(quantity).join('+')}`;
  const threshold = qualifiers.map(quantity).join('+');
  return definition.benefit.kind === 'gift' ? `满 ${threshold} 赠 ${benefits.map(quantity).join('+')}` : `满 ${threshold} 可优惠换购`;
}

/** Show a concise card subtitle only when it adds info not already clear from the campaign title. */
export function optionalCardSubtitle(campaign: Pick<HubCampaignCard, 'title' | 'mainCount' | 'benefitCount' | 'definition'>): string | null {
  const summary = describeThreshold(campaign.definition);
  if (campaign.mainCount > 1) return `含 ${campaign.mainCount} 款主品可选 · ${summary}`;
  if (campaign.benefitCount > 1) return `含 ${campaign.benefitCount} 款换购可选 · ${summary}`;
  if (!/(?:买|购|满)\s*\d+/.test(campaign.title)) return summary;
  return null;
}

/** Format focus SKU product name below top bar, stripping duplicate leading catalog number and suppressing when already in title. */
export function optionalFocusName(
  focus: { catalogNumber?: string | null; name?: string | null } | undefined,
  title: string,
): string | null {
  if (!focus?.name) return null;
  let clean = focus.name.trim();
  const sku = focus.catalogNumber?.trim();
  if (sku && clean.toUpperCase().startsWith(sku.toUpperCase())) {
    clean = clean.slice(sku.length).replace(/^[-\s_:：·—–]+/, '').trim();
  }
  if (!clean) return null;
  const normClean = clean.toLowerCase().replace(/\s+/g, '');
  const normTitle = title.toLowerCase().replace(/\s+/g, '');
  if (normTitle.includes(normClean)) return null;
  return clean;
}

export function pageCount(page: Pick<HubPage<unknown>, 'total' | 'pageSize'>) {
  return Math.max(1, Math.ceil(page.total / page.pageSize));
}
