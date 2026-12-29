'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  DEFAULT_SELECTED_DYE_IDS,
  fluorescenceDyes,
  generateDyeSpectrum,
  getSavedDyeSets,
  saveDyeSet,
  deleteDyeSet,
  normalizeDyeId,
  type SavedDyeSet,
  MAX_DYES_DISPLAY,
} from '@/data/fluorescenceDyes';
import {
  instruments,
  categoryLabels,
  checkDyeCompatibility,
  MANUAL_FILTER_OPTIONS,
  type Instrument,
  type FilterBand,
  type ManualConfig,
} from '@/data/instruments';
import SpectrumChart from './SpectrumChart';
import DyeSelector from './DyeSelector';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { useOptionalToast } from '@/context/ToastContext';

interface SpectrumViewerProps {
  userId?: string;
}

type ConfigMode = 'preset' | 'manual';

const DEFAULT_INSTRUMENT_INDEX = 4; // BD LSRFortessa
const MANUAL_LASER_OPTIONS = [405, 488, 561, 640, 785] as const;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function SpectrumViewer({ userId }: SpectrumViewerProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => [...DEFAULT_SELECTED_DYE_IDS]);
  const [savedSets, setSavedSets] = useState<SavedDyeSet[]>([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showLoadModal, setShowLoadModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [exportFeedback, setExportFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [showExcitation, setShowExcitation] = useState(true);
  const [showEmission, setShowEmission] = useState(true);
  const [showLasers, setShowLasers] = useState(true);
  const [showFilters, setShowFilters] = useState(true);
  const toast = useOptionalToast();

  function reportExportFailure(message: string, error = true) {
    setExportFeedback({ message, error });
    toast?.show(message, 'error');
  }

  const [configMode, setConfigMode] = useState<ConfigMode>('preset');
  const [selectedInstrument, setSelectedInstrument] = useState<Instrument>(instruments[DEFAULT_INSTRUMENT_INDEX]);
  const [manualConfig, setManualConfig] = useState<ManualConfig>({
    lasers: [405, 488, 561, 640],
    filters: instruments[DEFAULT_INSTRUMENT_INDEX].filters,
  });

  const chartRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Mount-time init: load saved dye sets from localStorage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSavedSets(getSavedDyeSets());
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowExportMenu(false);
        setShowSaveModal(false);
        setShowLoadModal(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const currentLasers = useMemo(
    () =>
      configMode === 'preset'
        ? selectedInstrument.lasers
        : manualConfig.lasers.map(wl => ({ wavelength: wl, name: '', color: '' })),
    [configMode, selectedInstrument, manualConfig.lasers]
  );

  const currentFilters = useMemo(
    () => (configMode === 'preset' ? selectedInstrument.filters : manualConfig.filters),
    [configMode, selectedInstrument, manualConfig.filters]
  );

  const toggleLaser = useCallback((wl: number) => {
    setManualConfig(prev => ({
      ...prev,
      lasers: prev.lasers.includes(wl)
        ? prev.lasers.filter(l => l !== wl)
        : [...prev.lasers, wl].sort((a, b) => a - b),
    }));
  }, []);

  const toggleFilter = useCallback((filter: FilterBand) => {
    setManualConfig(prev => {
      const exists = prev.filters.some(f => f.name === filter.name);
      return {
        ...prev,
        filters: exists
          ? prev.filters.filter(f => f.name !== filter.name)
          : [...prev.filters, filter].sort((a, b) => a.center - b.center),
      };
    });
  }, []);

  const handleToggle = useCallback((id: string) => {
    setSelectedIds(prev => {
      if (prev.includes(id)) return prev.filter(i => i !== id);
      if (prev.length >= MAX_DYES_DISPLAY) return prev;
      return [...prev, id];
    });
  }, []);

  const handleClear = useCallback(() => {
    setSelectedIds([]);
  }, []);

  const handleRestoreDefault = useCallback(() => {
    setSelectedIds([...DEFAULT_SELECTED_DYE_IDS]);
  }, []);

  const isDefaultSelection = useMemo(() => {
    if (selectedIds.length !== DEFAULT_SELECTED_DYE_IDS.length) return false;
    return DEFAULT_SELECTED_DYE_IDS.every((id, index) => selectedIds[index] === id);
  }, [selectedIds]);

  const handleSave = useCallback(() => {
    if (!saveName.trim() || selectedIds.length === 0) return;
    const newSet = saveDyeSet(saveName.trim(), selectedIds);
    setSavedSets(prev => [newSet, ...prev]);
    setShowSaveModal(false);
    setSaveName('');
  }, [saveName, selectedIds]);

  const handleLoad = useCallback((set: SavedDyeSet) => {
    const normalizedIds = Array.from(new Set(set.dyeIds.map(normalizeDyeId)))
      .filter(id => fluorescenceDyes.some(d => d.id === id))
      .slice(0, MAX_DYES_DISPLAY);
    setSelectedIds(normalizedIds);
    setShowLoadModal(false);
  }, []);

  const handleDelete = useCallback((id: string) => {
    deleteDyeSet(id);
    setSavedSets(prev => prev.filter(s => s.id !== id));
  }, []);

  const handleExportCSV = useCallback(() => {
    setShowExportMenu(false);
    if (selectedIds.length === 0) return;

    const selectedDyes = selectedIds
      .map(id => fluorescenceDyes.find(d => d.id === id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    const spectra = selectedDyes.map(d => generateDyeSpectrum(d));

    let csv = 'Wavelength';
    spectra.forEach(s => {
      csv += `,${s.abbr}_Excitation,${s.abbr}_Emission`;
    });
    csv += '\n';

    const allWavelengths = new Set<number>();
    spectra.forEach(s => {
      s.excitation.forEach(p => allWavelengths.add(p.wavelength));
      s.emission.forEach(p => allWavelengths.add(p.wavelength));
    });

    Array.from(allWavelengths).sort((a, b) => a - b).forEach(wl => {
      let row = wl.toString();
      spectra.forEach(s => {
        const exc = s.excitation.find(p => p.wavelength === wl);
        const em = s.emission.find(p => p.wavelength === wl);
        row += `,${exc?.intensity ?? ''},${em?.intensity ?? ''}`;
      });
      csv += row + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const link = document.createElement('a');
    link.download = `fluorescence-spectrum-${Date.now()}.csv`;
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
  }, [selectedIds]);

  const dyeCompatibilities = useMemo(() => {
    const config = configMode === 'preset'
      ? selectedInstrument
      : {
          lasers: manualConfig.lasers.map(wl => ({ wavelength: wl, name: '', color: '' })),
          filters: manualConfig.filters,
        };
    const result: Record<string, { laserCompatible: boolean; filterCompatible: boolean; matchingFilters: FilterBand[] }> = {};
    fluorescenceDyes.forEach(dye => {
      result[dye.id] = checkDyeCompatibility(dye, config);
    });
    return result;
  }, [configMode, selectedInstrument, manualConfig]);

  const selectedDyes = useMemo(
    () =>
      selectedIds
        .map(id => fluorescenceDyes.find(d => d.id === id))
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    [selectedIds]
  );

  const spectra = useMemo(
    () => selectedDyes.map(d => generateDyeSpectrum(d)),
    [selectedDyes]
  );

  const layerToggles = [
    { key: 'ex', label: '激发曲线', active: showExcitation, onToggle: () => setShowExcitation(prev => !prev), dashed: true },
    { key: 'em', label: '发射曲线', active: showEmission, onToggle: () => setShowEmission(prev => !prev), dashed: false },
    { key: 'laser', label: '激光线', active: showLasers, onToggle: () => setShowLasers(prev => !prev) },
    { key: 'filter', label: '滤光片', active: showFilters, onToggle: () => setShowFilters(prev => !prev) },
  ] as const;

  return (
    <div className={`${uiSurfaces.panel} rounded-brand ${uiSurfaces.border}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--surface-border)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
            荧光光谱查看器
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLoadModal(true)}
            className={`${uiSurfaces.buttonSecondary} min-h-[44px] rounded-brand px-3 py-1.5 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
          >
            我的组合
          </button>

          <button
            type="button"
            onClick={() => setShowSaveModal(true)}
            disabled={selectedIds.length === 0}
            className={`${uiSurfaces.primaryButton} min-h-[44px] rounded-brand px-3 py-1.5 text-[length:var(--type-button)] hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            保存当前组合
          </button>

          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              aria-expanded={showExportMenu}
              onClick={() => setShowExportMenu(prev => !prev)}
              className={`${uiSurfaces.buttonSecondary} flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1.5 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
            >
              导出
              <svg aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {showExportMenu && (
              <div
                className={`absolute right-0 z-50 mt-1 w-32 overflow-hidden rounded-brand ${uiSurfaces.panelStrong} ${uiSurfaces.border} shadow-[var(--shadow-panel)]`}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    setExportFeedback(null);

                    const svgEl = chartRef.current?.querySelector('svg');

                    if (!svgEl) {
                      reportExportFailure('图表未渲染，请先选择染料', false);
                      return;
                    }

                    const svgData = new XMLSerializer().serializeToString(svgEl);
                    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
                    const url = URL.createObjectURL(svgBlob);
                    const img = new Image();

                    img.onload = () => {
                      const canvas = document.createElement('canvas');
                      canvas.width = img.width * 2;
                      canvas.height = img.height * 2;
                      const ctx = canvas.getContext('2d');
                      if (ctx) {
                        const dark = document.documentElement.classList.contains('dark');
                        ctx.fillStyle = dark ? '#2e445f' : '#ffffff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        const link = document.createElement('a');
                        link.download = `fluorescence-spectrum-${Date.now()}.png`;
                        link.href = canvas.toDataURL('image/png');
                        link.click();
                      }
                      URL.revokeObjectURL(url);
                    };

                    img.onerror = () => {
                      console.error('Image load error');
                      URL.revokeObjectURL(url);
                      reportExportFailure('导出失败，请重试');
                    };

                    img.src = url;
                  }}
                  className={`min-h-[44px] w-full px-4 py-2 text-left text-[length:var(--type-button)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                >
                  导出 PNG
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    setExportFeedback(null);
                    handleExportCSV();
                  }}
                  className={`min-h-[44px] w-full px-4 py-2 text-left text-[length:var(--type-button)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                >
                  导出 CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {exportFeedback && (
        <p
          role={exportFeedback.error ? 'alert' : 'status'}
          className={`border-b border-[var(--surface-border)] px-4 py-3 text-[length:var(--type-body)] ${
            exportFeedback.error ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.textSecondary
          }`}
        >
          {exportFeedback.message}
        </p>
      )}

      <div className="border-b border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-brand border border-[var(--surface-border)] bg-[var(--brand-color-bg-container)] p-1">
              <button
                type="button"
                aria-pressed={configMode === 'preset'}
                onClick={() => setConfigMode('preset')}
                className={`min-h-[44px] rounded-md px-3 py-1 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  configMode === 'preset'
                    ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
                }`}
              >
                预设仪器
              </button>
              <button
                type="button"
                aria-pressed={configMode === 'manual'}
                onClick={() => setConfigMode('manual')}
                className={`min-h-[44px] rounded-md px-3 py-1 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  configMode === 'manual'
                    ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
                }`}
              >
                手动选择
              </button>
            </div>

            {configMode === 'preset' ? (
              <select
                aria-label="选择流式细胞仪型号"
                value={selectedInstrument.id}
                onChange={e => {
                  const inst = instruments.find(i => i.id === e.target.value);
                  if (inst) setSelectedInstrument(inst);
                }}
                className={`${uiSurfaces.input} min-h-[44px] max-w-full rounded-brand pl-3 pr-8 py-1.5 text-[length:var(--type-body)] ${uiSurfaces.focusRing}`}
              >
                {Object.entries(categoryLabels).map(([cat, label]) => (
                  <optgroup key={cat} label={label}>
                    {instruments.filter(i => i.category === cat).map(inst => (
                      <option key={inst.id} value={inst.id}>
                        {inst.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>激光:</span>
                  {MANUAL_LASER_OPTIONS.map(wl => {
                    const active = manualConfig.lasers.includes(wl);
                    return (
                      <button
                        key={wl}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleLaser(wl)}
                        className={`min-h-[44px] rounded-brand border px-2.5 py-1 tabular-nums text-[length:var(--type-meta)] transition-colors ${uiSurfaces.focusRing} ${
                          active
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text-interactive)]'
                            : 'border-[var(--surface-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
                        }`}
                      >
                        {wl}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>通道:</span>
                  <div className="flex flex-wrap gap-1">
                    {MANUAL_FILTER_OPTIONS.map(f => {
                      const active = manualConfig.filters.some(ff => ff.name === f.name);
                      return (
                        <button
                          key={f.name}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleFilter(f)}
                          title={`${f.center}/${f.bandwidth} (${f.min}–${f.max} nm)`}
                          className={`min-h-[44px] rounded-brand border px-2.5 py-1 tabular-nums text-[length:var(--type-meta)] transition-colors ${uiSurfaces.focusRing} ${
                            active
                              ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text-interactive)]'
                              : 'border-[var(--surface-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
                          }`}
                        >
                          {f.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className={`flex items-center gap-2 tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
              <span>{currentLasers.map(l => l.wavelength).join(' / ')} nm</span>
              <span aria-hidden>·</span>
              <span>{currentFilters.length} 通道</span>
            </div>
          </div>

          <span className={`flex items-center gap-1.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
            <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--brand-color-error)]" />
            红色卡片表示与当前激光或滤光片不兼容
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--surface-border)] px-4 py-2.5">
        <span className={`hidden text-[length:var(--type-meta)] sm:inline ${uiSurfaces.mutedText}`}>图层显示</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {layerToggles.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={item.active}
              onClick={item.onToggle}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand border px-2.5 py-1 text-[length:var(--type-card-button)] transition-colors sm:gap-1.5 sm:px-3 sm:text-[length:var(--type-button)] ${uiSurfaces.focusRing} ${
                item.active
                  ? 'border-[var(--brand-color-primary-border-hover)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text-interactive)]'
                  : 'border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
              }`}
            >
              {'dashed' in item && (
                <span
                  aria-hidden
                  className={
                    item.dashed
                      ? 'inline-block w-3 border-t-2 border-dashed border-current'
                      : 'inline-block w-3 border-t-2 border-current'
                  }
                />
              )}
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={chartRef} className={`spectra-chart ${uiSurfaces.panel} p-4`}>
        <SpectrumChart
          spectra={spectra}
          selectedDyes={selectedIds}
          lasers={currentLasers}
          filters={currentFilters}
          showExcitation={showExcitation}
          showEmission={showEmission}
          showLasers={showLasers}
          showFilters={showFilters}
          onRestoreDefault={handleRestoreDefault}
        />
      </div>

      {selectedDyes.length > 0 && (
        <div className="border-t border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className={`tabular-nums text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              已选染料 ({selectedDyes.length}/{MAX_DYES_DISPLAY})
            </span>
            <div className="flex items-center gap-2">
              {!isDefaultSelection && (
                <button
                  type="button"
                  onClick={handleRestoreDefault}
                  className={`min-h-[44px] rounded-brand px-2.5 text-[length:var(--type-button)] text-[var(--brand-color-text-interactive)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                >
                  恢复默认
                </button>
              )}
              <button
                type="button"
                onClick={handleClear}
                className={`min-h-[44px] rounded-brand px-2.5 text-[length:var(--type-button)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
              >
                清空
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedDyes.map(dye => {
              const compat = dyeCompatibilities[dye.id];
              const isCompatible = Boolean(compat?.laserCompatible && compat?.filterCompatible);
              const bestFilter = compat?.matchingFilters[0];

              return (
                <div
                  key={dye.id}
                  className={`flex items-center gap-1.5 rounded-full border bg-[var(--brand-color-bg-container)] pl-3 pr-1 ${
                    isCompatible
                      ? 'border-[var(--surface-border)]'
                      : 'border-[var(--brand-color-error-border)]'
                  }`}
                >
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: dye.color }}
                  />
                  <span className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text}`}>
                    {dye.abbr}
                  </span>
                  <span className={`tabular-nums text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
                    {dye.excitationPeak}/{dye.emissionPeak}
                  </span>
                  {isCompatible && bestFilter ? (
                    <span className="rounded bg-[var(--brand-color-success-bg)] px-1.5 py-0.5 tabular-nums text-[length:var(--type-card-meta)] text-[var(--brand-color-success-text)]">
                      {bestFilter.name}
                    </span>
                  ) : (
                    <span className="rounded bg-[var(--brand-color-error-bg)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-error-text)]">
                      不兼容
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleToggle(dye.id)}
                    aria-label={`移除 ${dye.abbr}`}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                  >
                    <svg aria-hidden className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 20 20">
                      <path
                        fillRule="evenodd"
                        d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="border-t border-[var(--surface-border)] p-4">
        <DyeSelector
          dyes={fluorescenceDyes}
          selectedIds={selectedIds}
          onToggle={handleToggle}
          dyeCompatibilities={dyeCompatibilities}
        />
      </div>

      {showSaveModal && (
        <div
          className={`${uiSurfaces.overlay} ${uiSurfaces.modalBackdrop}`}
          onClick={() => {
            setShowSaveModal(false);
            setSaveName('');
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="spectra-save-modal-title"
            className={`${uiSurfaces.modal} mx-4 my-auto w-full max-w-md rounded-brand p-6 shadow-[var(--shadow-panel-strong)]`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="spectra-save-modal-title" className={`mb-4 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
              保存荧光组合
            </h3>
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="spectra-save-name-input"
                  className={`mb-1 block text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}
                >
                  组合名称
                </label>
                <input
                  id="spectra-save-name-input"
                  type="text"
                  value={saveName}
                  onChange={e => setSaveName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && saveName.trim()) {
                      e.preventDefault();
                      handleSave();
                    }
                  }}
                  placeholder="例如：我的 Th1/Th2 流式面板"
                  className={`${uiSurfaces.input} min-h-[44px] w-full rounded-brand px-3 py-2 ${uiSurfaces.focusRing}`}
                  autoFocus
                />
              </div>
              <div>
                <p className={`mb-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>已选染料</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedDyes.map(dye => (
                    <span
                      key={dye.id}
                      className="inline-flex items-center gap-1.5 rounded bg-[var(--brand-color-bg-subtle)] px-2 py-1 text-[length:var(--type-card-meta)] text-[var(--brand-color-text)]"
                    >
                      <span
                        aria-hidden
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: dye.color }}
                      />
                      {dye.abbr}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowSaveModal(false);
                  setSaveName('');
                }}
                className={`${uiSurfaces.buttonSecondary} min-h-[44px] rounded-brand px-4 py-2 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!saveName.trim()}
                className={`${uiSurfaces.primaryButton} min-h-[44px] rounded-brand px-4 py-2 text-[length:var(--type-button)] hover:bg-[var(--brand-color-primary-active)]! disabled:opacity-50 ${uiSurfaces.focusRing}`}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {showLoadModal && (
        <div
          className={`${uiSurfaces.overlay} ${uiSurfaces.modalBackdrop}`}
          onClick={() => setShowLoadModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="spectra-load-modal-title"
            className={`${uiSurfaces.modal} mx-4 my-auto flex max-h-[80vh] w-full max-w-md flex-col rounded-brand p-6 shadow-[var(--shadow-panel-strong)]`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="spectra-load-modal-title" className={`mb-4 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
              我的荧光组合
            </h3>
            {savedSets.length === 0 ? (
              <p className={`py-8 text-center text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
                暂无保存的组合
              </p>
            ) : (
              <div className="flex-1 space-y-2 overflow-y-auto">
                {savedSets.map(set => {
                  const dyes = set.dyeIds
                    .map(id => fluorescenceDyes.find(d => d.id === normalizeDyeId(id)))
                    .filter((d): d is NonNullable<typeof d> => Boolean(d));
                  return (
                    <div
                      key={set.id}
                      className="rounded-brand border border-[var(--surface-border)] p-3 transition-colors hover:bg-[var(--brand-color-bg-hover)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className={`truncate font-medium ${uiSurfaces.text}`}>
                            {set.name}
                          </p>
                          <p className={`mt-0.5 tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                            {new Date(set.createdAt).toLocaleDateString('zh-CN')}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {dyes.map(dye => (
                              <span
                                key={dye.id}
                                className="inline-flex items-center gap-1 rounded bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]"
                              >
                                <span
                                  aria-hidden
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: dye.color }}
                                />
                                {dye.abbr}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleLoad(set)}
                            aria-label={`加载 ${set.name}`}
                            title="加载"
                            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand p-1.5 text-[var(--brand-color-text-interactive)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                          >
                            <svg aria-hidden className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                              <path d="M4 4a2 2 0 012-2h8a2 2 0 012 2v12a1 1 0 01-1.707.707L10 12.414l-4.293 4.293A1 1 0 014 16V4z" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(set.id)}
                            aria-label={`删除 ${set.name}`}
                            title="删除"
                            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand p-1.5 text-[var(--brand-color-error-text)] hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}
                          >
                            <svg aria-hidden className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                              <path
                                fillRule="evenodd"
                                d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-4 flex justify-end border-t border-[var(--surface-border)] pt-4">
              <button
                type="button"
                onClick={() => setShowLoadModal(false)}
                className={`${uiSurfaces.buttonSecondary} min-h-[44px] rounded-brand px-4 py-2 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
