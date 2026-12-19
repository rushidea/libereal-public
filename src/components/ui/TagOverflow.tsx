'use client';

import { useId, useState } from 'react';
import { partitionTags } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import styles from './primitives.module.css';

export type TagOverflowProps = {
  tags: readonly string[];
  limit?: number;
  className?: string;
};

export function TagOverflow({ tags, limit, className = '' }: TagOverflowProps) {
  const { visible, overflow, overflowCount } = partitionTags(tags, limit);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const id = useId();
  const show = !dismissed && (focused || hovered || pressed);
  const reset = () => {
    setFocused(false);
    setPressed(false);
    setDismissed(false);
  };
  return (
    <div
      className={`relative min-w-0 ${className}`}
      onPointerLeave={() => setHovered(false)}
    >
      <div className="dv-tag-overflow-row">
        <ul role="list" className="flex min-w-0 gap-2 overflow-hidden">
          {visible.map((tag, index) => (
            <li key={index} title={tag} className={`min-w-0 truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>{tag}</li>
          ))}
        </ul>
        {overflowCount > 0 && (
          <button
            type="button"
            aria-label={`另外 ${overflowCount} 个标签`}
            aria-expanded={show}
            aria-controls={id}
            className={`dv-tag-overflow-more ${styles.tagMore} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] shrink-0 justify-center text-[length:var(--type-meta)]`}
            onFocus={() => { setFocused(true); setDismissed(false); }}
            onBlur={reset}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch') {
                setHovered(true);
                setDismissed(false);
              }
            }}
            onClick={() => {
              if (pressed) { setDismissed(true); setPressed(false); }
              else { setDismissed(false); setPressed(true); }
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !show) return;
              event.preventDefault();
              event.stopPropagation();
              setDismissed(true);
              setPressed(false);
            }}
          >
            +{overflowCount}
          </button>
        )}
      </div>
      {overflowCount > 0 && (
        <ul
          id={id}
          hidden={!show}
          role="list"
          className={`${uiSurfaces.panelElevated} absolute inset-x-0 top-full z-10 min-w-0 overflow-auto rounded-lg p-2 text-[length:var(--type-card-meta)] ${uiSurfaces.text}`}
        >
          {overflow.map((tag, index) => <li key={index} className="break-words">{tag}</li>)}
        </ul>
      )}
    </div>
  );
}
