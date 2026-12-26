import { uiSurfaces } from '@/lib/ui-surfaces';

export const calculatorPanelClass = `${uiSurfaces.panel} rounded-brand-lg`;
export const calculatorSubPanelClass = `${uiSurfaces.panelStrong} rounded-brand`;
export const calculatorResultClass = `${uiSurfaces.panel} rounded-brand`;

export const calculatorInputClass =
  `${uiSurfaces.input} min-h-[44px] w-full rounded-brand border border-[var(--input-border)] px-3 py-2 text-base tabular-nums text-[var(--brand-color-text)] sm:text-sm ${uiSurfaces.focusRing} focus:border-[var(--brand-color-primary)]`;

export const calculatorSaveInputClass =
  `${uiSurfaces.input} mb-2 min-h-[44px] w-full rounded-brand border border-[var(--brand-color-primary-border)] px-3 py-2 text-base text-[var(--brand-color-text)] sm:text-sm ${uiSurfaces.focusRing} focus:border-[var(--brand-color-primary)]`;

export const calculatorCompactInputClass =
  `${uiSurfaces.inputCompact} min-h-[40px] w-full rounded-brand px-2.5 py-1.5 text-base tabular-nums text-[var(--brand-color-text)] sm:text-sm ${uiSurfaces.focusRing} focus:border-[var(--brand-color-primary)]`;

export const calculatorTableInputClass =
  `${uiSurfaces.inputCompact} min-h-[40px] w-full rounded-brand px-2.5 py-1.5 text-base tabular-nums text-[var(--brand-color-text)] sm:text-sm ${uiSurfaces.focusRing} focus:border-[var(--brand-color-primary)]`;

export const calculatorTextareaClass =
  `${uiSurfaces.input} w-full resize-y rounded-brand border border-[var(--input-border)] px-3 py-2.5 font-mono text-base leading-relaxed text-[var(--brand-color-text)] sm:text-sm ${uiSurfaces.focusRing} focus:border-[var(--brand-color-primary)]`;
