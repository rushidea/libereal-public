import type { CDMarker } from '@/data/cd-markers';

export interface CDPageRange {
  page: number;
  startIndex: number;
  endIndex: number;
  count: number;
  startId: string;
  endId: string;
  label: string;
  startRatio: number;
  endRatio: number;
  spanRatio: number;
  centerRatio: number;
}

export interface CDSliderLandmark {
  page: number;
  label: string;
  showOnMobile: boolean;
}

export function buildCDPageRanges(
  markers: readonly Pick<CDMarker, 'id'>[],
  pageSize: number,
): CDPageRange[] {
  const total = markers.length;
  if (total === 0 || pageSize <= 0) {
    return [];
  }

  const ranges: CDPageRange[] = [];
  for (let start = 0; start < total; start += pageSize) {
    const endExclusive = Math.min(start + pageSize, total);
    const count = endExclusive - start;
    const startId = markers[start].id;
    const endId = markers[endExclusive - 1].id;
    const startRatio = start / total;
    const endRatio = endExclusive / total;
    ranges.push({
      page: ranges.length + 1,
      startIndex: start,
      endIndex: endExclusive,
      count,
      startId,
      endId,
      label: startId === endId ? startId : `${startId} – ${endId}`,
      startRatio,
      endRatio,
      spanRatio: count / total,
      centerRatio: (startRatio + endRatio) / 2,
    });
  }
  return ranges;
}

export function resolvePageFromAxisRatio(
  ratio: number,
  ranges: readonly CDPageRange[],
): number {
  if (ranges.length === 0) {
    return 1;
  }
  const clamped = Math.min(1, Math.max(0, ratio));
  const match = ranges.find((range) => clamped < range.endRatio);
  return match ? match.page : ranges[ranges.length - 1].page;
}

export function buildSliderLandmarks(
  ranges: readonly CDPageRange[],
  maxCount = 5,
): CDSliderLandmark[] {
  if (ranges.length <= 1) {
    return [];
  }

  const count = Math.max(2, Math.min(maxCount, ranges.length));
  const indices: number[] = [];
  const seen = new Set<number>();

  for (let i = 0; i < count; i += 1) {
    const idx = Math.round((i * (ranges.length - 1)) / (count - 1));
    if (!seen.has(idx)) {
      seen.add(idx);
      indices.push(idx);
    }
  }

  const middlePos = Math.floor((indices.length - 1) / 2);

  return indices.map((idx, pos) => {
    const range = ranges[idx];
    const isLast = idx === ranges.length - 1;
    return {
      page: range.page,
      label: isLast ? range.endId : range.startId,
      showOnMobile:
        pos === 0 || pos === indices.length - 1 || (indices.length >= 3 && pos === middlePos),
    };
  });
}

export function getSliderProgress(page: number, totalPages: number): number {
  if (totalPages <= 1) {
    return 0;
  }
  const raw = (page - 1) / (totalPages - 1);
  return Math.min(1, Math.max(0, raw));
}
