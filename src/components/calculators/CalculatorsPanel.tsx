'use client';

import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { useSession } from 'next-auth/react';
import { ChevronRight, Clock, History, Trash2, X } from 'lucide-react';
import CalculatorSelector, {
  calculators,
  type CalculatorGroupId,
  type CalculatorType,
} from './CalculatorSelector';
import {
  DEFAULT_CALCULATOR_ORDER,
  clampCalculatorScrollY,
  normalizeCalculatorOrder,
  readLocalCalculatorPreferences,
  writeLocalCalculatorPreferences,
  type CalculatorPreferences,
} from '@/lib/calculator-preferences';
import { uiSurfaces } from '@/lib/ui-surfaces';
import DilutionCalculator from './DilutionCalculator';
import BufferCalculator from './BufferCalculator';
import MWCalculator from './MWCalculator';
import UnitConverter from './UnitConverter';
import SolutionCalculator from './SolutionCalculator';
import ElisaCurveCalculator from './ElisaCurveCalculator';
import CentrifugeCalculator from './CentrifugeCalculator';
import SerialDilutionCalculator from './SerialDilutionCalculator';
import CellSeedingCalculator from './CellSeedingCalculator';
import NucleicAcidCalculator from './NucleicAcidCalculator';
import SdsPageCalculator from './SdsPageCalculator';
import PcrMasterMixCalculator from './PcrMasterMixCalculator';
import PrimerToolsCalculator from './PrimerToolsCalculator';
import LigationCalculator from './LigationCalculator';
import ProteinCalculator from './ProteinCalculator';
import AntibodyDilutionCalculator from './AntibodyDilutionCalculator';
import AnimalDosingCalculator from './AnimalDosingCalculator';
import AntibioticsReferenceTool from './AntibioticsReferenceTool';
import CultureVesselsReferenceTool from './CultureVesselsReferenceTool';
import LabTimerTool from './LabTimerTool';
import { getCalculatorHistory, clearCalculatorHistory, CalculatorHistory, formatConcentrationValue } from '@/data/calculatorData';
import ErrorBoundary from '@/components/ErrorBoundary';

interface CalculatorsPanelProps {
  onSave?: (type: CalculatorType, name: string, result: unknown) => void;
  initialType?: CalculatorType;
}

type ResumeTarget = {
  type: CalculatorType;
  group: CalculatorGroupId;
  scrollY: number | null;
  autoRestored: boolean;
};

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const calculatorComponents: Record<CalculatorType, ComponentType<{ onSave?: (name: string, result: unknown) => void }>> = {
  dilution: DilutionCalculator,
  buffer: BufferCalculator,
  mw: MWCalculator,
  unit: UnitConverter,
  solution: SolutionCalculator,
  elisa: ElisaCurveCalculator,
  centrifuge: CentrifugeCalculator,
  'serial-dilution': SerialDilutionCalculator,
  'cell-seeding': CellSeedingCalculator,
  'nucleic-acid': NucleicAcidCalculator,
  'sds-page': SdsPageCalculator,
  'pcr-mastermix': PcrMasterMixCalculator,
  'primer-tools': PrimerToolsCalculator,
  ligation: LigationCalculator,
  'protein-calc': ProteinCalculator,
  'antibody-dilution': AntibodyDilutionCalculator,
  'animal-dosing': AnimalDosingCalculator,
  antibiotics: AntibioticsReferenceTool,
  'culture-vessels': CultureVesselsReferenceTool,
  'lab-timer': LabTimerTool,
};

const calculatorNames: Record<string, string> = Object.fromEntries(
  calculators.map((calc) => [calc.type, calc.name]),
);

const SCROLL_RESTORE_THRESHOLD_PX = 80;
const SCROLL_SAVE_DEBOUNCE_MS = 600;
const PREFERENCES_API_URL = '/api/user/calculator-preferences';

function syncCalculatorUrl(type: CalculatorType) {
  if (typeof window === 'undefined' || window.location.pathname !== '/research-tools/calculators') {
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set('calculator', type);
  window.history.replaceState(null, '', url.toString());
}

function scrollToSavedOffset(scrollY: number | null) {
  if (typeof window === 'undefined') return;
  if (typeof scrollY === 'number' && scrollY > SCROLL_RESTORE_THRESHOLD_PX) {
    if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: scrollY, behavior: 'smooth' });
    }
    return;
  }
  const workbenchEl = document.getElementById('active-calculator-workbench');
  if (workbenchEl && typeof workbenchEl.scrollIntoView === 'function') {
    workbenchEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export default function CalculatorsPanel({ onSave, initialType }: CalculatorsPanelProps) {
  const sessionState = useSession();
  const isAuthenticated =
    sessionState?.status === 'authenticated' && Boolean(sessionState?.data?.user);

  const [activeType, setActiveType] = useState<CalculatorType>(initialType ?? 'dilution');
  const [prevInitialType, setPrevInitialType] = useState<CalculatorType | undefined>(initialType);
  const [activeGroup, setActiveGroup] = useState<CalculatorGroupId>('all');
  const [order, setOrder] = useState<CalculatorType[]>([...DEFAULT_CALCULATOR_ORDER]);
  const [orderSaveState, setOrderSaveState] = useState<SaveState>('idle');
  const [resumeTarget, setResumeTarget] = useState<ResumeTarget | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<CalculatorHistory[]>(() => getCalculatorHistory());

  if (initialType !== prevInitialType) {
    setPrevInitialType(initialType);
    if (initialType) {
      setActiveType(initialType);
    }
  }

  const hasInteractedRef = useRef(false);
  const latestStateRef = useRef<{
    order: CalculatorType[];
    activeType: CalculatorType;
    activeGroup: CalculatorGroupId;
    isAuthenticated: boolean;
  }>({
    order: [...DEFAULT_CALCULATOR_ORDER],
    activeType: initialType ?? 'dilution',
    activeGroup: 'all',
    isAuthenticated,
  });
  const dirtyPositionRef = useRef(false);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latestStateRef.current = {
      order,
      activeType,
      activeGroup,
      isAuthenticated,
    };
  }, [order, activeType, activeGroup, isAuthenticated]);

  const persistLocalSnapshot = useCallback(
    (overrides?: Partial<Pick<CalculatorPreferences, 'order' | 'lastUsed' | 'lastGroup' | 'lastScrollY'>>) => {
      const current = latestStateRef.current;
      const scrollY =
        overrides && 'lastScrollY' in overrides
          ? clampCalculatorScrollY(overrides.lastScrollY)
          : typeof window !== 'undefined'
            ? clampCalculatorScrollY(window.scrollY)
            : null;
      writeLocalCalculatorPreferences({
        order: normalizeCalculatorOrder(overrides?.order ?? current.order),
        lastUsed: overrides?.lastUsed ?? current.activeType,
        lastGroup: overrides?.lastGroup ?? current.activeGroup,
        lastScrollY: scrollY,
        updatedAt: new Date().toISOString(),
      });
    },
    [],
  );

  const persistRemotePreferences = useCallback(
    async (
      payload: Record<string, unknown>,
      options?: { trackOrderStatus?: boolean; keepalive?: boolean },
    ) => {
      if (!latestStateRef.current.isAuthenticated) return;
      if (options?.trackOrderStatus) {
        setOrderSaveState('saving');
      }
      try {
        const res = await fetch(PREFERENCES_API_URL, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: options?.keepalive ?? false,
        });
        if (!res.ok) {
          throw new Error(`HTTP_${res.status}`);
        }
        if (options?.trackOrderStatus) {
          setOrderSaveState('saved');
        }
      } catch {
        if (options?.trackOrderStatus) {
          setOrderSaveState('error');
        }
      }
    },
    [],
  );

  // Restore last used position from localStorage immediately after mount (client-only).
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || hasInteractedRef.current) return;
      const local = readLocalCalculatorPreferences();
      if (!local) return;

      if (!initialType && local.lastUsed) {
        setActiveType(local.lastUsed);
        setActiveGroup(local.lastGroup);
        syncCalculatorUrl(local.lastUsed);
        setResumeTarget({
          type: local.lastUsed,
          group: local.lastGroup,
          scrollY: local.lastScrollY,
          autoRestored: true,
        });
        if (typeof local.lastScrollY === 'number' && local.lastScrollY > SCROLL_RESTORE_THRESHOLD_PX) {
          window.requestAnimationFrame(() => scrollToSavedOffset(local.lastScrollY));
        }
      } else if (
        initialType &&
        local.lastUsed &&
        (local.lastUsed !== initialType ||
          (typeof local.lastScrollY === 'number' && local.lastScrollY > SCROLL_RESTORE_THRESHOLD_PX))
      ) {
        setResumeTarget({
          type: local.lastUsed,
          group: local.lastGroup,
          scrollY: local.lastScrollY,
          autoRestored: false,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialType]);

  // Load synced preferences for authenticated users.
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;

    const loadRemote = async () => {
      try {
        const res = await fetch(PREFERENCES_API_URL, { method: 'GET' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          preferences?: Partial<CalculatorPreferences>;
          hasSaved?: boolean;
        };
        if (cancelled || !data?.preferences) return;

        const remoteOrder = normalizeCalculatorOrder(data.preferences.order);
        setOrder(remoteOrder);

        const remoteLastUsed = data.preferences.lastUsed ?? null;
        const remoteLastGroup = data.preferences.lastGroup ?? 'all';
        const remoteLastScrollY = clampCalculatorScrollY(data.preferences.lastScrollY);

        writeLocalCalculatorPreferences({
          order: remoteOrder,
          lastUsed: remoteLastUsed ?? latestStateRef.current.activeType,
          lastGroup: remoteLastGroup,
          lastScrollY: remoteLastScrollY,
          updatedAt: data.preferences.updatedAt ?? new Date().toISOString(),
        });

        if (hasInteractedRef.current || !remoteLastUsed) return;

        if (!initialType) {
          setActiveType(remoteLastUsed);
          setActiveGroup(remoteLastGroup);
          syncCalculatorUrl(remoteLastUsed);
          setResumeTarget({
            type: remoteLastUsed,
            group: remoteLastGroup,
            scrollY: remoteLastScrollY,
            autoRestored: true,
          });
          if (
            typeof remoteLastScrollY === 'number' &&
            remoteLastScrollY > SCROLL_RESTORE_THRESHOLD_PX
          ) {
            window.requestAnimationFrame(() => scrollToSavedOffset(remoteLastScrollY));
          }
        } else if (remoteLastUsed !== initialType) {
          setResumeTarget({
            type: remoteLastUsed,
            group: remoteLastGroup,
            scrollY: remoteLastScrollY,
            autoRestored: false,
          });
        }
      } catch {
        // Keep local preferences when offline or unavailable.
      }
    };

    void loadRemote();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, initialType]);

  // Debounced scroll position tracking + flush on pagehide/visibilitychange.
  useEffect(() => {
    const flushScrollPosition = () => {
      if (!dirtyPositionRef.current) return;
      dirtyPositionRef.current = false;
      const scrollY = clampCalculatorScrollY(window.scrollY);
      const current = latestStateRef.current;
      persistLocalSnapshot({
        lastUsed: current.activeType,
        lastGroup: current.activeGroup,
        lastScrollY: scrollY,
      });
      if (current.isAuthenticated) {
        void persistRemotePreferences(
          {
            lastUsed: current.activeType,
            lastGroup: current.activeGroup,
            lastScrollY: scrollY,
          },
          { keepalive: true },
        );
      }
    };

    const handleScroll = () => {
      dirtyPositionRef.current = true;
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = setTimeout(() => {
        flushScrollPosition();
      }, SCROLL_SAVE_DEBOUNCE_MS);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushScrollPosition();
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', flushScrollPosition);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', flushScrollPosition);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [persistLocalSnapshot, persistRemotePreferences]);

  const ActiveCalculator = calculatorComponents[activeType];

  const handleSelect = (type: CalculatorType) => {
    hasInteractedRef.current = true;
    setActiveType(type);
    setResumeTarget((prev) => (prev && !prev.autoRestored && prev.type === type ? null : prev));
    syncCalculatorUrl(type);
    persistLocalSnapshot({ lastUsed: type, lastGroup: activeGroup });
    void persistRemotePreferences({ lastUsed: type, lastGroup: activeGroup });
  };

  const handleGroupChange = (nextGroup: CalculatorGroupId) => {
    hasInteractedRef.current = true;
    setActiveGroup(nextGroup);
    persistLocalSnapshot({ lastUsed: activeType, lastGroup: nextGroup });
    void persistRemotePreferences({ lastUsed: activeType, lastGroup: nextGroup });
  };

  const handleOrderChange = (nextOrder: CalculatorType[]) => {
    const normalized = normalizeCalculatorOrder(nextOrder);
    hasInteractedRef.current = true;
    setOrder(normalized);
    persistLocalSnapshot({ order: normalized });
    void persistRemotePreferences({ order: normalized }, { trackOrderStatus: true });
  };

  const handleResetOrder = () => {
    const defaultOrder = [...DEFAULT_CALCULATOR_ORDER];
    hasInteractedRef.current = true;
    setOrder(defaultOrder);
    persistLocalSnapshot({ order: defaultOrder });
    void persistRemotePreferences({ resetOrder: true }, { trackOrderStatus: true });
  };

  const handleResumeJump = () => {
    if (!resumeTarget) return;
    hasInteractedRef.current = true;
    setActiveType(resumeTarget.type);
    setActiveGroup(resumeTarget.group);
    syncCalculatorUrl(resumeTarget.type);
    persistLocalSnapshot({
      lastUsed: resumeTarget.type,
      lastGroup: resumeTarget.group,
      lastScrollY: resumeTarget.scrollY,
    });
    void persistRemotePreferences({
      lastUsed: resumeTarget.type,
      lastGroup: resumeTarget.group,
      lastScrollY: resumeTarget.scrollY,
    });
    scrollToSavedOffset(resumeTarget.scrollY);
    setResumeTarget({ ...resumeTarget, autoRestored: true });
  };

  const handleSave = (name: string, result: unknown) => {
    hasInteractedRef.current = true;
    if (onSave) {
      onSave(activeType, name, result);
    }
    setHistory(getCalculatorHistory());
    persistLocalSnapshot({ lastUsed: activeType, lastGroup: activeGroup });
    void persistRemotePreferences({
      lastUsed: activeType,
      lastGroup: activeGroup,
      lastScrollY: typeof window !== 'undefined' ? clampCalculatorScrollY(window.scrollY) : null,
    });
  };

  const handleClearHistory = () => {
    clearCalculatorHistory();
    setHistory([]);
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleString('zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getHistoryResult = (item: CalculatorHistory) => {
    if (item.type === 'dilution') {
      const r = item.result as Record<string, number | null>;
      const parts: string[] = [];
      if (r.c1 !== null) parts.push(`C₁=${(r.c1 as number).toFixed(2)}`);
      if (r.v1 !== null) parts.push(`V₁=${(r.v1 as number).toFixed(2)}`);
      if (r.c2 !== null) parts.push(`C₂=${(r.c2 as number).toFixed(2)}`);
      if (r.v2 !== null) parts.push(`V₂=${(r.v2 as number).toFixed(2)}`);
      return parts.join(' ');
    }
    if (item.type === 'buffer') {
      return `${item.result.bufferName || '缓冲液'} pH ${item.result.pH}`;
    }
    if (item.type === 'mw') {
      return `MW=${(item.result.mw as number)?.toFixed(2) || '-'} g/mol`;
    }
    if (item.type === 'unit') {
      const r = item.result as Record<string, unknown>;
      if (typeof r.from === 'string' && typeof r.to === 'string') {
        const val = typeof r.converted === 'number' ? formatConcentrationValue(r.converted) : '-';
        return `${item.inputs.value} ${r.from} → ${val} ${r.to}`;
      }
      const val = typeof item.result.result === 'number' ? item.result.result.toFixed(4) : item.result.result;
      return `${item.result.value} ${item.result.fromUnit} → ${val} ${item.result.toUnit}`;
    }
    if (item.type === 'solution') {
      const r = item.result;
      if (r.molarity !== null) return `C=${(r.molarity as number).toFixed(4)} M`;
      if (r.mass !== null) return `m=${(r.mass as number).toFixed(4)} g`;
    }
    if (item.type === 'elisa') {
      const r = item.result;
      const rSquared = typeof r.rSquared === 'number' ? r.rSquared.toFixed(4) : '-';
      return `4PL R²=${rSquared}，样本 ${r.sampleCount ?? 0} 个`;
    }
    return '';
  };

  return (
    <div className="space-y-4">
      <CalculatorSelector
        activeType={activeType}
        onSelect={handleSelect}
        orderedTypes={order}
        activeGroup={activeGroup}
        onGroupChange={handleGroupChange}
        isAuthenticated={isAuthenticated}
        onOrderChange={handleOrderChange}
        onResetOrder={handleResetOrder}
        orderSaveState={orderSaveState}
      />

      {resumeTarget ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-brand border px-3.5 py-2.5 ${uiSurfaces.panel}`}
        >
          <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
            <History size={16} className={`shrink-0 ${uiSurfaces.textInteractive}`} aria-hidden="true" />
            <span className={`truncate ${uiSurfaces.text}`}>
              {resumeTarget.autoRestored
                ? `已回到上次使用：${calculatorNames[resumeTarget.type] ?? resumeTarget.type}`
                : `上次使用：${calculatorNames[resumeTarget.type] ?? resumeTarget.type}`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!resumeTarget.autoRestored ? (
              <button
                type="button"
                onClick={handleResumeJump}
                className={`min-h-[44px] rounded-brand-sm px-3 text-xs font-medium transition-colors ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
              >
                回到上次位置
              </button>
            ) : typeof resumeTarget.scrollY === 'number' &&
              resumeTarget.scrollY > SCROLL_RESTORE_THRESHOLD_PX ? (
              <button
                type="button"
                onClick={() => scrollToSavedOffset(resumeTarget.scrollY)}
                className={`min-h-[44px] rounded-brand-sm px-3 text-xs font-medium transition-colors ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
              >
                定位到上次位置
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setResumeTarget(null)}
              aria-label="关闭上次使用提示"
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand-sm transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.mutedText} ${uiSurfaces.focusRing}`}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      <div id="active-calculator-workbench" className="min-h-[300px]">
        <ErrorBoundary>
          <ActiveCalculator onSave={handleSave} />
        </ErrorBoundary>
      </div>

      {history.length > 0 ? (
        <div className={`${uiSurfaces.panel} overflow-hidden rounded-brand`}>
          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className={`flex min-h-[44px] w-full items-center justify-between px-4 py-3 text-sm font-medium transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
          >
            <span className="flex items-center gap-2">
              <Clock size={16} />
              计算历史 ({history.length})
            </span>
            <ChevronRight size={16} className={`transition-transform ${showHistory ? 'rotate-90' : ''}`} />
          </button>

          {showHistory ? (
            <div className="border-t border-[var(--brand-color-border)] p-4">
              <div className="mb-3 flex justify-end">
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-xs text-red-500 hover:text-red-600"
                >
                  <Trash2 size={12} />
                  清空历史
                </button>
              </div>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {history.map((item, idx) => (
                  <div
                    key={`${item.type}-${item.timestamp}-${idx}`}
                    className={`flex items-center justify-between rounded-brand p-2.5 text-xs ${uiSurfaces.panelStrong}`}
                  >
                    <div>
                      <span className={`font-medium ${uiSurfaces.text}`}>{calculatorNames[item.type] ?? item.type}</span>
                      <p className={`mt-0.5 ${uiSurfaces.textInteractive}`}>{getHistoryResult(item)}</p>
                    </div>
                    <span className={uiSurfaces.mutedText}>{formatTime(item.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
