'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import { HOME_HERO_SCHEDULE } from '@/data/home-promotion-campaigns';
import {
  resolveActiveHomeHero,
  type HeroVendorOffer,
  type HomeHeroScheduleConfig,
} from '@/lib/home-hero-schedule';
import { uiSurfaces } from '@/lib/ui-surfaces';

const AUTO_SCROLL_INITIAL_DELAY_MS = 1_800;
const AUTO_SCROLL_INTERVAL_MS = 3_600;
const SCROLL_NORMALIZE_DEBOUNCE_MS = 140;
const TOUCH_RESUME_COOLDOWN_MS = 2_500;
const TOUCH_MOUSE_SYNTHETIC_GUARD_MS = 1_000;
const POINTER_FOCUS_GUARD_MS = 500;
const DEFAULT_CARD_GAP_PX = 18;
const FALLBACK_CARD_STEP_PX = 300;
const SCROLL_EDGE_TOLERANCE_PX = 8;

type HomeFeaturedPromotionsProps = {
  schedule?: HomeHeroScheduleConfig;
  now?: Date | string | number;
  initialNowMs?: number;
  previewId?: string | null;
};

function getTrackMetrics(
  track: HTMLDivElement,
  featuredCount: number,
): { stepPx: number; loopWidth: number } {
  const cards = track.querySelectorAll<HTMLElement>('[data-featured-card]');
  const firstClone = track.querySelector<HTMLElement>('[data-featured-clone]');
  let stepPx = FALLBACK_CARD_STEP_PX;

  if (cards.length >= 2) {
    const pitch =
      cards[1].getBoundingClientRect().left -
      cards[0].getBoundingClientRect().left;
    if (pitch > 0) {
      stepPx = pitch;
    }
  }
  if (stepPx === FALLBACK_CARD_STEP_PX && cards.length >= 1) {
    const cardWidth = cards[0].getBoundingClientRect().width;
    if (cardWidth > 0) {
      const style =
        typeof window !== 'undefined' ? window.getComputedStyle(track) : null;
      const parsedGap = Number.parseFloat(
        style?.columnGap || style?.gap || '',
      );
      const gapPx =
        Number.isFinite(parsedGap) && parsedGap >= 0
          ? parsedGap
          : DEFAULT_CARD_GAP_PX;
      stepPx = cardWidth + gapPx;
    }
  }

  let loopWidth = 0;
  if (firstClone && cards.length >= 1) {
    const rectDelta =
      firstClone.getBoundingClientRect().left -
      cards[0].getBoundingClientRect().left;
    if (rectDelta > 0) {
      loopWidth = rectDelta;
    } else {
      const offsetDelta = firstClone.offsetLeft - cards[0].offsetLeft;
      if (offsetDelta > 0) {
        loopWidth = offsetDelta;
      }
    }
  }
  if (loopWidth <= 0 && featuredCount > 0) {
    loopWidth = featuredCount * stepPx;
  }

  return { stepPx, loopWidth };
}

function renderFeaturedOfferCard(
  offer: HeroVendorOffer,
  isCarousel: boolean,
  isClone: boolean,
) {
  const poster = offer.spotlight;
  const imageAlt = isClone ? '' : (poster?.alt ?? '');

  return (
    <Link
      key={isClone ? `${offer.id}__loop` : offer.id}
      href={offer.href}
      data-light-tier="card"
      data-featured-card={isClone ? undefined : 'true'}
      data-featured-clone={isClone ? 'true' : undefined}
      aria-hidden={isClone ? 'true' : undefined}
      tabIndex={isClone ? -1 : undefined}
      className={`group flex min-w-0 flex-col overflow-hidden rounded-brand-lg border border-[var(--surface-border)] ${uiSurfaces.panel} ${uiSurfaces.lightCard} motion-safe:transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing} ${
        isCarousel
          ? 'w-[82vw] max-w-[300px] shrink-0 snap-start sm:w-[calc((100%-1rem)/2)] sm:max-w-none lg:w-[calc((100%-3rem)/4)]'
          : ''
      }`}
    >
      {poster?.image ? (
        <div className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--surface-muted)]">
          <Image
            src={poster.image}
            alt={imageAlt}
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
              alt={imageAlt}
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
}

export default function HomeFeaturedPromotions({
  schedule = HOME_HERO_SCHEDULE,
  now,
  initialNowMs,
  previewId,
}: HomeFeaturedPromotionsProps = {}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const scrollNormalizeTimerRef = useRef<number | null>(null);
  const touchResumeTimerRef = useRef<number | null>(null);
  const pointerFocusTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  const touchActiveRef = useRef(false);
  const mousePressedRef = useRef(false);
  const lastTouchTimeRef = useRef(0);
  const hoverPausedRef = useRef(false);
  const focusPausedRef = useRef(false);
  const touchPausedRef = useRef(false);
  const docHiddenRef = useRef(false);

  const [clientClock, setClientClock] = useState<{
    nowMs: number | null;
    urlPreviewId: string | null;
  }>({ nowMs: null, urlPreviewId: null });
  const [isInView, setIsInView] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [manualResetVersion, setManualResetVersion] = useState(0);

  const syncPausedState = useCallback(() => {
    setIsPaused(
      hoverPausedRef.current ||
        focusPausedRef.current ||
        touchPausedRef.current ||
        docHiddenRef.current,
    );
  }, []);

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

  const featuredCount = resolved.featuredOffers.length;
  const shouldAutoScrollTrack = featuredCount > 4;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotionPreference = () => {
      setPrefersReducedMotion(mediaQuery.matches);
    };
    syncMotionPreference();
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', syncMotionPreference);
      return () => mediaQuery.removeEventListener('change', syncMotionPreference);
    }
    if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(syncMotionPreference);
      return () => mediaQuery.removeListener(syncMotionPreference);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (!shouldAutoScrollTrack) {
      return undefined;
    }
    const sectionNode = sectionRef.current;
    if (!sectionNode || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        setIsInView(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.25 },
    );
    observer.observe(sectionNode);
    return () => observer.disconnect();
  }, [shouldAutoScrollTrack]);

  useEffect(() => {
    if (!shouldAutoScrollTrack || typeof document === 'undefined') {
      return undefined;
    }
    const handleVisibilityChange = () => {
      docHiddenRef.current = document.visibilityState === 'hidden';
      syncPausedState();
    };
    handleVisibilityChange();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [shouldAutoScrollTrack, syncPausedState]);

  useEffect(() => {
    return () => {
      if (scrollNormalizeTimerRef.current !== null) {
        window.clearTimeout(scrollNormalizeTimerRef.current);
        scrollNormalizeTimerRef.current = null;
      }
      if (touchResumeTimerRef.current !== null) {
        window.clearTimeout(touchResumeTimerRef.current);
        touchResumeTimerRef.current = null;
      }
      if (pointerFocusTimerRef.current !== null) {
        window.clearTimeout(pointerFocusTimerRef.current);
        pointerFocusTimerRef.current = null;
      }
    };
  }, []);

  const clearScrollNormalizeTimer = useCallback(() => {
    if (scrollNormalizeTimerRef.current !== null) {
      window.clearTimeout(scrollNormalizeTimerRef.current);
      scrollNormalizeTimerRef.current = null;
    }
  }, []);

  const scheduleScrollNormalize = useCallback(() => {
    if (!shouldAutoScrollTrack) return;
    clearScrollNormalizeTimer();
    scrollNormalizeTimerRef.current = window.setTimeout(() => {
      scrollNormalizeTimerRef.current = null;
      if (touchActiveRef.current || mousePressedRef.current) return;
      const track = trackRef.current;
      if (!track || track.dataset.loopMode !== 'seamless') return;
      const { loopWidth } = getTrackMetrics(track, featuredCount);
      if (loopWidth > 0 && track.scrollLeft >= loopWidth - 1) {
        const normalized = track.scrollLeft - loopWidth;
        track.scrollLeft = Math.max(
          0,
          normalized >= loopWidth ? normalized % loopWidth : normalized,
        );
      }
    }, SCROLL_NORMALIZE_DEBOUNCE_MS);
  }, [clearScrollNormalizeTimer, featuredCount, shouldAutoScrollTrack]);

  useEffect(() => {
    if (!shouldAutoScrollTrack || typeof window === 'undefined') {
      return undefined;
    }
    const handlePointerRelease = () => {
      if (!mousePressedRef.current) return;
      mousePressedRef.current = false;
      scheduleScrollNormalize();
    };
    window.addEventListener('mouseup', handlePointerRelease);
    window.addEventListener('dragend', handlePointerRelease);
    return () => {
      window.removeEventListener('mouseup', handlePointerRelease);
      window.removeEventListener('dragend', handlePointerRelease);
    };
  }, [scheduleScrollNormalize, shouldAutoScrollTrack]);

  const scrollTrackByCard = useCallback(
    (direction: -1 | 1) => {
      const track = trackRef.current;
      if (!track) return;

      clearScrollNormalizeTimer();

      const { stepPx, loopWidth } = getTrackMetrics(track, featuredCount);
      const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

      if (direction === 1) {
        if (loopWidth > 0 && track.scrollLeft >= loopWidth - SCROLL_EDGE_TOLERANCE_PX) {
          track.scrollLeft = Math.max(0, track.scrollLeft - loopWidth);
          void track.offsetWidth;
        }
        if (typeof track.scrollBy === 'function') {
          track.scrollBy({ left: stepPx, behavior });
        }
        return;
      }

      if (loopWidth > 0 && track.scrollLeft <= SCROLL_EDGE_TOLERANCE_PX) {
        track.scrollLeft = track.scrollLeft + loopWidth;
        void track.offsetWidth;
      }
      if (typeof track.scrollBy === 'function') {
        track.scrollBy({ left: -stepPx, behavior });
      }
    },
    [clearScrollNormalizeTimer, featuredCount, prefersReducedMotion],
  );

  const handleTrackScroll = useCallback(() => {
    scheduleScrollNormalize();
  }, [scheduleScrollNormalize]);

  const isAutoScrollActive =
    shouldAutoScrollTrack && isInView && !isPaused && !prefersReducedMotion;

  useEffect(() => {
    if (!isAutoScrollActive) return undefined;
    let intervalId: number | null = null;
    const initialTimeoutId = window.setTimeout(() => {
      scrollTrackByCard(1);
      intervalId = window.setInterval(() => {
        scrollTrackByCard(1);
      }, AUTO_SCROLL_INTERVAL_MS);
    }, AUTO_SCROLL_INITIAL_DELAY_MS);

    return () => {
      window.clearTimeout(initialTimeoutId);
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, [isAutoScrollActive, manualResetVersion, scrollTrackByCard]);

  const markPointerInteraction = () => {
    pointerDownRef.current = true;
    if (pointerFocusTimerRef.current !== null) {
      window.clearTimeout(pointerFocusTimerRef.current);
    }
    pointerFocusTimerRef.current = window.setTimeout(() => {
      pointerFocusTimerRef.current = null;
      pointerDownRef.current = false;
    }, POINTER_FOCUS_GUARD_MS);
  };

  const handleManualStep = (direction: -1 | 1) => {
    scrollTrackByCard(direction);
    setManualResetVersion((version) => version + 1);
  };

  const handleMouseEnter = () => {
    if (!shouldAutoScrollTrack) return;
    if (
      touchPausedRef.current ||
      Date.now() - lastTouchTimeRef.current < TOUCH_MOUSE_SYNTHETIC_GUARD_MS
    ) {
      return;
    }
    hoverPausedRef.current = true;
    syncPausedState();
  };

  const handleMouseLeave = () => {
    hoverPausedRef.current = false;
    syncPausedState();
  };

  const handleFocusCapture = () => {
    if (!shouldAutoScrollTrack) return;
    if (pointerDownRef.current) {
      pointerDownRef.current = false;
      if (pointerFocusTimerRef.current !== null) {
        window.clearTimeout(pointerFocusTimerRef.current);
        pointerFocusTimerRef.current = null;
      }
      return;
    }
    focusPausedRef.current = true;
    syncPausedState();
  };

  const handleBlurCapture = (event: FocusEvent<HTMLElement>) => {
    const nextFocused = event.relatedTarget as Node | null;
    if (nextFocused && event.currentTarget.contains(nextFocused)) return;
    focusPausedRef.current = false;
    syncPausedState();
  };

  const handleMouseDownCapture = () => {
    if (shouldAutoScrollTrack) {
      mousePressedRef.current = true;
      clearScrollNormalizeTimer();
    }
    markPointerInteraction();
  };

  const handleTouchStart = () => {
    if (!shouldAutoScrollTrack) return;
    touchActiveRef.current = true;
    clearScrollNormalizeTimer();
    lastTouchTimeRef.current = Date.now();
    markPointerInteraction();
    if (touchResumeTimerRef.current !== null) {
      window.clearTimeout(touchResumeTimerRef.current);
      touchResumeTimerRef.current = null;
    }
    touchPausedRef.current = true;
    syncPausedState();
  };

  const handleTouchEnd = () => {
    touchActiveRef.current = false;
    lastTouchTimeRef.current = Date.now();
    scheduleScrollNormalize();
    if (touchResumeTimerRef.current !== null) {
      window.clearTimeout(touchResumeTimerRef.current);
    }
    touchResumeTimerRef.current = window.setTimeout(() => {
      touchResumeTimerRef.current = null;
      touchPausedRef.current = false;
      syncPausedState();
    }, TOUCH_RESUME_COOLDOWN_MS);
  };

  if (featuredCount === 0) {
    return null;
  }

  return (
    <section
      ref={sectionRef}
      className="px-4 pt-10 sm:px-6 sm:pt-14"
      aria-label="重点品牌专场"
      onMouseDownCapture={handleMouseDownCapture}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <div className="mx-auto max-w-6xl">
        <HomeSectionHeader
          title="重点品牌专场"
          href="/promotions"
          linkLabel="全部促销"
        />

        {shouldAutoScrollTrack ? (
          <div className="mb-3 flex items-center justify-end gap-2">
            <button
              type="button"
              aria-label="上一组品牌专场"
              onClick={() => handleManualStep(-1)}
              className={`inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full! border-[var(--surface-border)]! px-0! ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} motion-safe:active:scale-[0.975] motion-reduce:transition-none! motion-reduce:hover:transform-none!`}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="下一组品牌专场"
              onClick={() => handleManualStep(1)}
              className={`inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full! border-[var(--surface-border)]! px-0! ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} motion-safe:active:scale-[0.975] motion-reduce:transition-none! motion-reduce:hover:transform-none!`}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div
          ref={trackRef}
          data-featured-layout={shouldAutoScrollTrack ? 'carousel' : 'grid'}
          data-loop-mode={shouldAutoScrollTrack ? 'seamless' : undefined}
          data-auto-scroll-active={isAutoScrollActive ? 'true' : 'false'}
          onScroll={shouldAutoScrollTrack ? handleTrackScroll : undefined}
          className={
            shouldAutoScrollTrack
              ? 'flex snap-x snap-proximity gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
              : 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'
          }
        >
          {resolved.featuredOffers.map((offer) =>
            renderFeaturedOfferCard(offer, shouldAutoScrollTrack, false),
          )}
          {shouldAutoScrollTrack
            ? resolved.featuredOffers.map((offer) =>
                renderFeaturedOfferCard(offer, true, true),
              )
            : null}
        </div>
      </div>
    </section>
  );
}
