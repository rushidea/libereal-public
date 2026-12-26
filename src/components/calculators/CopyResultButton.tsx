'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';

type CopyResultButtonProps = {
  text: string;
  label?: string;
  className?: string;
};

export default function CopyResultButton({
  text,
  label = '复制结果',
  className = '',
}: CopyResultButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-brand px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} ${className}`}
    >
      {copied ? (
        <>
          <Check className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
          已复制
        </>
      ) : (
        <>
          <Copy className="h-4 w-4" aria-hidden="true" />
          {label}
        </>
      )}
    </button>
  );
}
