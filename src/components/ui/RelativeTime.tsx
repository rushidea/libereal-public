'use client';

import { useId, useMemo, useSyncExternalStore } from 'react';
import { formatRelativeTime } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatDate, getTimestamp, type DateInput, type FormatDateOptions } from './formatDate';

export type RelativeTimeProps = FormatDateOptions & {
  value: DateInput;
  now?: Date | number;
  className?: string;
};

const minute = 60_000;
const getServerMinute = () => null;
const noop = () => () => {};

function subscribeMinute(update: () => void, timestamp: number) {
  let interval: ReturnType<typeof setInterval> | undefined;
  const elapsed = Date.now() - timestamp;
  const intoMinute = ((elapsed % minute) + minute) % minute;
  const timeout = setTimeout(() => {
    update();
    interval = setInterval(update, minute);
  }, minute - intoMinute);
  return () => {
    clearTimeout(timeout);
    clearInterval(interval);
  };
}

function createClock(timestamp: number, now?: number) {
  const valid = Number.isFinite(timestamp);
  return {
    subscribe: now === undefined && valid ? (update: () => void) => subscribeMinute(update, timestamp) : noop,
    getSnapshot: () => now ?? (valid ? timestamp + Math.floor((Date.now() - timestamp) / minute) * minute : 0),
  };
}

export function RelativeTime({ value, now, locale, timeZone, className = '' }: RelativeTimeProps) {
  const preciseId = useId();
  const timestamp = getTimestamp(value);
  const capturedNow = now === undefined ? undefined : getTimestamp(now);
  const clock = useMemo(() => createClock(timestamp, capturedNow), [timestamp, capturedNow]);
  const reference = useSyncExternalStore(clock.subscribe, clock.getSnapshot, getServerMinute);
  const styles = `tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} ${className}`;
  if (!Number.isFinite(timestamp)) return <span className={styles}>—</span>;

  const date = new Date(timestamp);
  const precise = formatDate(date, { locale, timeZone: timeZone ?? (reference === null ? 'UTC' : undefined) });
  const label = reference !== null && Number.isFinite(reference) && timestamp <= reference
    ? formatRelativeTime(date, reference)
    : precise;
  return (
    <time
      dateTime={date.toISOString()}
      title={precise}
      aria-describedby={label !== precise ? preciseId : undefined}
      tabIndex={0}
      className={`group ${styles} ${uiSurfaces.focusRing}`}
    >
      {label}
      {label !== precise && (
        <>
          <span id={preciseId} className="sr-only">{precise}</span>
          <span aria-hidden="true" className="hidden break-words group-focus:inline">（{precise}）</span>
        </>
      )}
    </time>
  );
}
