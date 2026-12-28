'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { HOME_HERO_SCHEDULE } from '@/data/home-promotion-campaigns';
import {
  resolveActiveHomeHero,
  type HomeHeroScheduleConfig,
} from '@/lib/home-hero-schedule';
import { uiSurfaces } from '@/lib/ui-surfaces';

type HomeCampaignHeroProps = {
  schedule?: HomeHeroScheduleConfig;
  now?: Date | string | number;
  previewId?: string | null;
};

export default function HomeCampaignHero({
  schedule = HOME_HERO_SCHEDULE,
  now,
  previewId,
}: HomeCampaignHeroProps = {}) {
  const [clientClock, setClientClock] = useState<{
    nowMs: number | null;
    urlPreviewId: string | null;
  }>({ nowMs: null, urlPreviewId: null });

  useEffect(() => {
    const syncClockAndPreview = () => {
      const searchPreview =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('heroPreview')
          : null;
      setClientClock({
        nowMs: Date.now(),
        urlPreviewId: searchPreview,
      });
    };

    syncClockAndPreview();
    if (now !== undefined) return undefined;
    const timer = window.setInterval(syncClockAndPreview, 60_000);
    return () => window.clearInterval(timer);
  }, [now]);

  const hero = resolveActiveHomeHero(schedule, {
    now: now ?? clientClock.nowMs ?? undefined,
    previewId: previewId ?? clientClock.urlPreviewId,
  });

  const secondaryAction =
    hero.secondaryCta && hero.secondaryCta.href !== hero.href
      ? hero.secondaryCta
      : null;
  const mediaObjectFit = hero.contain ? 'object-contain' : 'object-cover';
  const mediaObjectPos =
    hero.objectPosition === 'right' ? 'sm:object-right' : 'object-center';

  return (
    <section
      className="px-4 pt-3 sm:px-6 sm:pt-5"
      aria-labelledby="home-campaign-title"
      data-hero-mode={hero.mode}
      data-hero-id={hero.activeId}
    >
      <div className="mx-auto max-w-6xl">
        <div
          data-light-tier="promo"
          className={`overflow-hidden rounded-brand-lg ${uiSurfaces.panelStrong} ${uiSurfaces.lightHero}`}
        >
          <article className="grid min-w-0 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)]">
            <div className="flex flex-col justify-center px-5 pb-6 pt-5 sm:px-4 sm:py-2.5 md:px-6 md:py-4 lg:px-8 lg:py-6 xl:px-10 xl:py-8">
              <p
                className={`truncate text-xs font-medium sm:text-[11px] md:text-xs ${uiSurfaces.textInteractive}`}
              >
                {hero.eyebrow}
              </p>

              <h2
                id="home-campaign-title"
                className={`mt-1.5 max-w-xl text-[24px] font-medium leading-[1.15] tracking-[-0.03em] text-pretty sm:mt-0.5 sm:text-[16px] sm:leading-[1.18] md:mt-1.5 md:text-[21px] md:leading-[1.18] lg:text-[25px] lg:leading-[1.15] xl:mt-2 xl:text-[28px] ${uiSurfaces.titleText} ${uiSurfaces.headingBalance}`}
              >
                {hero.brandPrefix ? (
                  <>
                    <span className="whitespace-nowrap">{hero.brandPrefix}</span>
                    {hero.headingBreak ? (
                      <span className="mt-1 block sm:mt-0.5 sm:truncate md:whitespace-normal lg:mt-1">
                        {hero.heading}
                      </span>
                    ) : (
                      <span>{hero.heading}</span>
                    )}
                  </>
                ) : (
                  <>
                    <span>{hero.heading}</span>
                    {hero.headingAccent ? (
                      <span className={uiSurfaces.textInteractive}>
                        {hero.headingAccent}
                      </span>
                    ) : null}
                  </>
                )}
              </h2>

              <p
                className={`mt-2 max-w-[32rem] text-[13px] leading-[1.55] text-pretty sm:mt-1 sm:line-clamp-2 sm:text-[11px] sm:leading-[1.35] md:mt-2 md:line-clamp-2 md:text-[12px] md:leading-[1.45] lg:mt-2.5 lg:line-clamp-none lg:text-[13px] lg:leading-[1.55] ${uiSurfaces.textSecondary}`}
              >
                {hero.description}
              </p>

              {hero.keywords.length > 0 ? (
                <div className="mt-3.5 sm:hidden lg:mt-4 lg:block">
                  <ul
                    className="flex flex-wrap gap-1.5"
                    aria-label="当期高频实验选型"
                  >
                    {hero.keywords.map((keyword) => (
                      <li key={keyword.href + keyword.label}>
                        <Link
                          href={keyword.href}
                          className={`inline-flex min-h-11 items-center px-3 py-1.5 text-xs lg:min-h-8 lg:py-1 ${uiSurfaces.ghostPill} ${uiSurfaces.focusRing}`}
                        >
                          {keyword.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 sm:mt-2 md:mt-3 lg:mt-5">
                <Link
                  href={hero.href}
                  className={`relative inline-flex min-h-11 items-center gap-1.5 rounded-brand px-4 py-2.5 text-xs font-medium transition active:translate-y-px sm:min-h-0 sm:px-3 sm:py-1.5 sm:after:absolute sm:after:-inset-y-2.5 sm:after:inset-x-0 md:px-3.5 md:py-2 lg:min-h-10 lg:px-4 lg:py-2 lg:after:hidden xl:min-h-11 xl:py-2.5 ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
                >
                  {hero.cta}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>

                {secondaryAction ? (
                  <Link
                    href={secondaryAction.href}
                    className={`relative inline-flex min-h-11 items-center gap-1 text-xs font-medium sm:min-h-0 sm:py-1 sm:text-[11px] sm:after:absolute sm:after:-inset-y-2.5 sm:after:inset-x-0 md:text-xs lg:min-h-10 lg:py-2 lg:after:hidden ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    {secondaryAction.label}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            </div>

            <div className="group relative order-first aspect-[16/9] w-full overflow-hidden bg-[var(--surface-muted)] sm:order-none">
              <Image
                key={hero.image}
                src={hero.image}
                alt={hero.alt}
                fill
                priority
                sizes="(max-width: 639px) 100vw, 60vw"
                className={`${mediaObjectFit} ${mediaObjectPos} ${
                  hero.darkImage
                    ? uiSurfaces.lightDualDay
                    : uiSurfaces.lightMediaHero
                }`}
              />
              {hero.darkImage ? (
                <Image
                  key={hero.darkImage}
                  src={hero.darkImage}
                  alt={hero.alt}
                  fill
                  priority
                  sizes="(max-width: 639px) 100vw, 60vw"
                  className={`${mediaObjectFit} ${mediaObjectPos} ${uiSurfaces.lightDualNight}`}
                />
              ) : null}
            </div>
          </article>

          {hero.featuredOffers.length > 0 ? (
            <nav
              className="grid grid-cols-1 gap-px border-t border-[var(--surface-border)] bg-[var(--surface-border)] min-[460px]:grid-cols-2 lg:grid-cols-4"
              aria-label="当期精选专场直达"
            >
              {hero.featuredOffers.map((offer) => (
                <Link
                  key={offer.id}
                  href={offer.href}
                  className={`group flex min-h-11 min-w-0 items-center justify-between gap-2 bg-[var(--surface)] px-4 py-3 transition hover:bg-[var(--surface-hover)] sm:px-3.5 sm:py-2.5 lg:px-4 lg:py-3 ${uiSurfaces.focusRing}`}
                >
                  <span className="min-w-0">
                    <span
                      className={`block truncate text-[11px] font-medium leading-snug lg:text-xs ${uiSurfaces.titleText}`}
                    >
                      <span className="whitespace-nowrap">{offer.brand}</span>
                      {offer.shortTitle ? <span> {offer.shortTitle}</span> : null}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-[11px] leading-snug ${uiSurfaces.textSecondary}`}
                    >
                      {offer.benefitLine}
                    </span>
                  </span>
                  <ArrowRight
                    className={`h-3.5 w-3.5 shrink-0 opacity-55 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100 ${uiSurfaces.textInteractive}`}
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </div>
    </section>
  );
}
