export type DateInput = Date | string | number;
export type FormatDateOptions = { locale?: string; timeZone?: string };

const isoDate = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/;

export function getTimestamp(value: DateInput): number {
  if (typeof value !== 'string') {
    return value instanceof Date ? value.getTime() : new Date(value).getTime();
  }

  // Interpret ISO-shaped strings without an offset as UTC in every environment.
  const match = isoDate.exec(value);
  if (!match) return Number.NaN;
  const [, day, hour = '00', minute = '00', second = '00', fraction = '', offset = 'Z'] = match;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day ||
    Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    return Number.NaN;
  }
  const millis = fraction.slice(1, 4).padEnd(3, '0');
  const zone = offset.toUpperCase().replace(/^([+-]\d{2})(\d{2})$/, '$1:$2');
  if (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59)) return Number.NaN;
  return Date.parse(`${day}T${hour}:${minute}:${second}.${millis}${zone}`);
}

export function formatDate(value: DateInput, { locale = 'zh-CN', timeZone }: FormatDateOptions = {}) {
  const timestamp = getTimestamp(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat(locale, {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset',
  }).format(timestamp);
}
