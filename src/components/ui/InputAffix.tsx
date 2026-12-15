import { useId, type ComponentPropsWithoutRef } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import styles from './primitives.module.css';

export type InputAffixProps = Omit<ComponentPropsWithoutRef<'input'>, 'prefix'> & {
  label: string;
  prefix?: string;
  suffix?: string;
  className?: string;
};

export function InputAffix({ label, prefix, suffix, id, className = '', ...inputProps }: InputAffixProps) {
  const defaultId = useId();
  const inputId = id ?? defaultId;
  const affixClass = `dv-input-affix-slot ${styles.affixSlot} min-w-0 break-all text-[length:var(--type-card-body)]`;
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={inputId} className={`mb-1 block break-words text-[length:var(--type-card-body)] ${uiSurfaces.text}`}>{label}</label>
      <div className="dv-input-affix-group">
        {prefix && <span className={`${affixClass} border-r`}>{prefix}</span>}
        <input
          {...inputProps}
          id={inputId}
          className={`${uiSurfaces.text} ${uiSurfaces.focusRing} min-h-[44px] w-full min-w-0 flex-1 bg-transparent px-2 text-[length:var(--type-body)] ring-inset placeholder:text-[var(--brand-color-text-placeholder-readable)] disabled:opacity-60`}
        />
        {suffix && <span className={`${affixClass} border-l`}>{suffix}</span>}
      </div>
    </div>
  );
}
