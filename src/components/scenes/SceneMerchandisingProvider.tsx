'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { SceneMerchandisingPayload } from '@/lib/scene-merchandising';

export type SceneMerchandisingContextValue = {
  data: SceneMerchandisingPayload | null;
  loading: boolean;
  refreshing: boolean;
  error: boolean;
  refresh: () => void;
};

type FetchState = {
  slug: string;
  data: SceneMerchandisingPayload | null;
  loading: boolean;
  refreshing: boolean;
  error: boolean;
};

const SceneMerchandisingContext = createContext<SceneMerchandisingContextValue | null>(null);

const EMPTY_MERCHANDISING_CONTEXT: SceneMerchandisingContextValue = {
  data: null,
  loading: false,
  refreshing: false,
  error: false,
  refresh: () => {},
};

function isMerchandisingPayload(
  value: unknown,
  expectedSlug: string,
): value is SceneMerchandisingPayload {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SceneMerchandisingPayload>;
  return (
    candidate.sceneSlug === expectedSlug &&
    Array.isArray(candidate.featuredProducts) &&
    Array.isArray(candidate.slots) &&
    Array.isArray(candidate.stockedBrands) &&
    Boolean(candidate.prepMatches && typeof candidate.prepMatches === 'object')
  );
}

export function SceneMerchandisingProvider({
  sceneSlug,
  children,
}: {
  sceneSlug: string;
  children: ReactNode;
}) {
  const [refreshTick, setRefreshTick] = useState(0);
  const [state, setState] = useState<FetchState>(() => ({
    slug: sceneSlug,
    data: null,
    loading: true,
    refreshing: false,
    error: false,
  }));

  const refresh = useCallback(() => {
    setState((prev) => ({
      ...prev,
      refreshing: true,
      error: false,
    }));
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const rotateQuery = refreshTick > 0 ? `?rotate=${Date.now()}` : '';

    fetch(`/api/scenes/${encodeURIComponent(sceneSlug)}/merchandising${rotateQuery}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const json: unknown = await response.json();
        if (!isMerchandisingPayload(json, sceneSlug)) {
          throw new Error('Invalid scene merchandising payload');
        }
        return json;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setState({
          slug: sceneSlug,
          data: payload,
          loading: false,
          refreshing: false,
          error: false,
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setState((prev) => ({
          slug: sceneSlug,
          data: prev.slug === sceneSlug ? prev.data : null,
          loading: false,
          refreshing: false,
          error: true,
        }));
      });

    return () => {
      controller.abort();
    };
  }, [sceneSlug, refreshTick]);

  const value = useMemo<SceneMerchandisingContextValue>(() => {
    if (state.slug !== sceneSlug) {
      return { data: null, loading: true, refreshing: false, error: false, refresh };
    }
    return {
      data: state.data,
      loading: state.loading,
      refreshing: state.refreshing,
      error: state.error,
      refresh,
    };
  }, [sceneSlug, state, refresh]);

  return (
    <SceneMerchandisingContext.Provider value={value}>
      {children}
    </SceneMerchandisingContext.Provider>
  );
}

export function useSceneMerchandising(): SceneMerchandisingContextValue {
  const context = useContext(SceneMerchandisingContext);
  if (!context) {
    throw new Error('useSceneMerchandising must be used within a SceneMerchandisingProvider');
  }
  return context;
}

export function useOptionalSceneMerchandising(): SceneMerchandisingContextValue {
  return useContext(SceneMerchandisingContext) ?? EMPTY_MERCHANDISING_CONTEXT;
}
