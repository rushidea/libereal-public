import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { HubConfig } from '@/lib/unified-promotion-hub-types';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type PromotionHubCategoryCard = {
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  href: string;
};

type PromotionHubFlagshipProps = {
  hub: HubConfig;
  categoryCards?: readonly PromotionHubCategoryCard[];
};

export function PromotionHubFlagship({ hub, categoryCards = [] }: PromotionHubFlagshipProps) {
  return (
    <section data-light-tier="promo" className={`mb-6 space-y-5 rounded-xl p-4 sm:p-6 ${uiSurfaces.panelStrong} ${uiSurfaces.lightHero}`} aria-labelledby="promotion-hub-flagship">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-2xl flex-1 basis-80">
          <h2 id="promotion-hub-flagship" className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
            {hub.title}
          </h2>
          {hub.description && <p className={`mt-1.5 text-[length:var(--type-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>{hub.description}</p>}
          {hub.brands.length > 0 && (
            <nav className="mt-0.5 flex flex-wrap gap-x-4" aria-label="按品牌进入促销专区">
              {hub.brands.map(({ name, label = name }) => (
                <Link
                  key={name}
                  href={{ pathname: hub.href, query: { brand: label } }}
                  className={`inline-flex min-h-11 items-center gap-1 text-[length:var(--type-meta)] font-medium hover:underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                >
                  {label}
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              ))}
            </nav>
          )}
        </div>
        <form role="search" aria-label="搜索促销商品" className="flex min-w-0 flex-1 basis-64 gap-2 lg:flex-[0_1_22rem]" action={hub.href}>
          <label htmlFor="promotion-hub-flagship-search" className="sr-only">搜索货号或品名</label>
          <input
            id="promotion-hub-flagship-search"
            name="q"
            minLength={2}
            maxLength={120}
            placeholder="搜索货号或品名"
            required
            className={`min-h-11 min-w-0 flex-1 rounded-lg px-3 text-[length:var(--type-button)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
          />
          <button type="submit" className={`${uiSurfaces.buttonPrimary} shrink-0 shadow-none`}>
            搜索活动
          </button>
        </form>
      </div>

      {categoryCards.length > 0 && (
        <div className="grid gap-3.5 lg:grid-cols-3">
          {categoryCards.map((card) => (
            <Link
              key={card.href}
              href={card.href}
              data-light-tier="card"
              className={`group flex min-h-24 overflow-hidden rounded-xl border bg-[var(--brand-color-bg-subtle)] motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 focus-visible:ring-inset ${uiSurfaces.border} ${uiSurfaces.lightCard} ${uiSurfaces.focusRing}`}
            >
              <span className={`relative w-28 shrink-0 overflow-hidden xl:w-32 ${uiSurfaces.bgContainer}`}>
                <Image src={card.image} alt={card.imageAlt} fill sizes="128px" className={`object-cover ${uiSurfaces.lightMedia}`} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col justify-center p-3.5">
                <span className="flex items-center justify-between gap-2">
                  <span className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>{card.title}</span>
                  <ArrowRight size={15} className={`shrink-0 ${uiSurfaces.textInteractive}`} aria-hidden="true" />
                </span>
                <span className={`mt-1 line-clamp-2 text-[length:var(--type-meta)] leading-[1.45] ${uiSurfaces.textSecondary}`}>
                  {card.description}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}

      <div className={`flex justify-end border-t ${uiSurfaces.border}`}>
        <Link href={hub.href} className={`inline-flex min-h-11 items-center gap-1 text-[length:var(--type-button)] font-medium hover:underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>
          查看完整专区
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
