'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import LivePhotoMedia from '@/components/ui/LivePhotoMedia';
import type { TopicCardMediaDescriptor } from '@/lib/topic-card-media';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface TopicLinkCardProps {
  href: string;
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  ctaLabel?: string;
  media?: TopicCardMediaDescriptor;
  variant?: 'compact' | 'standard' | 'sidebar';
  className?: string;
  ariaLabel?: string;
  showAccentDot?: boolean;
}

/**
 * Reusable linked topic card with feathered right-side Live-Photo media.
 * Plays one 5s cycle when scrolled into view, then loops while hovered/focused.
 * Day mode blends light editorial art with multiply; night mode inverts matte light
 * backgrounds into crisp screen-blended lines to avoid heavy dark scrims.
 */
export default function TopicLinkCard({
  href,
  title,
  eyebrow,
  description,
  ctaLabel,
  media,
  variant = 'compact',
  className = '',
  ariaLabel,
  showAccentDot = false,
}: TopicLinkCardProps) {
  const [active, setActive] = useState(false);

  const isSidebar = variant === 'sidebar';
  const isStandard = variant === 'standard';
  const maskClass = isSidebar
    ? 'libereal-live-mask-sidebar'
    : isStandard
      ? 'libereal-live-mask-standard'
      : 'libereal-live-mask-compact';

  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
      className={`libereal-topic-card group relative isolate flex min-h-[44px] w-full overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-left transition-[transform,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-[1.5px] hover:border-[var(--brand-color-primary-border-hover)] hover:shadow-[0_10px_24px_-12px_rgba(4,120,87,0.22)] active:translate-y-0 active:scale-[0.985] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 ${
        isSidebar
          ? 'items-center justify-between gap-3 px-3.5 py-2.5'
          : isStandard
            ? 'h-full min-h-[112px] flex-col justify-between p-4'
            : 'h-full min-h-[84px] flex-col justify-between px-4 py-3.5'
      } ${uiSurfaces.focusRing} ${className}`}
    >
      {media ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 z-0 select-none overflow-hidden ${maskClass}`}
        >
          <LivePhotoMedia
            staticSrc={media.staticSrc}
            liveSrc={media.liveSrc}
            tone={media.tone}
            active={active}
            className="h-full w-full"
          />
        </div>
      ) : null}

      {isSidebar ? (
        <>
          <span className="relative z-10 min-w-0 max-w-[78%]">
            <span
              className={`block text-[length:var(--type-card-body)] font-medium leading-[1.4] ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}
            >
              {title}
            </span>
            {eyebrow ? (
              <span
                className={`mt-0.5 flex items-center gap-1.5 truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}
              >
                {showAccentDot && media?.accentColor ? (
                  <span
                    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: media.accentColor }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="truncate">{eyebrow}</span>
              </span>
            ) : null}
          </span>
          <ArrowRight
            className={`relative z-10 h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5 ${uiSurfaces.textInteractive}`}
            aria-hidden="true"
          />
        </>
      ) : (
        <>
          <div className={`relative z-10 min-w-0 ${isStandard ? 'max-w-[74%]' : 'max-w-[80%]'}`}>
            {eyebrow ? (
              <p
                className={`flex items-center gap-1.5 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive}`}
              >
                {showAccentDot && media?.accentColor ? (
                  <span
                    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: media.accentColor }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="min-w-0 truncate tabular-nums">{eyebrow}</span>
              </p>
            ) : null}
            <h3
              className={`${eyebrow ? 'mt-1' : ''} libereal-heading-balance font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${
                isStandard
                  ? 'text-[length:var(--type-card-title-compact)] sm:text-[15px]'
                  : 'text-[length:var(--type-card-title-compact)] sm:text-[14px]'
              } ${uiSurfaces.titleText} group-hover:text-[var(--brand-color-text-interactive)]`}
            >
              {title}
            </h3>
            {description ? (
              <p
                className={`mt-1.5 line-clamp-2 text-[length:var(--type-card-meta)] leading-[1.5] ${uiSurfaces.textSecondary}`}
              >
                {description}
              </p>
            ) : null}
          </div>

          {ctaLabel ? (
            <span
              className={`relative z-10 mt-2.5 inline-flex items-center gap-1 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.textInteractive}`}
            >
              <span>{ctaLabel}</span>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          ) : null}
        </>
      )}
    </Link>
  );
}
