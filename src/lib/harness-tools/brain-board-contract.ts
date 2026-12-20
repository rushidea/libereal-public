import { isMonitorId } from './auth';
import { HarnessServiceError } from './inquiry-tools-service';

const ranges = ['7d', 'month', 'quarter', 'half_year', 'year'] as const;
const granularities = ['day', 'week', 'month', 'quarter'] as const;
const dimensions = ['brand', 'category', 'customer_type'] as const;
export type BoardRange = typeof ranges[number];
export type BoardGranularity = typeof granularities[number];
export type BoardDimension = typeof dimensions[number];
export type BoardQuery = { mode: 'daily' } | { mode: 'analytics'; range: BoardRange; granularity: BoardGranularity; dimension?: BoardDimension };
export type DayWindow = { start: string; end: string };
export type Window = { start: number; end: number };
export type Unit = 'count' | 'count_per_day' | 'cny_cents' | 'percent' | 'days' | 'hours';
export type Cell = string | number | null;
export type Metric = { id: string; label: string; unit: Unit; value: number | null; previous?: number | null; yearAgo?: number | null };
export type Subject = { subjectKind: 'inquiry' | 'order' | 'user'; subjectId: string };
type Domain = 'inquiry' | 'pricing' | 'order' | 'purchase' | 'fulfillment' | 'finance' | 'after_sale' | 'marketing' | 'customer';
export type Card = { subjectKind: Subject['subjectKind'] | null; subjectId: string | null; domain: Domain; headline: string; reason: string; nextStep: string };
export type Source = { id: string; label: string; reason: string };
export type Column = { id: string; label: string; unit?: Unit };
export type Row = { cells: Cell[]; subject?: Subject };
export type Details = { columns: Column[]; rows: Row[] };
export type Section = { id: string; label: string; metrics: Metric[]; cards: Card[]; details?: Details };
export type BoardModule = {
  id: string;
  label: string;
  metrics: Metric[];
  series: Array<{ id: string; label: string; unit: Unit; values: (number | null)[]; kind?: 'line' | 'bar' }>;
  table: Details;
  anomalies: Array<{ bucket: number; seriesId: string; reason: string }>;
  notes: string[];
};

const invalid = () => new HarnessServiceError(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '看板查询参数无效');
const defaults: Record<BoardRange, BoardGranularity> = { '7d': 'day', month: 'day', quarter: 'week', half_year: 'month', year: 'month' };

export function brainBoardQuery(params: URLSearchParams, finance: boolean): BoardQuery {
  const fields = new Set<string>();
  for (const [key, value] of params) {
    if (value.length < 1 || value.length > 20 || fields.has(key)
      || !(['mode', 'range', 'granularity'].includes(key) || finance && key === 'dimension')) throw invalid();
    fields.add(key);
  }
  const mode = params.get('mode') ?? 'daily';
  if (mode === 'daily' && [...fields].every(key => key === 'mode')) return { mode };
  if (mode !== 'analytics') throw invalid();

  const range = ranges.find(value => value === (params.get('range') ?? '7d'));
  const rawGranularity = params.get('granularity') ?? 'auto';
  const dimension = dimensions.find(value => value === (params.get('dimension') ?? 'brand'));
  if (!range || !dimension) throw invalid();
  const granularity = rawGranularity === 'auto' ? defaults[range] : granularities.find(value => value === rawGranularity);
  if (!granularity) throw invalid();
  return { mode, range, granularity, ...(finance && { dimension }) };
}

export const dayMilliseconds = 86_400_000;
const shanghaiOffset = 8 * 3_600_000;
export const dateKey = (milliseconds: number) => new Date(milliseconds + shanghaiOffset).toISOString().slice(0, 10);
export const startOfDay = (milliseconds: number) => Math.floor((milliseconds + shanghaiOffset) / dayMilliseconds) * dayMilliseconds - shanghaiOffset;
const dayWindow = (window: Window): DayWindow => ({ start: dateKey(window.start), end: dateKey(window.end) });
const timestamp = (year: number, month: number) => Date.UTC(year, month, 1) - shanghaiOffset;

export function boardWindows(query: Extract<BoardQuery, { mode: 'analytics' }>, now: Date) {
  const today = startOfDay(now.getTime());
  const date = new Date(today + shanghaiOffset);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const steps = { month: 1, quarter: 3, half_year: 6, year: 12 };
  const months = query.range === '7d' ? 0 : steps[query.range];
  const firstMonth = months ? Math.floor(month / months) * months : 0;
  const end = months ? timestamp(year, firstMonth + months) : today + dayMilliseconds;
  const start = months ? timestamp(year, firstMonth) : end - 7 * dayMilliseconds;
  const previous = query.range === 'year' ? null : { start: months ? timestamp(year, firstMonth - months) : start - 7 * dayMilliseconds, end: start };
  const yearAgo = months ? { start: timestamp(year - 1, firstMonth), end: timestamp(year - 1, firstMonth + months) } : null;
  const buckets: Window[] = [];
  for (let cursor = start; cursor < end;) {
    const current = new Date(cursor + shanghaiOffset);
    const width = query.granularity === 'quarter' ? 3 : 1;
    let next: number;
    if (query.granularity === 'day') next = cursor + dayMilliseconds;
    else if (query.granularity === 'week') next = cursor + (7 - (current.getUTCDay() + 6) % 7) * dayMilliseconds;
    else next = timestamp(current.getUTCFullYear(), (Math.floor(current.getUTCMonth() / width) + 1) * width);
    const boundary = Math.min(end, next);
    buckets.push({ start: cursor, end: boundary });
    cursor = boundary;
  }
  const asOf = now.getTime() + 1;
  return {
    period: { ...dayWindow({ start, end }), previous: previous && dayWindow(previous), yearAgo: yearAgo && dayWindow(yearAgo), timeZone: 'Asia/Shanghai' as const },
    current: { start, end: Math.min(end, asOf) }, previous, yearAgo, buckets, asOf,
    bucketDays: buckets.map(dayWindow),
  };
}

export type BoardWindows = ReturnType<typeof boardWindows>;
export type MetricSpec = { id: string; label: string; unit: Unit; kind?: 'line' | 'bar'; chart?: boolean };
type Reading = Record<string, number | null>;
export function metric(id: string, label: string, unit: Unit, value: number | null): Metric {
  return { id, label, unit, value };
}

export const inside = (at: number | null, window: Window) => at !== null && at >= window.start && at < window.end;
export const decimalCents = (amount: number | null | undefined) => {
  if (amount == null) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) ? cents : null;
};
export const integerCents = (amount: bigint | number | null | undefined) => {
  if (amount == null) return null;
  const cents = Number(amount);
  return Number.isSafeInteger(cents) ? cents : null;
};
export function sumCents(amounts: (number | null)[]) {
  let cents = 0;
  for (const amount of amounts) {
    if (amount === null || !Number.isSafeInteger(cents + amount)) return null;
    cents += amount;
  }
  return cents;
}
export const percent = (numerator: number | null, denominator: number | null) =>
  numerator === null || !denominator ? null : Math.round(numerator / denominator * 10_000) / 100;
export const change = (value: number | null, baseline: number | null) =>
  value === null || baseline === null ? null : percent(value - baseline, Math.abs(baseline));
export const average = (values: number[]) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 100) / 100 : null;
export function parsedTime(value: unknown): number | null {
  const time = typeof value === 'string' ? Date.parse(value) : value instanceof Date ? value.getTime() : NaN;
  return Number.isFinite(time) ? time : null;
}

const safeSubjectId = /^(?:c[a-z0-9]{24}|usr_[a-z0-9]{8,24}|id_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|INQ-\d{8}-[A-Z0-9]{4}|INQ-[A-Z0-9]{8}(?:-[A-Z0-9]{4})?|ORD-\d{8}-[A-Z0-9]{4}(?:-\d{1,4})?|ORD-\d{8}-\d{3,8}|ORD-[A-Z0-9]{8}-\d{1,4}|(?:PO|AS)-(?:\d{8}-[A-Z0-9]{4}(?:-\d{1,4})?|\d{8}-\d{3,8}|[A-Z0-9]{8}-[A-Z0-9]{1,4})-\d{2,4})$/;
export const safeSubject = (kind: Subject['subjectKind'], id: string | null): Subject | undefined =>
  id !== null && isMonitorId(id) && safeSubjectId.test(id) ? { subjectKind: kind, subjectId: id } : undefined;

export function card(domain: Domain, headline: string, reason: string, nextStep: string, subject?: Subject): Card {
  return { subjectKind: subject?.subjectKind ?? null, subjectId: subject?.subjectId ?? null, domain, headline, reason, nextStep };
}
export function detailRow(cells: Cell[], subject?: Subject): Row {
  return { cells, ...(subject && { subject }) };
}
export const detailLimit = 40;
export const cardLimit = 20;

export function boardModule(id: string, label: string, specs: MetricSpec[], windows: BoardWindows,
  readWindow: (window: Window) => Reading, table: Details, notes: string[]): BoardModule {
  const current = readWindow(windows.current);
  const previous = windows.previous && readWindow(windows.previous);
  const yearAgo = windows.yearAgo && readWindow(windows.yearAgo);
  const readings = windows.buckets.map(bucket => bucket.start < windows.asOf
    ? readWindow({ ...bucket, end: Math.min(bucket.end, windows.asOf) }) : null);
  const series = specs.filter(spec => spec.chart !== false).map(spec => ({
    id: spec.id, label: spec.label, unit: spec.unit, values: readings.map(row => row?.[spec.id] ?? null),
    ...(spec.kind && { kind: spec.kind }),
  }));
  const anomalies = series.flatMap(line => line.values.flatMap((value, bucket) => {
    if (value === null || bucket < 3 || windows.buckets[bucket].end > windows.asOf) return [];
    const span = windows.buckets[bucket].end - windows.buckets[bucket].start;
    const comparable = line.values.slice(0, bucket).slice(-6).flatMap((entry, index, recent) => {
      const reference = windows.buckets[bucket - recent.length + index];
      return entry !== null && reference.end - reference.start === span ? [entry] : [];
    });
    const baseline = average(comparable);
    if (comparable.length < 3 || baseline === null || baseline <= 0) return [];
    if (Math.abs(value - baseline) < (line.unit === 'percent' ? 10 : 1) || (value <= baseline * 2 && value >= baseline / 2)) return [];
    const direction = value > baseline ? '超过近期同长度区间均值的两倍' : '低于近期同长度区间均值的一半';
    return [{ bucket, seriesId: line.id, reason: direction + '，请查看下方明细。' }];
  })).slice(0, detailLimit);

  return {
    id, label, series, table: { ...table, rows: table.rows.slice(0, detailLimit) }, anomalies,
    metrics: specs.map(({ id, label, unit }) => ({ id, label, unit, value: current[id] ?? null,
      ...(previous && { previous: previous[id] ?? null }), ...(yearAgo && { yearAgo: yearAgo[id] ?? null }) })),
    notes: table.rows.length > detailLimit ? [...notes, '明细只列前 40 行，汇总和趋势包含所选范围的完整记录。'] : notes,
  };
}

export const siteScope = { currency: 'CNY', dataScope: 'website' } as const;
