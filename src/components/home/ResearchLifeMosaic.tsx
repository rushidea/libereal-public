'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent,
} from 'react';

import {
  RESEARCH_LIFE_AUTO_ROTATE_MS,
  RESEARCH_LIFE_SLIDES,
} from '@/components/home/ResearchLifeCarousel';
import { heroParallaxOffset, HERO_PARALLAX_DESKTOP_QUERY } from '@/components/home/hero-parallax';
import { uiSurfaces } from '@/lib/ui-surfaces';

const DESKTOP_SLOTS = [
  { left: '50%', top: '48%', width: '56%', rotate: 0, zIndex: 20 },
  { left: '12%', top: '18%', width: '20%', rotate: -4, zIndex: 9 },
  { left: '88%', top: '18%', width: '20%', rotate: 4, zIndex: 8 },
  { left: '11%', top: '50%', width: '19%', rotate: 2, zIndex: 7 },
  { left: '89%', top: '50%', width: '19%', rotate: -2, zIndex: 6 },
  { left: '12%', top: '82%', width: '20%', rotate: 4, zIndex: 5 },
  { left: '88%', top: '82%', width: '20%', rotate: -4, zIndex: 4 },
] as const;

const MOBILE_SLOTS = [
  { left: '50%', top: '28%', width: '88%', rotate: 0, zIndex: 20 },
  { left: '17%', top: '69%', width: '29%', rotate: -3, zIndex: 9 },
  { left: '50%', top: '69%', width: '29%', rotate: 1, zIndex: 8 },
  { left: '83%', top: '69%', width: '29%', rotate: 3, zIndex: 7 },
  { left: '17%', top: '89%', width: '29%', rotate: 2, zIndex: 6 },
  { left: '50%', top: '89%', width: '29%', rotate: -1, zIndex: 5 },
  { left: '83%', top: '89%', width: '29%', rotate: -3, zIndex: 4 },
] as const;

const mosaicControl = `h-11 w-11 items-center justify-center rounded-full border shadow-sm transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.bgContainer} ${uiSurfaces.border} ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`;

function getSlotStyle(position: number): CSSProperties {
  const desktop = DESKTOP_SLOTS[position];
  const mobile = MOBILE_SLOTS[position];
  return {
    '--slot-mobile-left': mobile.left,
    '--slot-mobile-top': mobile.top,
    '--slot-mobile-width': mobile.width,
    '--slot-mobile-rotate': `${mobile.rotate}deg`,
    '--slot-desktop-left': desktop.left,
    '--slot-desktop-top': desktop.top,
    '--slot-desktop-width': desktop.width,
    '--slot-desktop-rotate': `${desktop.rotate}deg`,
    zIndex: desktop.zIndex,
  } as CSSProperties;
}

export default function ResearchLifeMosaic({ parallax = false }: { parallax?: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [interactionPaused, setInteractionPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const activeSlide = RESEARCH_LIFE_SLIDES[activeIndex];
  const hasMultipleSlides = RESEARCH_LIFE_SLIDES.length > 1;

  useEffect(() => {
    if (!parallax) return;
    const section = sectionRef.current;
    if (!section) return;

    const desktopQuery = window.matchMedia(HERO_PARALLAX_DESKTOP_QUERY);
    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let listening = false;

    const paint = () => {
      frame = 0;
      const allow = desktopQuery.matches && !reduceQuery.matches;
      const distance = Math.max(0, -section.getBoundingClientRect().top);
      section.querySelectorAll<HTMLElement>('[data-hero-parallax]').forEach((node) => {
        const offset = heroParallaxOffset(distance, Number(node.dataset.heroParallax), allow);
        node.style.transform = offset === 0 ? '' : `translate3d(0, ${offset.toFixed(2)}px, 0)`;
      });
    };

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(paint);
    };

    const sync = () => {
      const allow = desktopQuery.matches && !reduceQuery.matches;
      if (allow && !listening) {
        listening = true;
        window.addEventListener('scroll', onScroll, { passive: true });
      } else if (!allow && listening) {
        listening = false;
        window.removeEventListener('scroll', onScroll);
        if (frame) window.cancelAnimationFrame(frame);
        frame = 0;
      }
      paint();
    };

    sync();
    desktopQuery.addEventListener('change', sync);
    reduceQuery.addEventListener('change', sync);
    return () => {
      if (listening) window.removeEventListener('scroll', onScroll);
      desktopQuery.removeEventListener('change', sync);
      reduceQuery.removeEventListener('change', sync);
      if (frame) window.cancelAnimationFrame(frame);
      section.querySelectorAll<HTMLElement>('[data-hero-parallax]').forEach((node) => {
        node.style.transform = '';
      });
    };
  }, [parallax]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotionPreference = () => {
      if (mediaQuery.matches) setAutoRotate(false);
    };
    updateMotionPreference();
    mediaQuery.addEventListener('change', updateMotionPreference);
    return () => mediaQuery.removeEventListener('change', updateMotionPreference);
  }, []);

  useEffect(() => {
    if (!hasMultipleSlides || !autoRotate || interactionPaused || focusPaused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % RESEARCH_LIFE_SLIDES.length);
    }, RESEARCH_LIFE_AUTO_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [activeIndex, autoRotate, focusPaused, hasMultipleSlides, interactionPaused]);

  const selectPrevious = () => {
    setActiveIndex((current) => (
      current - 1 + RESEARCH_LIFE_SLIDES.length
    ) % RESEARCH_LIFE_SLIDES.length);
  };

  const selectNext = () => {
    setActiveIndex((current) => (current + 1) % RESEARCH_LIFE_SLIDES.length);
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const startX = touchStartX.current;
    touchStartX.current = null;
    setInteractionPaused(false);
    if (startX === null) return;
    const distance = startX - event.changedTouches[0].clientX;
    if (Math.abs(distance) < 40) return;
    if (distance > 0) selectNext();
    else selectPrevious();
  };

  if (!activeSlide) return null;

  return (
    <section
      ref={sectionRef}
      className={`overflow-hidden rounded-xl ${uiSurfaces.panel}`}
      aria-label="中央大图与四周小图科研生活轮播"
      onFocusCapture={() => setFocusPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusPaused(false);
      }}
    >
      <div className="relative px-3 pb-5 pt-7 sm:px-8 sm:pb-7 sm:pt-9">
        <h2
          className={`mx-11 text-center text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
          data-hero-parallax={parallax ? '0.05' : undefined}
        >
          科研生活，<span className={uiSurfaces.textInteractive}>全搞定。</span>
        </h2>

        {hasMultipleSlides && (
          <button
            type="button"
            onClick={() => { setAutoRotate((enabled) => !enabled); setFocusPaused(false); }}
            className={`absolute right-3 top-3 inline-flex sm:right-5 sm:top-5 ${mosaicControl}`}
            aria-label={autoRotate ? '暂停照片轮换' : '继续照片轮换'}
          >
            {autoRotate ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          </button>
        )}

        <div
          className="relative mt-4 h-[31rem] touch-pan-y sm:h-[28rem]"
          onMouseEnter={() => setInteractionPaused(true)}
          onMouseLeave={() => setInteractionPaused(false)}
          onTouchStart={(event) => {
            touchStartX.current = event.touches[0].clientX;
            setInteractionPaused(true);
          }}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => {
            touchStartX.current = null;
            setInteractionPaused(false);
          }}
        >
          {RESEARCH_LIFE_SLIDES.map((slide, index) => {
            const position = (index - activeIndex + RESEARCH_LIFE_SLIDES.length) % RESEARCH_LIFE_SLIDES.length;
            if (position >= DESKTOP_SLOTS.length) return null;

            const active = position === 0;
            return (
              <button
                key={slide.title}
                type="button"
                onClick={() => setActiveIndex(index)}
                className={`absolute left-[var(--slot-mobile-left)] top-[var(--slot-mobile-top)] aspect-[3/2] w-[var(--slot-mobile-width)] -translate-x-1/2 -translate-y-1/2 rotate-[var(--slot-mobile-rotate)] overflow-hidden rounded-lg border-[3px] bg-[var(--brand-color-bg-subtle)] shadow-md motion-safe:transition-[left,top,width,rotate] motion-safe:duration-500 motion-safe:ease-[var(--brand-motion-ease-out)] sm:left-[var(--slot-desktop-left)] sm:top-[var(--slot-desktop-top)] sm:w-[var(--slot-desktop-width)] sm:rotate-[var(--slot-desktop-rotate)] sm:border-4 ${uiSurfaces.border} ${uiSurfaces.focusRing} ${active ? 'cursor-default' : 'cursor-pointer hover:brightness-105'}`}
                style={getSlotStyle(position)}
                aria-label={active ? slide.title : `将${slide.title}移到中央`}
                aria-current={active ? 'true' : undefined}
              >
                <Image
                  src={slide.image}
                  alt={slide.alt}
                  fill
                  sizes={active ? '(min-width: 640px) 56vw, 88vw' : '(min-width: 640px) 20vw, 29vw'}
                  className={`object-contain drop-shadow-[0_10px_18px_rgba(15,23,42,0.14)] dark:drop-shadow-[0_12px_22px_rgba(0,0,0,0.45)] ${active ? 'p-3 pb-16 sm:p-5 sm:pb-24' : 'p-2 sm:p-3'}`}
                />
                {active && <PromotionCaption slide={slide} />}
              </button>
            );
          })}

          {hasMultipleSlides && <>
            <button
              type="button"
              onClick={selectPrevious}
              className={`absolute left-2 top-1/2 z-30 hidden -translate-y-1/2 sm:inline-flex ${mosaicControl}`}
              aria-label="上一张照片"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={selectNext}
              className={`absolute right-2 top-1/2 z-30 hidden -translate-y-1/2 sm:inline-flex ${mosaicControl}`}
              aria-label="下一张照片"
            >
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </>}
        </div>

        <div className="mt-4 flex flex-col items-center" data-hero-parallax={parallax ? '0.03' : undefined}>
          {activeSlide.href ? (
            <Link href={activeSlide.href} className={`${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}>
              {activeSlide.ctaLabel}
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          ) : (
            <span className={`text-[length:var(--type-button)] font-medium ${uiSurfaces.textSecondary}`}>{activeSlide.title}</span>
          )}

          {hasMultipleSlides && (
            <div className="-mx-3 flex flex-wrap items-center justify-center self-stretch sm:mx-0">
              {RESEARCH_LIFE_SLIDES.map((slide, index) => (
                <button
                  key={slide.title}
                  type="button"
                  onClick={() => setActiveIndex(index)}
                  className={`inline-flex size-11 shrink-0 items-center justify-center rounded-md ${uiSurfaces.focusRing}`}
                  aria-label={`切换到${slide.title}`}
                  aria-pressed={index === activeIndex}
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 rounded-full motion-safe:transition-[width,background-color] ${index === activeIndex ? 'w-7 bg-[var(--brand-color-text-interactive)]' : 'w-2 bg-[var(--brand-color-text-secondary)] opacity-55'}`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function PromotionCaption({ slide }: { slide: (typeof RESEARCH_LIFE_SLIDES)[number] }) {
  return (
    <span
      data-research-promotion-caption
      className={`absolute inset-x-0 bottom-0 border-t px-4 py-3 text-left backdrop-blur-sm sm:px-5 sm:py-3.5 ${uiSurfaces.border} bg-[var(--brand-color-bg-container)]/92`}
    >
      <span className={`block text-[15px] font-medium leading-[1.25] tracking-[-0.01em] sm:text-[17px] ${uiSurfaces.titleText}`}>
        {slide.title}
      </span>
      <span className={`mt-1 hidden text-[13px] leading-[1.5] sm:line-clamp-2 ${uiSurfaces.textSecondary}`}>
        {slide.description}
      </span>
    </span>
  );
}
