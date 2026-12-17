'use client';

import { useId, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { WorkbenchPortal } from './workbench-dialog';
import { workbenchControl, workbenchDanger } from './workbench-styles';

export type AdminBatchAction = {
  id: string;
  label: string;
  onClick: () => void;
  variant?: 'default' | 'danger';
  disabled?: boolean;
  permissionHint?: string;
};

export type AdminStickyBatchBarProps = {
  selectedCount: number;
  actions: readonly AdminBatchAction[];
  onSelectAll?: () => void;
  onClearSelection: () => void;
  allSelected?: boolean;
  selectAllLabel?: string;
  children?: ReactNode;
};

export function AdminStickyBatchBar({
  selectedCount,
  actions,
  onSelectAll,
  onClearSelection,
  allSelected = false,
  selectAllLabel = '全选',
  children,
}: AdminStickyBatchBarProps) {
  const id = useId();
  if (selectedCount <= 0) return null;

  return (
    <WorkbenchPortal>
      <section
        aria-label="批量操作"
        className={`fixed inset-x-3 bottom-[calc(var(--mobile-bottom-nav-height)+0.75rem)] z-[calc(var(--site-overlay-z)-2)]
          mx-auto flex max-h-[50dvh] max-w-5xl flex-wrap items-center gap-3 overflow-y-auto overscroll-contain
          rounded-[var(--brand-border-radius-lg)] p-3 lg:bottom-5 ${uiSurfaces.panelStrong}`}
      >
        <p role="status" className={`shrink-0 text-sm font-medium tabular-nums ${uiSurfaces.titleText}`}>
          已选 {selectedCount.toLocaleString('zh-CN')} 条
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onSelectAll && (
            <button type="button" className={`${uiSurfaces.buttonGhost} ${workbenchControl}`} onClick={onSelectAll} disabled={allSelected}>
              {selectAllLabel}
            </button>
          )}
          <button type="button" className={`${uiSurfaces.buttonGhost} ${workbenchControl}`} onClick={onClearSelection}>
            取消选择
          </button>
        </div>
        <div className="flex flex-wrap items-start gap-2 sm:ms-auto">
          {actions.map(({ id: actionId, label, onClick, variant = 'default', disabled, permissionHint }, index) => (
            <div key={actionId} className="flex flex-col items-start gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={onClick}
                aria-describedby={permissionHint ? `${id}-hint-${index}` : undefined}
                className={`${variant === 'danger' ? `${uiSurfaces.buttonDanger} ${workbenchDanger}` : uiSurfaces.button} ${workbenchControl}`}
              >
                {label}
              </button>
              {permissionHint && (
                <span id={`${id}-hint-${index}`} className={`text-xs ${uiSurfaces.textSecondary}`}>{permissionHint}</span>
              )}
            </div>
          ))}
          {children}
        </div>
      </section>
    </WorkbenchPortal>
  );
}
