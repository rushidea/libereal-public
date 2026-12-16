'use client';

import { useEffect, useState } from 'react';
import { adminErrorMessage } from '@/components/admin/workbench';
import type { PricingApiError } from './types';

export async function pricingJson<T extends object>(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const data = await response.json().catch(() => null) as (Partial<T> & PricingApiError) | null;
  return { ok: response.ok && data !== null, status: response.status, data, error: data?.error };
}

export function pricingPost(body: object, token?: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-step-up-token': token } : {}) },
    body: JSON.stringify(body),
  };
}

type QueryResult<T> = { key: string; data?: T; error?: string };

export function usePricingQuery<T extends object>(url: string | null, fallback: string, revision = 0) {
  const [result, setResult] = useState<QueryResult<T>>();
  const key = `${url}:${revision}`;
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void pricingJson<T>(url, { signal: controller.signal }).then((response) => {
      if (controller.signal.aborted) return;
      if (response.ok && response.data) setResult({ key, data: response.data as T });
      else setResult({ key, error: adminErrorMessage(response.error, { status: response.status, fallback }) });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, error: fallback });
    });
    return () => controller.abort();
  }, [url, fallback, key]);

  return {
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
    loading: url !== null && result?.key !== key,
  };
}

export async function downloadPricingFile(url: string, filename: string): Promise<void> {
  const response = await fetch(url, { cache: 'no-store' });
  const type = response.headers.get('Content-Type') ?? '';
  if (!response.ok || /text\/html|application\/json/i.test(type)) {
    const data = await response.json().catch(() => null) as PricingApiError | null;
    throw new Error(adminErrorMessage(data?.error, { status: response.status, fallback: '下载失败，请稍后重试。' }));
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
