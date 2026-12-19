'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardCheck, ExternalLink, Lightbulb, Wrench } from 'lucide-react';
import type { SceneDifficulty } from '@/data/scenes';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';
import type { SceneUiCopy } from '@/lib/scene-ui-copy';

type SceneDifficultyWorkbenchProps = {
  difficulties: SceneDifficulty[];
  theme: SceneTheme;
  ui: SceneUiCopy['difficulty'];
};

export default function SceneDifficultyWorkbench({ difficulties, ui }: SceneDifficultyWorkbenchProps) {
  const [activeId, setActiveId] = useState(difficulties[0]?.id ?? '');
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const activeDifficulty = useMemo(
    () => difficulties.find((difficulty) => difficulty.id === activeId) ?? difficulties[0],
    [activeId, difficulties],
  );

  if (!activeDifficulty) return null;

  const checkedCount = activeDifficulty.checks.filter((check) => checkedItems[`${activeDifficulty.id}:${check}`]).length;

  return (
    <section className={`mb-8 p-4 sm:p-5 ${sceneSurfaceClasses.section}`}>
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-warning-text)]">
            <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {ui.sectionBadge}
          </div>
          <h2
            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
          >
            {ui.title}
          </h2>
          <p className={`mt-1 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
            {ui.subtitle}
          </p>
        </div>
        <div
          className={`shrink-0 rounded-brand px-3 py-2 text-[length:var(--type-meta)] tabular-nums ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.mutedText}`}
        >
          {ui.progressPrefix}{' '}
          <span className="font-medium text-[var(--brand-color-text-interactive)]">{checkedCount}</span> /{' '}
          {activeDifficulty.checks.length}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[0.78fr_1.22fr]">
        <div className="space-y-2">
          {difficulties.map((difficulty) => {
            const isActive = difficulty.id === activeDifficulty.id;
            return (
              <button
                key={difficulty.id}
                type="button"
                onClick={() => setActiveId(difficulty.id)}
                className={`min-h-[44px] w-full rounded-brand border p-4 text-left transition ${sceneSurfaceClasses.focusRing} ${
                  isActive
                    ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text)]'
                    : `${sceneSurfaceClasses.card} ${sceneSurfaceClasses.text} hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)]`
                }`}
              >
                <span className="block text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)]">
                  {difficulty.label}
                </span>
                <span
                  className={`mt-1 block text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${
                    isActive ? 'text-[var(--brand-color-text-interactive)]' : sceneSurfaceClasses.mutedText
                  }`}
                >
                  {difficulty.symptom}
                </span>
              </button>
            );
          })}
        </div>

        <div className={`p-4 ${sceneSurfaceClasses.card}`}>
          <div className="mb-4">
            <h3
              className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
            >
              {activeDifficulty.label}
            </h3>
            <p className={`mt-1 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
              {activeDifficulty.symptom}
            </p>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <div className={`rounded-brand p-4 ${sceneSurfaceClasses.subPanel}`}>
              <p className={`mb-3 text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>
                {ui.causesTitle}
              </p>
              <ul className={`space-y-2 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                {activeDifficulty.causes.map((cause) => (
                  <li key={cause} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-warning)]" aria-hidden />
                    <span>{cause}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={`rounded-brand p-4 ${sceneSurfaceClasses.subPanel}`}>
              <p className={`mb-3 text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>
                {ui.checksTitle}
              </p>
              <div className="space-y-2">
                {activeDifficulty.checks.map((check) => {
                  const key = `${activeDifficulty.id}:${check}`;
                  const checked = Boolean(checkedItems[key]);
                  return (
                    <label
                      key={check}
                      className={`flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-brand p-2.5 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.mutedText}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setCheckedItems((current) => ({ ...current, [key]: !checked }))}
                        className={`mt-1 h-4 w-4 shrink-0 rounded border-[var(--surface-border)] accent-[var(--brand-color-primary)] ${sceneSurfaceClasses.focusRing}`}
                      />
                      <span className={checked ? 'line-through text-[var(--brand-color-text-quaternary)]' : ''}>{check}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_0.92fr]">
            <div className={`rounded-brand p-4 ${sceneSurfaceClasses.card}`}>
              <div className="mb-3 flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
                <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>
                  {ui.fixesTitle}
                </p>
              </div>
              <ul className={`space-y-2 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                {activeDifficulty.fixes.map((fix) => (
                  <li key={fix} className="flex gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
                    <span>{fix}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-brand-lg border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] p-4">
              <div className="mb-3 flex items-center gap-2">
                <Lightbulb className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
                <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>
                  {ui.adviceTitle}
                </p>
              </div>
              <p className={`mb-3 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                {ui.adviceLead}
              </p>
              <p className={`mb-3 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                {activeDifficulty.bundleHint}
              </p>
              <p className={`mb-2 text-[length:var(--type-card-meta)] font-medium ${sceneSurfaceClasses.mutedText}`}>
                {ui.resourcesTitle}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeDifficulty.productLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.focusRing}`}
                  >
                    {link.label}
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
