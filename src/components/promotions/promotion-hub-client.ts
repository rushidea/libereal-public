'use client';

import { useEffect, useState } from 'react';
import { OPEN_ENDED_PROMOTION_LABEL, isOpenEndedPromotionEnd } from '@/lib/promotion-dates';
import type { PromotionDefinition } from '@/data/promotion-foundation';
import type { HubCampaignCard, HubPage } from '@/lib/unified-promotion-hub-types';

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
  return isOpenEndedPromotionEnd(endsAt) ? OPEN_ENDED_PROMOTION_LABEL
    : `${dateFormat.format(new Date(startsAt))} 至 ${dateFormat.format(new Date(endsAt))}`;
}

export function describeBenefit(definition: PromotionDefinition) {
  const { benefit } = definition;
  switch (benefit.kind) {
    case 'gift': return '赠品';
    case 'fixed-price': return `活动价 ¥${benefit.unitPriceCents / 100}/件`;
    case 'amount-off': return `减 ¥${benefit.amountCents / 100}`;
    case 'percentage': return `${benefit.basisPoints / 1000} 折`;
    case 'group-price': return `组合价 ¥${benefit.groupPriceCents / 100}`;
  }
}

export function describeThreshold(definition: PromotionDefinition) {
  const combined = definition.groups.find(({ role }) => role === 'qualifier-and-benefit');
  if (combined && definition.freeQuantity) {
    const quantity = definition.freeQuantity;
    return `买 ${combined.quantity - quantity} ${combined.unit}，${definition.benefit.kind === 'gift' ? '赠' : '按活动价加购'}同款 ${quantity} ${combined.unit}`;
  }
  const qualifiers = definition.groups.filter(({ role }) => role === 'qualifier');
  const benefits = definition.groups.filter(({ role }) => role === 'benefit');
  const quantity = (group: {quantity: number; unit: string}) => `${group.quantity} ${group.unit}`;
  return qualifiers.length === 0 ? `选购 ${benefits.map(quantity).join('及 ')}`
    : `每组主品满 ${qualifiers.map(quantity).join('及 ')}，可选权益 ${benefits.map(quantity).join('及 ')}`;
}

export function pageCount(page: Pick<HubPage<unknown>, 'total' | 'pageSize'>) {
  return Math.max(1, Math.ceil(page.total / page.pageSize));
}
