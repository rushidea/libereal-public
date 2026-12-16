function positiveInteger(value: string | null, fallback: number) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function pointsPagination(params: URLSearchParams) {
  const pageSize = Math.min(positiveInteger(params.get('pageSize'), positiveInteger(params.get('limit'), 100)), 500);
  const page = Math.min(positiveInteger(params.get('page'), 1), Math.floor(Number.MAX_SAFE_INTEGER / pageSize));
  return { page, pageSize, skip: (page - 1) * pageSize };
}
