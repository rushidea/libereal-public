'use client';

import { useMemo, useSyncExternalStore } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, Search } from 'lucide-react';
import { isOpenEndedPromotionEnd, OPEN_ENDED_PROMOTION_LABEL } from '@/lib/promotion-dates';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { HubConfig } from '@/lib/unified-promotion-hub-types';
import { PromotionHubFlagship, type PromotionHubCategoryCard } from './PromotionHubFlagship';

export type PromotionStatus = '进行中' | '即将结束';

export type PromotionCatalogCard = {
  path: string;
  title: string;
  description: string;
  image: string;
  darkImage?: string;
  imageAlt: string;
  tone: string;
  action: string;
  showBrandBadge?: boolean;
  brandLogo?: { src: string; alt: string };
  group: 'reagents' | 'culture' | 'equipment';
  brand: string;
  label: string;
  activityTypes: string[];
  scenes: string[];
  status: PromotionStatus;
  condition: string;
  offer: string;
  productCount: number | null;
  endsAt: string | null;
};

const groupLabels = {
  reagents: '试剂与检测',
  culture: '细胞培养与耗材',
  equipment: '仪器与低温',
} as const;

const statusOptions: PromotionStatus[] = ['进行中', '即将结束'];

type PromotionFilters = {
  keyword: string;
  brand: string;
  scene: string;
  activityType: string;
  status: string;
};

const emptyFilters: PromotionFilters = { keyword: '', brand: '', scene: '', activityType: '', status: '' };

function formatEndDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (isOpenEndedPromotionEnd(date)) return OPEN_ENDED_PROMOTION_LABEL;
  return Number.isFinite(date.getTime()) ? `活动至 ${date.toLocaleDateString('zh-CN')}` : null;
}

function readFiltersFromSearch(search: string): PromotionFilters {
  const params = new URLSearchParams(search);
  return {
    keyword: params.get('q') ?? '',
    brand: params.get('brand') ?? '',
    scene: params.get('scene') ?? '',
    activityType: params.get('type') ?? '',
    status: params.get('status') ?? '',
  };
}

function subscribeToLocation(callback: () => void): () => void {
  window.addEventListener('popstate', callback);
  return () => window.removeEventListener('popstate', callback);
}

function getLocationSearch(): string {
  return window.location.search;
}

function getServerLocationSearch(): string {
  return '';
}

function writeFiltersToUrl(nextFilters: PromotionFilters): void {
  const params = new URLSearchParams(window.location.search);
  const entries: [string, string][] = [
    ['q', nextFilters.keyword],
    ['brand', nextFilters.brand],
    ['scene', nextFilters.scene],
    ['type', nextFilters.activityType],
    ['status', nextFilters.status],
  ];
  entries.forEach(([key, value]) => {
    if (value) params.set(key, value);
    else params.delete(key);
  });
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function FilterChips({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={`mb-1.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>{label}</legend>
      <div className="flex gap-1.5 overflow-x-auto p-0.5" role="group" aria-label={label}>
        {['', ...options].map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(value === option ? '' : option)}
            className={`min-h-11 shrink-0 rounded-full border px-3 text-[length:var(--type-meta)] font-medium transition-colors lg:min-h-9 ${uiSurfaces.focusRing} ${value === option ? 'border-transparent bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]' : `${uiSurfaces.border} ${uiSurfaces.textSecondary} hover:bg-[var(--brand-color-bg-hover)]`}`}
          >
            {option || '全部'}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function PromotionCardView({ promotion }: { promotion: PromotionCatalogCard }) {
  const endDateLabel = formatEndDate(promotion.endsAt);
  const statusDot = promotion.status === '即将结束'
    ? 'bg-[var(--brand-color-warning-text)]'
    : 'bg-[var(--brand-color-success-text)]';

  return (
    <article data-light-tier="card" className={`group flex flex-col overflow-hidden rounded-xl border motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 ${uiSurfaces.border} ${uiSurfaces.bgContainer} ${uiSurfaces.lightCard}`}>
      <Link href={promotion.path} aria-label={promotion.title} className={`relative block aspect-video overflow-hidden bg-[var(--brand-color-bg-subtle)] focus-visible:ring-inset ${uiSurfaces.focusRing}`}>
        <Image
          src={promotion.image}
          alt={promotion.imageAlt}
          fill
          sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className={promotion.darkImage ? `object-cover ${uiSurfaces.lightDualDay}` : `object-cover ${uiSurfaces.lightMedia}`}
        />
        {promotion.darkImage ? (
          <Image
            src={promotion.darkImage}
            alt={promotion.imageAlt}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className={`object-cover ${uiSurfaces.lightDualNight}`}
          />
        ) : null}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`font-medium ${uiSurfaces.textInteractive}`}>{promotion.brand}</span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${statusDot}`} />
              {promotion.status}
            </span>
          </div>
          {promotion.activityTypes.length > 0 && <span>{promotion.activityTypes.join(' · ')}</span>}
        </div>
        <h3 className={`mt-2 line-clamp-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}>
          {promotion.title}
        </h3>
        <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
          {promotion.description}
        </p>
        <dl className={`mt-3 space-y-1.5 border-t pt-3 text-[length:var(--type-card-meta)] ${uiSurfaces.border}`}>
          <div className="flex gap-2.5">
            <dt className={`w-8 shrink-0 ${uiSurfaces.textSecondary}`}>规则</dt>
            <dd className={`min-w-0 tabular-nums ${uiSurfaces.text}`}>{promotion.condition}</dd>
          </div>
          <div className="flex gap-2.5">
            <dt className={`w-8 shrink-0 ${uiSurfaces.textSecondary}`}>优惠</dt>
            <dd className={`min-w-0 tabular-nums ${uiSurfaces.text}`}>{promotion.offer}</dd>
          </div>
        </dl>
        <div className="mt-auto pt-3">
          <div className={`flex flex-wrap items-center justify-between gap-x-2 border-t ${uiSurfaces.border}`}>
            {endDateLabel ? (
              <span className={`text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>{endDateLabel}</span>
            ) : null}
            <Link
              href={promotion.path}
              className={`ml-auto inline-flex min-h-11 items-center gap-1 text-[length:var(--type-card-button)] font-medium hover:underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
            >
              {promotion.action}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function PromotionCatalogClient({
  cards,
  featuredHub,
  categoryCards,
}: {
  cards: readonly PromotionCatalogCard[];
  featuredHub?: HubConfig;
  categoryCards?: readonly PromotionHubCategoryCard[];
}) {
  const locationSearch = useSyncExternalStore(subscribeToLocation, getLocationSearch, getServerLocationSearch);
  const filters = useMemo(() => readFiltersFromSearch(locationSearch), [locationSearch]);
  const brandOptions = useMemo(() => [...new Set(cards.map((card) => card.brand))], [cards]);
  const sceneOptions = useMemo(() => [...new Set(cards.flatMap((card) => card.scenes))], [cards]);
  const activityTypeOptions = useMemo(() => [...new Set(cards.flatMap((card) => card.activityTypes))], [cards]);

  const filteredCards = useMemo(() => {
    const keyword = filters.keyword.trim().toLocaleLowerCase();
    return cards.filter((card) => {
      const matchesKeyword = !keyword
        || [card.brand, card.label, card.title, card.description, card.condition, card.offer, ...card.scenes]
          .join(' ')
          .toLocaleLowerCase()
          .includes(keyword);
      return matchesKeyword
        && (!filters.brand || card.brand === filters.brand)
        && (!filters.scene || card.scenes.includes(filters.scene))
        && (!filters.activityType || card.activityTypes.includes(filters.activityType))
        && (!filters.status || card.status === filters.status);
    });
  }, [cards, filters]);

  const hasActiveFilters = Object.values(filters).some(Boolean);
  const updateFilter = <K extends keyof PromotionFilters>(key: K, value: PromotionFilters[K]) => {
    writeFiltersToUrl({ ...filters, [key]: value });
  };

  return (
    <>
      <h1 className={`mb-4 text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
        促销活动
      </h1>
      {featuredHub && <PromotionHubFlagship hub={featuredHub} categoryCards={categoryCards} />}

      <section aria-labelledby="promotion-catalog-filters" data-light-tier="promo" className={`mb-8 rounded-xl p-4 sm:p-5 ${uiSurfaces.panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h2 id="promotion-catalog-filters" className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
            品牌活动筛选
          </h2>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => writeFiltersToUrl(emptyFilters)}
              className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} min-h-11 px-2 text-[length:var(--type-button)]`}
            >
              清除筛选
            </button>
          )}
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
          <label className="block">
            <span className={`mb-1.5 block text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>关键词</span>
            <span className="relative block">
              <Search className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${uiSurfaces.textSecondary}`} size={16} aria-hidden="true" />
              <input
                value={filters.keyword}
                onChange={(event) => updateFilter('keyword', event.target.value)}
                placeholder="搜索品牌、活动或实验场景"
                className={`min-h-11 w-full rounded-lg pl-9 pr-3 text-[length:var(--type-button)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
              />
            </span>
          </label>
          <div className="min-w-0 space-y-3">
            <FilterChips label="品牌" value={filters.brand} options={brandOptions} onChange={(value) => updateFilter('brand', value)} />
            <FilterChips label="实验场景" value={filters.scene} options={sceneOptions} onChange={(value) => updateFilter('scene', value)} />
          </div>
        </div>
        <details className={`mt-3 border-t ${uiSurfaces.border}`}>
          <summary className={`min-h-11 cursor-pointer py-3 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}>
            更多筛选
          </summary>
          <div className="grid gap-4 pb-2 lg:grid-cols-2">
            <FilterChips label="活动方式" value={filters.activityType} options={activityTypeOptions} onChange={(value) => updateFilter('activityType', value)} />
            <FilterChips label="活动状态" value={filters.status} options={statusOptions} onChange={(value) => updateFilter('status', value)} />
          </div>
        </details>
        {hasActiveFilters && <p role="status" className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>筛选条件已同步到当前链接</p>}
      </section>

      {filteredCards.length === 0 ? (
        <section className={`rounded-xl px-5 py-12 text-center ${uiSurfaces.panel}`}>
          <p className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>没有符合条件的活动</p>
          {hasActiveFilters && (
            <button type="button" onClick={() => writeFiltersToUrl(emptyFilters)} className={`${uiSurfaces.buttonPrimary} mt-5`}>
              清除筛选
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-10">
          {(Object.keys(groupLabels) as Array<keyof typeof groupLabels>).map((group) => {
            const groupCards = filteredCards.filter((promotion) => promotion.group === group);
            if (groupCards.length === 0) return null;
            return (
              <section key={group} id={group} aria-labelledby={`promotion-catalog-${group}`} className="scroll-mt-site-header">
                <h2
                  id={`promotion-catalog-${group}`}
                  className={`mb-4 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
                >
                  {groupLabels[group]}
                </h2>
                <div className="grid auto-rows-fr gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {groupCards.map((promotion) => <PromotionCardView key={promotion.path} promotion={promotion} />)}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
