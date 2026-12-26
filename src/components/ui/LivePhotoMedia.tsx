'use client';

import { useEffect, useRef, useState } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const INITIAL_PLAY_DURATION_MS = 5000;

export interface LivePhotoMediaProps {
  staticSrc: string;
  liveSrc?: string;
  alt?: string;
  tone?: 'editorial-light' | 'photo';
  className?: string;
  imgClassName?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  /** Controlled hover/focus state from parent card when interactive surface wraps the media. */
  active?: boolean;
  /** Play a single 5s cycle when first scrolled into view (default true). */
  playOnceOnView?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Dual-layer Live-Photo image:
 * - Static WebP stays mounted underneath (zero layout shift, instant paint).
 * - Animated WebP mounts ONLY after the static image finishes loading, preventing
 *   any white-blank flash when the animation ends and fades back to static.
 * - On first viewport entry (when playOnceOnView=true), plays one 5s cycle then
 *   pauses back to static; subsequent hover/focus keeps playing until leave/blur.
 * - Honors prefers-reduced-motion automatically.
 */
export default function LivePhotoMedia({
  staticSrc,
  liveSrc,
  alt = '',
  tone = 'photo',
  className = '',
  imgClassName = '',
  loading = 'lazy',
  fetchPriority,
  active = false,
  playOnceOnView = true,
}: LivePhotoMediaProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const staticImgRef = useRef<HTMLImageElement>(null);
  const timerRef = useRef<number | null>(null);
  const hasAutoPlayedRef = useRef(false);
  const [staticReady, setStaticReady] = useState(false);
  const [introPlaying, setIntroPlaying] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const [autoMountLive, setAutoMountLive] = useState(false);
  const [liveFailed, setLiveFailed] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const img = staticImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setStaticReady(true);
    } else {
      setStaticReady(false);
    }
  }, [staticSrc]);

  useEffect(() => {
    const sync = () => setReduced(prefersReducedMotion());
    sync();
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(REDUCED_MOTION_QUERY);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!playOnceOnView || !liveSrc || reduced || hasAutoPlayedRef.current) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !hasAutoPlayedRef.current) {
          hasAutoPlayedRef.current = true;
          setAutoMountLive(true);
          setIntroPlaying(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: '60px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [liveSrc, playOnceOnView, reduced]);

  useEffect(() => {
    if (!introPlaying || !liveReady || reduced) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setIntroPlaying(false);
      timerRef.current = null;
    }, INITIAL_PLAY_DURATION_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [introPlaying, liveReady, reduced]);

  const mountLive = Boolean(staticReady && liveSrc && !reduced && !liveFailed && (autoMountLive || active));
  const showLive = Boolean(mountLive && liveReady && (active || introPlaying));

  return (
    <div
      ref={containerRef}
      data-live-tone={tone}
      className={`libereal-live-photo-root ${className}`}
      aria-hidden={alt === '' ? true : undefined}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={staticImgRef}
        src={staticSrc}
        alt={alt}
        loading={loading}
        fetchPriority={fetchPriority}
        decoding="async"
        draggable={false}
        onLoad={() => setStaticReady(true)}
        onError={() => setStaticReady(true)}
        className={`libereal-live-photo-img libereal-live-photo-static ${imgClassName}`}
      />
      {mountLive ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={liveSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          onLoad={() => setLiveReady(true)}
          onError={() => {
            setLiveFailed(true);
            setIntroPlaying(false);
          }}
          data-active={showLive ? 'true' : 'false'}
          className={`libereal-live-photo-img libereal-live-photo-anim ${imgClassName}`}
        />
      ) : null}
    </div>
  );
}
