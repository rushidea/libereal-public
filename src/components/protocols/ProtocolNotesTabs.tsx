'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, CheckCircle2, Lightbulb } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface ProtocolNotesTabsProps {
  tips: readonly string[];
  communityTips?: readonly string[];
}

type NotesTabKey = 'pitfalls' | 'community';

export default function ProtocolNotesTabs({
  tips,
  communityTips = [],
}: ProtocolNotesTabsProps) {
  const baseId = useId();
  const hasPitfalls = tips.length > 0;
  const hasCommunity = communityTips.length > 0;
  const [activeTab, setActiveTab] = useState<NotesTabKey>(
    hasPitfalls ? 'pitfalls' : 'community',
  );

  if (!hasPitfalls && !hasCommunity) {
    return null;
  }

  const showTabs = hasPitfalls && hasCommunity;
  const currentTab: NotesTabKey = showTabs
    ? activeTab
    : hasPitfalls
      ? 'pitfalls'
      : 'community';

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      if (event.key === 'Home') {
        setActiveTab('pitfalls');
      } else if (event.key === 'End') {
        setActiveTab('community');
      } else {
        setActiveTab((prev) => (prev === 'pitfalls' ? 'community' : 'pitfalls'));
      }
    }
  };

  const pitfallTabId = `${baseId}-tab-pitfalls`;
  const communityTabId = `${baseId}-tab-community`;
  const panelId = `${baseId}-panel`;

  return (
    <section
      aria-label="实验注意事项与实战经验"
      className={`${uiSurfaces.panel} min-w-0 p-5 sm:p-6`}
    >
      {/* Screen Interactive Tab View */}
      <div data-print-hide="true" className="print:hidden">
        {showTabs ? (
          <div
            role="tablist"
            aria-label="实验笔记分类"
            className="mb-4 flex items-center gap-1 border-b border-[var(--brand-color-hairline)]"
          >
            <button
              id={pitfallTabId}
              type="button"
              role="tab"
              aria-selected={currentTab === 'pitfalls'}
              aria-controls={panelId}
              tabIndex={currentTab === 'pitfalls' ? 0 : -1}
              onClick={() => setActiveTab('pitfalls')}
              onKeyDown={handleTabKeyDown}
              className={`-mb-px inline-flex min-h-[44px] cursor-pointer items-center gap-2 border-b-2 px-3 text-[length:var(--type-button)] font-medium transition-colors motion-reduce:transition-none sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                currentTab === 'pitfalls'
                  ? 'border-[var(--brand-color-primary)] text-[var(--brand-color-text)]'
                  : 'border-transparent text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)]'
              }`}
            >
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${
                  currentTab === 'pitfalls'
                    ? 'text-[var(--brand-color-warning-text)]'
                    : uiSurfaces.textQuaternary
                }`}
                aria-hidden="true"
              />
              <span>关键避坑要点</span>
            </button>

            <button
              id={communityTabId}
              type="button"
              role="tab"
              aria-selected={currentTab === 'community'}
              aria-controls={panelId}
              tabIndex={currentTab === 'community' ? 0 : -1}
              onClick={() => setActiveTab('community')}
              onKeyDown={handleTabKeyDown}
              className={`-mb-px inline-flex min-h-[44px] cursor-pointer items-center gap-2 border-b-2 px-3 text-[length:var(--type-button)] font-medium transition-colors motion-reduce:transition-none sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                currentTab === 'community'
                  ? 'border-[var(--brand-color-primary)] text-[var(--brand-color-text)]'
                  : 'border-transparent text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)]'
              }`}
            >
              <Lightbulb
                className={`h-4 w-4 shrink-0 ${
                  currentTab === 'community'
                    ? 'text-[var(--brand-color-text-interactive)]'
                    : uiSurfaces.textQuaternary
                }`}
                aria-hidden="true"
              />
              <span>社区实战小窍门</span>
            </button>
          </div>
        ) : (
          <h2
            className={`mb-4 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            {currentTab === 'pitfalls' ? (
              <>
                <AlertTriangle
                  className="h-4 w-4 shrink-0 text-[var(--brand-color-warning-text)]"
                  aria-hidden="true"
                />
                <span>关键避坑要点</span>
              </>
            ) : (
              <>
                <Lightbulb
                  className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                  aria-hidden="true"
                />
                <span>社区实战小窍门</span>
              </>
            )}
          </h2>
        )}

        <div
          id={showTabs ? panelId : undefined}
          role={showTabs ? 'tabpanel' : undefined}
          aria-labelledby={
            showTabs
              ? currentTab === 'pitfalls'
                ? pitfallTabId
                : communityTabId
              : undefined
          }
        >
          {currentTab === 'pitfalls' ? (
            <ul className="space-y-2.5">
              {tips.map((tip, idx) => (
                <li
                  key={idx}
                  className={`grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}
                >
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-color-success-text)]"
                    aria-hidden="true"
                  />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-2.5">
              {communityTips.map((tip, idx) => (
                <li
                  key={idx}
                  className={`grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}
                >
                  <span
                    className="mt-2 flex h-1.5 w-1.5 justify-self-center rounded-full bg-[var(--brand-color-primary)]"
                    aria-hidden="true"
                  />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Clean Print-Only View: renders full text of both Pitfalls and Community Tips without tab controls */}
      <div className="hidden space-y-5 print:block">
        {hasPitfalls ? (
          <div className="break-inside-avoid">
            <h2 className="mb-2.5 text-[15px] font-medium text-[#111827]">
              关键避坑要点
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-[1.6] text-[#374151]">
              {tips.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {hasCommunity ? (
          <div className="break-inside-avoid">
            <h2 className="mb-2.5 text-[15px] font-medium text-[#111827]">
              社区实战小窍门
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-[1.6] text-[#374151]">
              {communityTips.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
