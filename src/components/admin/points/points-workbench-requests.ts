'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminErrorMessage, useAdminMfaAction } from '@/components/admin/workbench';

export async function pointsRequest<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const data: T & { error?: unknown } = (await response.json().catch(() => null)) ?? {};
  return { ok: response.ok, status: response.status, data, error: data.error };
}

export function usePointsResource<T>(url: string | null, fallback: string) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ url: string; version: number; data?: T; error?: string }>();
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    async function load(path: string) {
      try {
        const response = await pointsRequest<T>(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setResult(response.ok
          ? { url: path, version, data: response.data }
          : { url: path, version, error: adminErrorMessage(response.error, { status: response.status, fallback }) });
      } catch {
        if (!controller.signal.aborted) setResult({ url: path, version, error: adminErrorMessage(null, { fallback }) });
      }
    }
    void load(url);
    return () => controller.abort();
  }, [url, version, fallback]);

  const current = result?.url === url ? result : undefined;
  return {
    data: current?.data,
    error: current?.version === version ? current?.error : undefined,
    loading: Boolean(url && current?.version !== version),
    reload,
  };
}

export function usePointsMutation() {
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const [error, setError] = useState('');

  async function mutate<T extends object>(
    url: string, method: 'POST' | 'PATCH' | 'DELETE', body: object | undefined, fallback: string,
  ): Promise<T | undefined> {
    setError('');
    try {
      const result = await runWithMfa((stepUpToken) => pointsRequest<T>(url, {
        method,
        headers: body
          ? { 'Content-Type': 'application/json' }
          : stepUpToken ? { 'x-step-up-token': stepUpToken } : undefined,
        body: body ? JSON.stringify({ ...body, stepUpToken }) : undefined,
      }));
      if (result.kind === 'response') {
        if (result.response.ok) return result.response.data;
        setError(adminErrorMessage(result.response.error, { status: result.response.status, fallback }));
      }
      if (result.kind === 'authenticator-required') setError(result.message);
    } catch {
      setError(adminErrorMessage(null, { fallback }));
    }
  }

  return {
    mutate, error, setError, saving: mfaPending,
    mfaDialog: mfaDialog ? createPortal(mfaDialog, document.body) : null,
  };
}

export function usePointsList<T extends { total?: number }>(url: string | null, filterKey: string, fallback: string) {
  const [query, setQuery] = useState({ q: '', filter: '', walletType: '', page: 1, pageSize: 20 });
  const params = new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize) });
  if (query.q.trim()) params.set('q', query.q.trim());
  if (query.walletType) params.set('walletType', query.walletType);
  if (query.filter) params.set(filterKey, query.filter);
  const resource = usePointsResource<T>(url && `${url}?${params}`, fallback);
  const total = resource.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / query.pageSize));

  if (resource.data?.total !== undefined && query.page > lastPage && !resource.loading) {
    setQuery({ ...query, page: lastPage });
  }

  return {
    ...resource,
    ...query,
    total,
    search: (q: string) => setQuery((current) => ({ ...current, q, page: 1 })),
    filterWallet: (walletType: string) => setQuery(current => ({ ...current, walletType, page: 1 })),
    filterBy: (filter: string) => setQuery((current) => ({ ...current, filter, page: 1 })),
    reset: () => setQuery((current) => ({ ...current, q: '', filter: '', walletType: '', page: 1 })),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      disabled: resource.loading || Boolean(resource.error),
      onPageChange: (page: number) => setQuery((current) => ({ ...current, page })),
      onPageSizeChange: (pageSize: number, page: 1) => setQuery((current) => ({ ...current, pageSize, page })),
    },
  };
}
