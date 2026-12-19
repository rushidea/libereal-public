'use client';

import { useId, type KeyboardEvent } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

type Option = { value: string; label: string; shortLabel?: string; disabled?: boolean };

export type SegmentedControlProps = {
  label: string;
  options: readonly Option[];
  value: string;
  onChange: (value: string) => void;
  name?: string;
  disabled?: boolean;
  size?: 'default' | 'compact';
  className?: string;
};

export function SegmentedControl({
  label,
  options,
  value,
  onChange,
  name,
  disabled,
  size = 'default',
  className = '',
}: SegmentedControlProps) {
  const id = useId();
  const enabled = options.filter((option) => !option.disabled);
  const selected = enabled.find((option) => option.value === value) ?? enabled[0];
  const isCompact = size === 'compact';

  const move = (event: KeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown') return;
    const group = event.currentTarget.closest('fieldset');
    if (!group) return;
    const controls = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]:not(:disabled)'));
    const index = controls.indexOf(event.currentTarget);
    const reverse = key === 'ArrowLeft' || key === 'ArrowUp';
    const next = controls[(index + (reverse ? controls.length - 1 : 1)) % controls.length];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
  };

  return (
    <fieldset
      aria-label={label}
      role="radiogroup"
      disabled={disabled}
      className={`dv-segmented min-w-0 max-w-full ${isCompact ? 'shrink-0' : 'flex-wrap'} ${className}`}
    >
      {options.map((option) => (
        <label key={option.value} className="relative min-w-0">
          <input
            type="radio"
            className="peer sr-only"
            name={name ?? id}
            aria-label={option.shortLabel ? option.label : undefined}
            checked={value === option.value}
            value={option.value}
            disabled={option.disabled}
            tabIndex={option === selected ? 0 : -1}
            onChange={() => onChange(option.value)}
            onKeyDown={move}
          />
          <span
            className={`flex cursor-pointer items-center justify-center rounded-md ${
              isCompact
                ? "relative h-[26px] min-w-0 whitespace-nowrap px-2.5 text-[length:var(--type-meta)] after:absolute after:-inset-y-[9px] after:inset-x-0 after:content-[''] lg:h-7 lg:after:hidden"
                : 'min-h-[44px] min-w-[44px] break-all px-3 text-[length:var(--type-button)]'
            } ${uiSurfaces.textSecondary} peer-checked:bg-[var(--brand-color-primary)] peer-checked:text-[var(--brand-color-primary-text)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--brand-color-focus-ring-readable)] peer-disabled:cursor-not-allowed peer-disabled:opacity-60`}
          >
            {option.shortLabel ? (
              <>
                <span className="sm:hidden">{option.shortLabel}</span>
                <span className="hidden sm:inline">{option.label}</span>
              </>
            ) : (
              option.label
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
