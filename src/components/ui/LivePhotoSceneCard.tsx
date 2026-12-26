'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import LivePhotoMedia from '@/components/ui/LivePhotoMedia';

export interface LivePhotoSceneCardProps {
  href: string;
  staticSrc: string;
  liveSrc?: string;
  alt: string;
  className?: string;
  scrimClassName?: string;
  imgClassName?: string;
  children: ReactNode;
  loading?: 'eager' | 'lazy';
}

/**
 * Full-bleed photography card wrapper for /scenes directory cards.
 * Keeps Server Component content clean while adding first-view + hover Live-Photo playback.
 */
export default function LivePhotoSceneCard({
  href,
  staticSrc,
  liveSrc,
  alt,
  className = '',
  scrimClassName = 'inset-0 bg-gradient-to-t from-black/78 via-black/30 to-black/8',
  imgClassName = 'libereal-light-media motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]',
  children,
  loading = 'lazy',
}: LivePhotoSceneCardProps) {
  const [active, setActive] = useState(false);

  return (
    <Link
      href={href}
      data-light-tier="card"
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
      className={className}
    >
      <div className="absolute inset-0 bg-[var(--surface-muted)]">
        <LivePhotoMedia
          staticSrc={staticSrc}
          liveSrc={liveSrc}
          alt={alt}
          tone="photo"
          active={active}
          loading={loading}
          className="h-full w-full"
          imgClassName={imgClassName}
        />
      </div>
      <div className={`pointer-events-none absolute ${scrimClassName}`} aria-hidden="true" />
      {children}
    </Link>
  );
}
