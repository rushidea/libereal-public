'use client';

import { useId, type KeyboardEvent } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

type Option = { value: string; label: string; disabled?: boolean };

export type SegmentedControlProps = {
  label: string;
  options: readonly Option[];
  value: string;
  onChange: (value: string) => void;
  name?: string;
  disabled?: boolean;
  className?: string;
};

export function SegmentedControl({ label, options, value, onChange, name, disabled, className = '' }: SegmentedControlProps) {
  const id = useId();
  const enabled = options.filter((option) => !option.disabled);
  const selected = enabled.find((option) => option.value === value) ?? enabled[0];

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
      className={`dv-segmented min-w-0 max-w-full flex-wrap ${className}`}
    >
      {options.map((option) => (
        <label key={option.value} className="relative min-w-0">
          <input
            type="radio"
            className="peer sr-only"
            name={name ?? id}
            checked={value === option.value}
            value={option.value}
            disabled={option.disabled}
            tabIndex={option === selected ? 0 : -1}
            onChange={() => onChange(option.value)}
            onKeyDown={move}
          />
          <span className={`flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center break-all rounded-md px-3 text-[length:var(--type-button)] ${uiSurfaces.textSecondary} peer-checked:bg-[var(--brand-color-primary)] peer-checked:text-[var(--brand-color-primary-text)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--brand-color-focus-ring-readable)] peer-disabled:cursor-not-allowed peer-disabled:opacity-60`}>
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
