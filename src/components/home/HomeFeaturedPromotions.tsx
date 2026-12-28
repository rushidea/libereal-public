'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import { HOME_HERO_SCHEDULE } from '@/data/home-promotion-campaigns';
import {
  resolveActiveHomeHero,
  type HomeHeroScheduleConfig,
} from '@/lib/home-hero-schedule';
import { uiSurfaces } from '@/lib/ui-surfaces';

type HomeFeaturedPromotionsProps = {
  schedule?: HomeHeroScheduleConfig;
  now?: Date | string | number;
  initialNowMs?: number;
  previewId?: string | null;
};

export default function HomeFeaturedPromotions({
  schedule = HOME_HERO_SCHEDULE,
  now,
  initialNowMs,
  previewId,
}: HomeFeaturedPromotionsProps = {}) {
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

  const resolved = resolveActiveHomeHero(schedule, {
    now: now ?? clientClock.nowMs ?? initialNowMs,
    previewId: previewId ?? clientClock.urlPreviewId,
  });

  if (resolved.featuredOffers.length === 0) {
    return null;
  }

  return (
    <section
      className="px-4 pt-10 sm:px-6 sm:pt-14"
      aria-label="重点品牌专场"
    >
      <div className="mx-auto max-w-6xl">
        <HomeSectionHeader
          title="重点品牌专场"
          href="/promotions"
          linkLabel="全部促销"
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {resolved.featuredOffers.map((offer) => {
            const poster = offer.spotlight;
            return (
              <Link
                key={offer.id}
                href={offer.href}
                data-light-tier="card"
                className={`group flex min-w-0 flex-col overflow-hidden rounded-brand-lg border border-[var(--surface-border)] ${uiSurfaces.panel} ${uiSurfaces.lightCard} motion-safe:transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
              >
                {poster?.image ? (
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--surface-muted)]">
                    <Image
                      src={poster.image}
                      alt={poster.alt}
                      fill
                      sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw"
                      className={`object-cover ${
                        poster.darkImage
                          ? uiSurfaces.lightDualDay
                          : uiSurfaces.lightMedia
                      } motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.015]`}
                    />
                    {poster.darkImage ? (
                      <Image
                        src={poster.darkImage}
                        alt={poster.alt}
                        fill
                        sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw"
                        className={`object-cover ${uiSurfaces.lightDualNight} motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.015]`}
                      />
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <h3
                      className={`text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}
                    >
                      <span className="whitespace-nowrap">{offer.brand}</span>
                      {offer.shortTitle ? <span> · {offer.shortTitle}</span> : null}
                    </h3>
                    <p
                      className={`mt-1 line-clamp-2 text-xs leading-[1.5] tabular-nums ${uiSurfaces.textSecondary}`}
                    >
                      {offer.benefitLine}
                    </p>
                  </div>

                  <span
                    className={`mt-3 inline-flex items-center gap-1 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.textInteractive}`}
                  >
                    查看专场
                    <ArrowRight
                      className="h-3.5 w-3.5 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
