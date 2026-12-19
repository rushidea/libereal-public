'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { classifyPriceTraceRoute, deriveCardCode8 } from '@/lib/price-trace/codec';
import type { PriceTraceDayTone, PriceTraceLatticeConfig } from '@/lib/price-trace/config';
import { PriceTraceViewportLattice } from './PriceTraceViewportLattice';

const DEFAULT_CAMERA_LATTICE: PriceTraceLatticeConfig = {
  mode: 'camera-robust',
  deltaB: 12,
  deltaY: 2,
  cellPx: 12,
  dayTone: 'cool-mint',
  dayDeltaR: 6,
  dayDeltaG: 2,
  dayDeltaB: 0,
};

interface PriceTraceContextValue {
  enabled: boolean;
  blueDeltaB: number;
  masterCode: string | null;
  lattice: PriceTraceLatticeConfig | null;
  isDark: boolean;
  deriveCode: (itemKey: string) => string | null;
  reportTamper: (reason: string) => void;
}

const DEFAULT_CONTEXT: PriceTraceContextValue = {
  enabled: false,
  blueDeltaB: 0,
  masterCode: null,
  lattice: null,
  isDark: false,
  deriveCode: () => null,
  reportTamper: () => {},
};

const PriceTraceContext = createContext<PriceTraceContextValue>(DEFAULT_CONTEXT);

interface IssuedTraceState {
  key: string;
  enabled: boolean;
  masterCode: string | null;
  blueDeltaB: number;
  lattice: PriceTraceLatticeConfig | null;
}

export function PriceTraceProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/';
  const { data: session, status } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;

  const [isDark, setIsDark] = useState(false);
  const [issued, setIssued] = useState<IssuedTraceState>({
    key: '',
    enabled: false,
    masterCode: null,
    blueDeltaB: 0,
    lattice: null,
  });
  const lastTamperSentAt = useRef<number>(0);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const syncTheme = () => setIsDark(root.classList.contains('dark'));
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const includeAdmin = process.env.NEXT_PUBLIC_PRICE_TRACE_INCLUDE_ADMIN === 'true';
  const routeMatch = useMemo(
    () => classifyPriceTraceRoute(pathname, { includeAdmin }),
    [pathname, includeAdmin],
  );
  const requestKey =
    status === 'authenticated' && userId && routeMatch
      ? `${userId}:${pathname}`
      : '';

  useEffect(() => {
    if (!requestKey) {
      return;
    }

    const controller = new AbortController();
    fetch('/api/price-trace/issue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
      body: JSON.stringify({ pathname }),
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          enabled?: boolean;
          masterCode?: string;
          blueDeltaB?: number;
          lattice?: PriceTraceLatticeConfig;
        };
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data?.enabled && data.masterCode) {
          const rawLattice = data.lattice as Partial<PriceTraceLatticeConfig> | undefined;
          let parsedLattice: PriceTraceLatticeConfig = DEFAULT_CAMERA_LATTICE;
          if (
            rawLattice &&
            typeof rawLattice === 'object' &&
            (rawLattice.mode === 'camera-robust' ||
              rawLattice.mode === 'blue-only' ||
              rawLattice.mode === 'off') &&
            typeof rawLattice.deltaB === 'number' &&
            typeof rawLattice.deltaY === 'number' &&
            typeof rawLattice.cellPx === 'number'
          ) {
            const dayTone: PriceTraceDayTone =
              rawLattice.dayTone === 'cool-ice' || rawLattice.dayTone === 'legacy-yellow'
                ? rawLattice.dayTone
                : 'cool-mint';
            const fallbackR = dayTone === 'cool-ice' ? 5 : dayTone === 'legacy-yellow' ? rawLattice.deltaY : 6;
            const fallbackG = dayTone === 'cool-ice' ? 3 : dayTone === 'legacy-yellow' ? rawLattice.deltaY : 2;
            const fallbackB = dayTone === 'legacy-yellow' ? rawLattice.deltaY + rawLattice.deltaB : 0;

            parsedLattice = {
              mode: rawLattice.mode,
              deltaB: rawLattice.deltaB,
              deltaY: rawLattice.deltaY,
              cellPx: rawLattice.cellPx,
              dayTone,
              dayDeltaR:
                typeof rawLattice.dayDeltaR === 'number' && Number.isFinite(rawLattice.dayDeltaR)
                  ? rawLattice.dayDeltaR
                  : fallbackR,
              dayDeltaG:
                typeof rawLattice.dayDeltaG === 'number' && Number.isFinite(rawLattice.dayDeltaG)
                  ? rawLattice.dayDeltaG
                  : fallbackG,
              dayDeltaB:
                typeof rawLattice.dayDeltaB === 'number' && Number.isFinite(rawLattice.dayDeltaB)
                  ? rawLattice.dayDeltaB
                  : fallbackB,
            };
          }
          setIssued({
            key: requestKey,
            enabled: true,
            masterCode: data.masterCode,
            blueDeltaB: typeof data.blueDeltaB === 'number' ? data.blueDeltaB : 8,
            lattice: parsedLattice,
          });
        } else {
          setIssued({
            key: requestKey,
            enabled: false,
            masterCode: null,
            blueDeltaB: 0,
            lattice: null,
          });
        }
      })
      .catch(() => {
        // Silent fail-closed: storefront rendering is never blocked by trace lookup.
      });

    return () => controller.abort();
  }, [requestKey, pathname]);

  const activeState =
    requestKey && issued.key === requestKey
      ? issued
      : { enabled: false, masterCode: null, blueDeltaB: 0, lattice: null };

  const deriveCode = useCallback(
    (itemKey: string): string | null => {
      if (!activeState.enabled || !activeState.masterCode) return null;
      try {
        return deriveCardCode8(activeState.masterCode, itemKey || 'default');
      } catch {
        return null;
      }
    },
    [activeState.enabled, activeState.masterCode],
  );

  const reportTamper = useCallback(
    (reason: string) => {
      if (!activeState.enabled || !activeState.masterCode) return;
      const now = Date.now();
      if (now - lastTamperSentAt.current < 60_000) return;
      lastTamperSentAt.current = now;

      const payload = JSON.stringify({
        routePath: pathname,
        tamperReason: reason,
        masterCode: activeState.masterCode,
      });

      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const sent = navigator.sendBeacon(
            '/api/price-trace/tamper',
            new Blob([payload], { type: 'application/json' }),
          );
          if (sent) return;
        }
      } catch {
        // Fallback to fetch below
      }

      fetch('/api/price-trace/tamper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: payload,
      }).catch(() => {});
    },
    [activeState.enabled, activeState.masterCode, pathname],
  );

  const value = useMemo<PriceTraceContextValue>(
    () => ({
      enabled: activeState.enabled,
      blueDeltaB: activeState.blueDeltaB,
      masterCode: activeState.masterCode,
      lattice: activeState.lattice,
      isDark,
      deriveCode,
      reportTamper,
    }),
    [
      activeState.enabled,
      activeState.blueDeltaB,
      activeState.masterCode,
      activeState.lattice,
      isDark,
      deriveCode,
      reportTamper,
    ],
  );

  return (
    <PriceTraceContext.Provider value={value}>
      {children}
      {activeState.enabled && activeState.masterCode && activeState.lattice ? (
        <PriceTraceViewportLattice
          masterCode={activeState.masterCode}
          isDark={isDark}
          lattice={activeState.lattice}
          onTamper={reportTamper}
        />
      ) : null}
    </PriceTraceContext.Provider>
  );
}

export function usePriceTrace(): PriceTraceContextValue {
  return useContext(PriceTraceContext);
}
