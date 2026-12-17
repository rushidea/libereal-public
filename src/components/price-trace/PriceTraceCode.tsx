'use client';

import { usePriceTrace } from './PriceTraceProvider';

interface PriceTraceCodeProps {
  itemKey: string;
  separator?: string;
  className?: string;
}

/**
 * Renders the subtle 8-char Crockford Base32 SKU-like trace code directly
 * between product metadata and price. Returns null for guests or disabled states.
 */
export function PriceTraceCode({
  itemKey,
  separator = '',
  className = '',
}: PriceTraceCodeProps) {
  const { enabled, deriveCode } = usePriceTrace();
  if (!enabled) return null;
  const code = deriveCode(itemKey);
  if (!code) return null;

  return (
    <>
      {separator ? (
        <span aria-hidden="true" className="select-none opacity-45">
          {separator}
        </span>
      ) : null}
      <span
        aria-hidden="true"
        data-price-trace-code={code}
        className={`font-mono tabular-nums select-none text-[11px] leading-none text-[var(--brand-color-text-quaternary)] opacity-75 ${className}`}
      >
        {code}
      </span>
    </>
  );
}
