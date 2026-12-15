'use client';

import { useRef, useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export function ClipboardButton({ value, label, disabled }: { value: string; label: string; disabled?: boolean }) {
  const [feedback, setFeedback] = useState<{ value: string; message: string } | null>(null);
  const request = useRef(0);
  const copy = async () => {
    const id = ++request.current;
    setFeedback(null);
    let message = '已复制';
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      message = '复制失败';
    }
    if (id === request.current) setFeedback({ value, message });
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        className={`${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] px-2 text-[length:var(--type-button)]`}
        onClick={() => { void copy(); }}
      >
        {label}
      </button>
      <span role="status" className="sr-only">{feedback?.value === value ? feedback.message : ''}</span>
    </>
  );
}
