'use client';

import { useCallback, useEffect, useState } from 'react';
import { buildProductSearchQuery, type ProductSearchMeta, type ProductSearchResponse } from '@/lib/product-search-contract';

export type SearchSuggestion = {
  id: string;
  name: string;
  catalogNumber: string;
  brand: string;
  subBrand?: string | null;
};

type CompletedRequest = {
  query: string;
  attempt: number;
  outcome:
    | { status: 'success'; suggestions: SearchSuggestion[]; searchMeta?: ProductSearchMeta }
    | { status: 'error' };
};

const DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 2;
const SUGGESTION_LIMIT = 8;
const NO_SUGGESTIONS: SearchSuggestion[] = [];

export function useProductSearchSuggestions(query: string, enabled: boolean) {
  const [request, setRequest] = useState({ open: false, attempt: 0 });
  const [completed, setCompleted] = useState<CompletedRequest | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmed = query.trim();
  const open = enabled && request.open && trimmed.length >= MIN_QUERY_LENGTH;
  const attempt = request.attempt;
  const outcome = open && completed?.query === trimmed && completed.attempt === attempt
    ? completed.outcome
    : undefined;
  const status = !open ? 'idle' : outcome?.status ?? 'loading';
  const suggestions = outcome?.status === 'success' ? outcome.suggestions : NO_SUGGESTIONS;
  const searchMeta = outcome?.status === 'success' ? outcome.searchMeta : undefined;

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = buildProductSearchQuery({ keyword: trimmed, limit: SUGGESTION_LIMIT });
        const response = await fetch(`/api/products?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Search request failed');

        const data: ProductSearchResponse<SearchSuggestion> = await response.json();
        if (!Array.isArray(data.products)) throw new Error('Invalid search response');

        if (!controller.signal.aborted) {
          const suggestions = data.products.map(({ id, name, catalogNumber, brand, subBrand }) => ({
            id, name, catalogNumber, brand, ...(subBrand ? { subBrand } : {}),
          }));
          setCompleted({
            query: trimmed,
            attempt,
            outcome: { status: 'success', suggestions, searchMeta: data.searchMeta },
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setCompleted({ query: trimmed, attempt, outcome: { status: 'error' } });
        }
      }
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [attempt, open, trimmed]);

  const search = useCallback(() => {
    setActiveIndex(-1);
    setRequest((current) => ({ open: true, attempt: current.attempt + 1 }));
  }, []);

  const reset = useCallback(() => {
    setActiveIndex(-1);
    setRequest((current) => current.open ? { ...current, open: false } : current);
  }, []);

  const moveActive = useCallback((delta: number) => {
    setActiveIndex((current) => {
      if (suggestions.length === 0) return -1;
      if (current < 0) return delta > 0 ? 0 : suggestions.length - 1;
      return (current + delta + suggestions.length) % suggestions.length;
    });
  }, [suggestions.length]);

  return {
    suggestions,
    searchMeta,
    status,
    open,
    activeIndex: activeIndex < suggestions.length ? activeIndex : -1,
    search,
    moveActive,
    reset,
    minQueryLength: MIN_QUERY_LENGTH,
  };
}
