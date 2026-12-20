'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, FlaskConical, Search } from 'lucide-react';
import type { CrossLinkedBufferDetail } from '@/data/knowledge-cross-links';
import {
  detectBufferBaseVolumeMl,
  scaleBufferAmountForVolume,
} from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

type SceneBufferRecipesPanelProps = {
  buffers: readonly CrossLinkedBufferDetail[];
};

const VOLUME_PRESETS = [
  { label: '100 mL', ml: 100 },
  { label: '250 mL', ml: 250 },
  { label: '500 mL', ml: 500 },
  { label: '1 L', ml: 1000 },
] as const;

function extractReagentKeyword(name: string): string {
  const cleaned = name
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || name.trim();
}

export default function SceneBufferRecipesPanel({ buffers }: SceneBufferRecipesPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(() => buffers[0]?.id ?? '');
  const [targetVolumeMl, setTargetVolumeMl] = useState<number>(1000);
  const [customVolumeInput, setCustomVolumeInput] = useState<string>('1000');
  const [multiplier, setMultiplier] = useState<number>(1);

  const activeBuffer = useMemo(
    () => buffers.find((item) => item.id === selectedId) ?? buffers[0],
    [buffers, selectedId],
  );

  const availableMultipliers = useMemo(() => {
    const raw = activeBuffer?.concentrationMultipliers;
    if (!raw || raw.length === 0) return [1];
    return raw;
  }, [activeBuffer]);

  const effectiveMultiplier = availableMultipliers.includes(multiplier)
    ? multiplier
    : (availableMultipliers[0] ?? 1);

  const baseVolumeMl = useMemo(() => {
    if (!activeBuffer) return null;
    return detectBufferBaseVolumeMl(activeBuffer.components);
  }, [activeBuffer]);

  if (!activeBuffer) return null;

  const handleSelectPreset = (ml: number) => {
    setTargetVolumeMl(ml);
    setCustomVolumeInput(String(ml));
  };

  const handleCustomVolumeChange = (value: string) => {
    setCustomVolumeInput(value);
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 100000) {
      setTargetVolumeMl(parsed);
    }
  };

  const canScale = baseVolumeMl !== null && Number.isFinite(targetVolumeMl) && targetVolumeMl > 0;

  return (
    <div className={`rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FlaskConical
              className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
              aria-hidden="true"
            />
            <h3
              className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
            >
              常用缓冲液配方
            </h3>
          </div>
          <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
            按目标配制体积动态换算用量，可直接跳转到试剂目录查货。
          </p>
        </div>

        <Link
          href={`/protocols/buffers/${activeBuffer.id}`}
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
        >
          <span>完整配制步骤</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div
        className={
          buffers.length > 1
            ? 'grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start'
            : ''
        }
      >
        {buffers.length > 1 ? (
          <>
            {/* 移动端与平板：<=4 项自动换行胶囊，>4 项使用原生下拉选择，彻底避免跨屏横向滚动 */}
            <div className="lg:hidden">
              {buffers.length <= 4 ? (
                <div
                  role="group"
                  aria-label="选择常用缓冲液"
                  className="flex flex-wrap gap-1.5"
                >
                  {buffers.map((buffer) => {
                    const active = buffer.id === activeBuffer.id;
                    return (
                      <button
                        key={buffer.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedId(buffer.id);
                          setMultiplier(1);
                        }}
                        className={`inline-flex min-h-[44px] cursor-pointer items-center rounded-brand border px-3 text-left text-[length:var(--type-card-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                          active
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                            : 'border-[var(--surface-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                        }`}
                      >
                        {buffer.name}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <label className="block">
                  <span className={`mb-1.5 block text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                    切换常用缓冲液配方
                  </span>
                  <select
                    aria-label="切换常用缓冲液配方"
                    value={activeBuffer.id}
                    onChange={(event) => {
                      setSelectedId(event.target.value);
                      setMultiplier(1);
                    }}
                    className={`h-[44px] w-full rounded-brand border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-0 text-[length:var(--type-card-body)] leading-none ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                  >
                    {buffers.map((buffer) => (
                      <option key={buffer.id} value={buffer.id}>
                        {buffer.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {/* 桌面端：左竖排配方清单（鼠标原生上下滚轮，自然折行不撑宽） */}
            <div
              role="group"
              aria-label="选择常用缓冲液"
              className="hidden max-h-[440px] space-y-1 overflow-y-auto rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-2 lg:block"
            >
              {buffers.map((buffer) => {
                const active = buffer.id === activeBuffer.id;
                return (
                  <button
                    key={buffer.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedId(buffer.id);
                      setMultiplier(1);
                    }}
                    className={`flex min-h-[40px] w-full cursor-pointer flex-col items-start rounded-brand border px-3 py-2 text-left transition-colors ${uiSurfaces.focusRing} ${
                      active
                        ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                        : 'border-transparent bg-transparent text-[var(--brand-color-text)] hover:border-[var(--surface-border)] hover:bg-[var(--surface-panel)]'
                    }`}
                  >
                    <span className="line-clamp-2 text-[length:var(--type-card-body)] font-medium leading-[1.35]">
                      {buffer.name}
                    </span>
                    <span
                      className={`mt-0.5 text-[length:var(--type-card-meta)] ${
                        active ? 'opacity-85' : uiSurfaces.textSecondary
                      }`}
                    >
                      {buffer.category}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}

        <div className="min-w-0 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h4 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
              {activeBuffer.name}
            </h4>
            <p className={`mt-1 text-[length:var(--type-card-meta)] leading-relaxed ${uiSurfaces.textSecondary}`}>
              {activeBuffer.description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {VOLUME_PRESETS.map((preset) => {
              const active = targetVolumeMl === preset.ml;
              return (
                <button
                  key={preset.ml}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectPreset(preset.ml)}
                  className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center rounded-brand border px-2.5 text-[length:var(--type-card-button)] font-medium tabular-nums transition-colors ${uiSurfaces.focusRing} ${
                    active
                      ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                      : 'border-[var(--surface-border)] bg-[var(--surface-panel)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}

            <label className="inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-input)] px-2.5">
              <span className="sr-only">自定义配制体积（毫升）</span>
              <input
                type="number"
                inputMode="decimal"
                min={1}
                max={100000}
                step="any"
                value={customVolumeInput}
                onChange={(event) => handleCustomVolumeChange(event.target.value)}
                className={`w-16 bg-transparent text-right text-[length:var(--type-card-body)] tabular-nums ${uiSurfaces.text} focus:outline-none`}
              />
              <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                mL
              </span>
            </label>
          </div>
        </div>

        {availableMultipliers.length > 1 ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
              工作液倍数：
            </span>
            {availableMultipliers.map((mult) => {
              const active = effectiveMultiplier === mult;
              return (
                <button
                  key={mult}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMultiplier(mult)}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center rounded-brand border px-2.5 text-[length:var(--type-card-button)] font-medium tabular-nums transition-colors ${uiSurfaces.focusRing} ${
                    active
                      ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                      : 'border-[var(--surface-border)] bg-[var(--surface-panel)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                  }`}
                >
                  {mult}×
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-4 overflow-hidden rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)]">
          <div className="divide-y divide-[var(--brand-color-hairline)]">
            {activeBuffer.components.map((component) => {
              const displayAmount = canScale
                ? scaleBufferAmountForVolume(
                    component.amount,
                    effectiveMultiplier,
                    targetVolumeMl,
                    baseVolumeMl,
                  )
                : component.amount;
              const keyword = extractReagentKeyword(component.name);
              return (
                <div
                  key={`${activeBuffer.id}-${component.name}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-2.5"
                >
                  <span className={`min-w-0 flex-1 text-[length:var(--type-card-body)] ${uiSurfaces.text}`}>
                    {component.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={`text-[length:var(--type-card-body)] font-medium tabular-nums ${uiSurfaces.titleText}`}
                    >
                      {displayAmount}
                    </span>
                    <Link
                      href={`/products/catalog?q=${encodeURIComponent(keyword)}`}
                      aria-label={`在试剂目录搜索 ${keyword}`}
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand-sm px-2 text-[length:var(--type-card-meta)] font-medium transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                    >
                      <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>查试剂</span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}
        >
          <span>保存条件：{activeBuffer.storage}</span>
          {!canScale ? (
            <span>该配方未标注标准定容基准，当前显示原始用量</span>
          ) : (
            <span className="tabular-nums">
              基准 {baseVolumeMl} mL → 目标 {targetVolumeMl} mL（{effectiveMultiplier}×）
            </span>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
