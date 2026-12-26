'use client';

import { useEffect, useState } from 'react';
import { Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { calculatorInputClass, calculatorPanelClass } from './fieldClasses';

type TimerItem = {
  id: string;
  label: string;
  durationSec: number;
  remainingSec: number;
  endsAt: number | null; // epoch ms when running
  done: boolean;
};

const STORAGE_KEY = 'libereal_lab_timers_v1';

const PRESETS = [
  { label: '洗膜 TBST', minutes: 5 },
  { label: '封闭 / 短孵育', minutes: 15 },
  { label: '二抗孵育', minutes: 30 },
  { label: '一抗孵育', minutes: 60 },
  { label: '转膜', minutes: 90 },
];

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio restrictions.
  }
}

function fmtSec(total: number) {
  const s = Math.max(0, Math.ceil(total));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function loadTimers(): TimerItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // ignore
  }
  return [];
}

function currentEpochMs(): number {
  return Date.now();
}

export default function LabTimerTool() {
  const [timers, setTimers] = useState<TimerItem[]>(() => loadTimers());
  const [newLabel, setNewLabel] = useState('TBST 洗膜');
  const [newMinutes, setNewMinutes] = useState('5');
  const [now, setNow] = useState<number>(() => currentEpochMs());

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(timers));
    } catch {
      // ignore
    }
  }, [timers]);

  const hasRunning = timers.some((t) => t.endsAt !== null);

  useEffect(() => {
    if (!hasRunning) return;
    const id = window.setInterval(() => {
      const ts = currentEpochMs();
      setNow(ts);
      setTimers((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.endsAt !== null && ts >= t.endsAt) {
            changed = true;
            playBeep();
            return { ...t, endsAt: null, remainingSec: 0, done: true };
          }
          return t;
        });
        return changed ? next : prev;
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [hasRunning]);

  const addTimer = (label: string, minutes: number) => {
    const sec = Math.max(1, Math.round(minutes * 60));
    setTimers((prev) => [
      ...prev,
      {
        id: `t-${currentEpochMs()}-${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim() || '实验计时',
        durationSec: sec,
        remainingSec: sec,
        endsAt: null,
        done: false,
      },
    ]);
  };

  const toggleRun = (id: string) => {
    const ts = currentEpochMs();
    setNow(ts);
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        if (t.endsAt !== null) {
          return { ...t, remainingSec: Math.max(0, (t.endsAt - ts) / 1000), endsAt: null };
        }
        const rem = t.done || t.remainingSec <= 0 ? t.durationSec : t.remainingSec;
        return { ...t, remainingSec: rem, endsAt: ts + rem * 1000, done: false };
      }),
    );
  };

  const resetTimer = (id: string) => {
    setTimers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, endsAt: null, remainingSec: t.durationSec, done: false } : t)),
    );
  };

  const removeTimer = (id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>多通道实验计时器</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>纯本地运行，支持同时开多个倒计时；采用绝对时间戳计算，手机锁屏切后台也不会跑偏。</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => addTimer(p.label, p.minutes)}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {p.label} ({p.minutes} 分钟)
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_120px_auto]">
        <input type="text" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="计时标签" className={calculatorInputClass} aria-label="计时标签" />
        <input type="number" inputMode="decimal" value={newMinutes} onChange={(e) => setNewMinutes(e.target.value)} placeholder="分钟" className={calculatorInputClass} aria-label="计时分钟数" />
        <button
          type="button"
          onClick={() => addTimer(newLabel, Number.parseFloat(newMinutes) || 1)}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-brand px-4 text-sm font-medium ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          新建计时
        </button>
      </div>

      {timers.length === 0 ? (
        <p className={`rounded-brand border border-dashed border-[var(--brand-color-border)] p-6 text-center text-sm ${uiSurfaces.textSecondary}`}>
          点上方快捷预设或自定义创建一个倒计时
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {timers.map((t) => {
            const rem = t.endsAt !== null ? Math.max(0, (t.endsAt - now) / 1000) : t.remainingSec;
            const running = t.endsAt !== null;
            return (
              <div
                key={t.id}
                className={`rounded-brand border p-4 tabular-nums ${
                  t.done
                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-bg)]'
                    : 'border-[var(--surface-border)] bg-[var(--surface-muted)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className={`font-medium ${uiSurfaces.titleText}`}>{t.label}</span>
                  <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                    {t.done ? '已结束' : running ? '计时中' : '已暂停'}
                  </span>
                </div>
                <p className={`my-2 font-mono text-3xl font-medium ${t.done ? uiSurfaces.textInteractive : uiSurfaces.titleText}`}>
                  {fmtSec(rem)}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleRun(t.id)}
                    className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-brand px-3 text-sm font-medium ${running ? uiSurfaces.buttonSecondary : uiSurfaces.buttonPrimary}`}
                  >
                    {running ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    {running ? '暂停' : t.done ? '重新开始' : '开始'}
                  </button>
                  <button
                    type="button"
                    onClick={() => resetTimer(t.id)}
                    aria-label={`重置 ${t.label}`}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand ${uiSurfaces.buttonSecondary}`}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTimer(t.id)}
                    aria-label={`删除 ${t.label}`}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand border border-[var(--surface-border)] ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
