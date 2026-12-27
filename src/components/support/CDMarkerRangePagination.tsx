'use client';

import {
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  buildSliderLandmarks,
  type CDPageRange,
  resolvePageFromAxisRatio,
} from './cd-marker-pagination-utils';
import styles from './CDMarkerRangeSlider.module.css';

type CDMarkerRangePaginationProps = {
  page: number;
  totalPages: number;
  pageRanges: readonly CDPageRange[];
  onPageChange: (nextPage: number) => void;
  showPrevNext?: boolean;
  ariaLabel?: string;
};

export default function CDMarkerRangePagination({
  page,
  totalPages,
  pageRanges,
  onPageChange,
  showPrevNext = false,
  ariaLabel = 'CD 分子分页',
}: CDMarkerRangePaginationProps) {
  const [dragPage, setDragPage] = useState<number | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const trackRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isDraggingRef = useRef(false);
  const dragPageRef = useRef<number | null>(null);
  const grabOffsetRatioRef = useRef(0);
  const pageRef = useRef(page);
  const onPageChangeRef = useRef(onPageChange);

  useEffect(() => {
    pageRef.current = page;
    onPageChangeRef.current = onPageChange;
  }, [page, onPageChange]);

  const isDragging = dragPage !== null;

  useEffect(() => {
    if (!isDragging) {
      return;
    }

    const commitDrag = () => {
      const target = dragPageRef.current;
      isDraggingRef.current = false;
      dragPageRef.current = null;
      grabOffsetRatioRef.current = 0;
      setDragPage(null);

      if (target !== null && target !== pageRef.current) {
        onPageChangeRef.current(target);
      }
    };

    window.addEventListener('pointerup', commitDrag);
    window.addEventListener('pointercancel', commitDrag);
    return () => {
      window.removeEventListener('pointerup', commitDrag);
      window.removeEventListener('pointercancel', commitDrag);
    };
  }, [isDragging]);

  const landmarks = useMemo(() => buildSliderLandmarks(pageRanges, 5), [pageRanges]);

  if (totalPages <= 1 || pageRanges.length <= 1) {
    return null;
  }

  const safePage = Math.min(Math.max(1, page), totalPages);
  const activePage = Math.min(Math.max(1, dragPage ?? safePage), totalPages);
  const activeRange = pageRanges[activePage - 1] ?? pageRanges[0];
  const isPreviewing = dragPage !== null;
  const showTooltip = isPreviewing || isFocused;

  const spanPct = (activeRange.spanRatio * 100).toFixed(4);
  const centerPct = (activeRange.centerRatio * 100).toFixed(4);
  const startPct = (activeRange.startRatio * 100).toFixed(4);
  const capsuleWidthExpr = `max(44px, ${spanPct}%)`;
  const capsuleLeftExpr = `clamp(0px, calc(${centerPct}% - ${capsuleWidthExpr} / 2), calc(100% - ${capsuleWidthExpr}))`;

  const handleTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track) {
      return;
    }
    inputRef.current?.focus({ preventScroll: true });

    const rect = track.getBoundingClientRect();
    let initialTarget = safePage;
    if (rect.width > 0) {
      const xRatio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      if (xRatio >= activeRange.startRatio && xRatio <= activeRange.endRatio) {
        grabOffsetRatioRef.current = xRatio - activeRange.centerRatio;
        initialTarget = activePage;
      } else {
        grabOffsetRatioRef.current = 0;
        initialTarget = resolvePageFromAxisRatio(xRatio, pageRanges);
      }
    }

    isDraggingRef.current = true;
    dragPageRef.current = initialTarget;
    setDragPage(initialTarget);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handleTrackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !trackRef.current) {
      return;
    }
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    const xRatio = (event.clientX - rect.left) / rect.width;
    const effectiveRatio = Math.min(1, Math.max(0, xRatio - grabOffsetRatioRef.current));
    const next = resolvePageFromAxisRatio(effectiveRatio, pageRanges);
    if (next !== dragPageRef.current) {
      dragPageRef.current = next;
      setDragPage(next);
    }
  };

  const handleInputPointerDown = (event: ReactPointerEvent<HTMLInputElement>) => {
    event.stopPropagation();
    isDraggingRef.current = true;
    dragPageRef.current = safePage;
    setDragPage(safePage);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const parsed = Number(event.target.value);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const next = Math.min(totalPages, Math.max(1, Math.round(parsed)));
    if (isDraggingRef.current) {
      dragPageRef.current = next;
      setDragPage(next);
    } else {
      onPageChange(next);
    }
  };

  return (
    <nav
      aria-label={ariaLabel}
      className={`select-none rounded-brand border px-3.5 py-3 sm:px-4 sm:py-3.5 ${uiSurfaces.panel}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
            区间定位
          </span>
          <span
            data-testid="cd-range-readout"
            className={`font-mono text-[length:var(--type-body)] font-medium tabular-nums transition-colors ${
              isPreviewing ? 'text-[var(--brand-color-primary)]' : uiSurfaces.textInteractive
            }`}
          >
            {activeRange.label}
          </span>
          <span
            className={`font-mono text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}
          >
            {activePage} / {totalPages}
          </span>
        </div>

        {showPrevNext ? (
          <div className="flex w-full items-center gap-2 sm:w-auto sm:justify-end">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(Math.max(1, safePage - 1))}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none ${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              上一页
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none ${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
            >
              下一页
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      <div className="relative mt-2 pt-5">
        <div
          ref={trackRef}
          data-testid="cd-range-track"
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          className={styles.trackInteractive}
        >
          {showTooltip ? (
            <div
              aria-hidden="true"
              style={{
                left: `clamp(3.75rem, ${centerPct}%, calc(100% - 3.75rem))`,
              }}
              className="pointer-events-none absolute -top-5 z-10 -translate-x-1/2 whitespace-nowrap rounded-brand-sm bg-[var(--brand-color-primary)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--brand-color-primary-text)] shadow-sm"
            >
              {activeRange.label}
            </div>
          ) : null}

          <div
            aria-hidden="true"
            className="pointer-events-none relative h-3 w-full rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-border-secondary)]/65 dark:border-[var(--brand-color-border-secondary)] dark:bg-[var(--brand-color-bg-subtle)]"
          >
            {totalPages <= 24
              ? pageRanges.slice(1).map((range) => (
                  <span
                    key={range.page}
                    style={{ left: `${(range.startRatio * 100).toFixed(4)}%` }}
                    className="absolute top-1/2 z-0 h-2.5 w-px -translate-x-1/2 -translate-y-1/2 bg-[var(--brand-color-text-tertiary)]/45"
                  />
                ))
              : null}

            <span
              data-testid="cd-range-capsule"
              data-span-pct={spanPct}
              data-start-pct={startPct}
              style={{
                left: capsuleLeftExpr,
                width: capsuleWidthExpr,
              }}
              className={`absolute top-1/2 z-[1] flex h-[24px] -translate-y-1/2 items-center justify-center gap-1 rounded-full transition-[background-color,border-color,box-shadow,transform] duration-150 motion-reduce:transition-none ${styles.glassCapsule} ${
                isPreviewing
                  ? `scale-y-105 motion-reduce:scale-y-100 ${styles.glassCapsuleActive}`
                  : isHovered
                    ? `scale-y-105 motion-reduce:scale-y-100 ${styles.glassCapsuleHover}`
                    : ''
              } ${
                isFocused
                  ? 'ring-2 ring-[var(--brand-color-focus-ring-readable)] ring-offset-2 ring-offset-[var(--brand-color-bg-container)]'
                  : ''
              }`}
            >
              <span className="h-2.5 w-0.5 rounded-full bg-[var(--brand-color-primary-active)]/75 dark:bg-emerald-100/85" />
              <span className="h-2.5 w-0.5 rounded-full bg-[var(--brand-color-primary-active)]/75 dark:bg-emerald-100/85" />
              <span className="h-2.5 w-0.5 rounded-full bg-[var(--brand-color-primary-active)]/75 dark:bg-emerald-100/85" />
            </span>
          </div>

          <input
            ref={inputRef}
            type="range"
            min={1}
            max={totalPages}
            step={1}
            value={activePage}
            aria-label="快速定位 CD 分子区间"
            aria-valuemin={1}
            aria-valuemax={totalPages}
            aria-valuenow={activePage}
            aria-valuetext={`${activeRange.label}（第 ${activePage} / ${totalPages} 页）`}
            onPointerDown={handleInputPointerDown}
            onChange={handleChange}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            className={styles.srRangeInput}
          />
        </div>
      </div>

      {landmarks.length > 0 ? (
        <div className="flex items-center justify-between gap-1">
          {landmarks.map((lm) => (
            <button
              key={lm.page}
              type="button"
              onClick={() => onPageChange(lm.page)}
              aria-label={`跳转到 ${lm.label} 所在区间（第 ${lm.page} 页）`}
              aria-current={activePage === lm.page ? 'page' : undefined}
              className={`relative items-center rounded-brand-xs px-1 py-0.5 font-mono text-[11px] tabular-nums transition-colors before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] ${uiSurfaces.focusRing} ${
                lm.showOnMobile ? 'inline-flex' : 'hidden sm:inline-flex'
              } ${
                activePage === lm.page
                  ? 'font-medium text-[var(--brand-color-text-interactive)]'
                  : `${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text-interactive)]`
              }`}
            >
              {lm.label}
            </button>
          ))}
        </div>
      ) : null}
    </nav>
  );
}
