'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AdminConfirmDialog } from './AdminConfirmDialog';
import { WorkbenchPortal, useWorkbenchDialog } from './workbench-dialog';
import { workbenchBadgeText, workbenchControl, workbenchSelected } from './workbench-styles';

export type AdminDrawerWidth = 'md' | 'lg' | 'xl' | '2xl';
export type AdminDrawerCloseSource = 'backdrop' | 'button' | 'escape';

export type AdminDrawerTab = {
  id: string;
  label: string;
  badge?: number;
  content: ReactNode;
};

export type AdminDrawerProps = {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  onClose: () => void;
  width?: AdminDrawerWidth;
  tabs?: readonly AdminDrawerTab[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  footer?: ReactNode;
  dirty?: boolean;
  /** When supplied, the caller owns confirmation and may call discard to close. */
  onDirtyClose?: (discard: () => void, source: AdminDrawerCloseSource) => void;
  children?: ReactNode;
};

const drawerWidths: Record<AdminDrawerWidth, string> = { md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-xl', '2xl': 'max-w-3xl' };

function DrawerPanel({
  title,
  subtitle,
  headerExtra,
  onClose,
  width = 'lg',
  tabs = [],
  activeTab,
  onTabChange,
  footer,
  dirty = false,
  onDirtyClose,
  children,
}: Omit<AdminDrawerProps, 'open'>) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [internalTab, setInternalTab] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const focusBeforeConfirm = useRef<HTMLElement | null>(null);
  const selectedIndex = Math.max(0, tabs.findIndex((tab) => tab.id === (activeTab ?? internalTab)));

  useEffect(() => {
    if (!confirming) {
      focusBeforeConfirm.current?.focus({ preventScroll: true });
      focusBeforeConfirm.current = null;
    }
  }, [confirming]);

  function requestClose(source: AdminDrawerCloseSource) {
    if (confirming) return;
    if (!dirty) onClose();
    else if (onDirtyClose) onDirtyClose(onClose, source);
    else {
      const focused = document.activeElement;
      focusBeforeConfirm.current = focused instanceof HTMLElement && dialogRef.current?.contains(focused)
        ? focused
        : dialogRef.current;
      setConfirming(true);
    }
  }

  const onKeyDown = useWorkbenchDialog(dialogRef, () => requestClose('escape'));

  function selectTab(index: number) {
    if (index === selectedIndex) return;
    const tab = tabs[index];
    if (activeTab === undefined) setInternalTab(tab.id);
    onTabChange?.(tab.id);
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
      case 'ArrowRight': next = (index + 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    selectTab(next);
  }

  return (
    <>
      <div className="fixed inset-0 z-[calc(var(--site-overlay-z)-1)]">
        <div
          aria-hidden="true"
          className={`absolute inset-0 ${uiSurfaces.modalBackdrop}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => requestClose('backdrop')}
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${id}-title`}
          aria-describedby={subtitle != null ? `${id}-subtitle` : undefined}
          inert={confirming}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className={`absolute inset-y-0 right-0 flex w-full flex-col overflow-hidden outline-none
            motion-safe:starting:translate-x-full motion-safe:transition-transform motion-safe:duration-200
            ${drawerWidths[width]} ${uiSurfaces.modal}`}
        >
          <div className={`flex flex-wrap items-start gap-3 border-b px-4 py-4 sm:px-6 ${uiSurfaces.border}`}>
            <div className="min-w-0 flex-1">
              <h2 id={`${id}-title`} className={`break-words text-lg font-semibold ${uiSurfaces.titleText}`}>{title}</h2>
              {subtitle != null && (
                <div id={`${id}-subtitle`} className={`mt-1 text-sm leading-6 ${uiSurfaces.textSecondary}`}>{subtitle}</div>
              )}
            </div>
            {headerExtra != null && <div className="flex flex-wrap items-center gap-2 [&_button]:min-h-11!">{headerExtra}</div>}
            <button
              type="button"
              aria-label="关闭抽屉"
              onClick={() => requestClose('button')}
              className={`${uiSurfaces.buttonGhost} ${workbenchControl} min-w-11 px-0!`}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {tabs.length > 0 && (
            <div role="tablist" aria-label="详情分区" className={`flex shrink-0 gap-2 overflow-x-auto border-b px-4 py-2 sm:px-6 ${uiSurfaces.border}`}>
              {tabs.map((tab, index) => (
                <button
                  key={tab.id}
                  id={`${id}-tab-${index}`}
                  type="button"
                  role="tab"
                  aria-selected={index === selectedIndex}
                  aria-controls={`${id}-panel-${index}`}
                  tabIndex={index === selectedIndex ? 0 : -1}
                  onKeyDown={(event) => navigateTabs(event, index)}
                  onClick={() => selectTab(index)}
                  className={`shrink-0 whitespace-nowrap ${uiSurfaces.buttonGhost} ${workbenchControl}
                    ${index === selectedIndex ? workbenchSelected : ''}`}
                >
                  {tab.label}
                  {tab.badge != null && <span className={`tabular-nums ${uiSurfaces.badge} ${workbenchBadgeText}`}>{tab.badge.toLocaleString('zh-CN')}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            {children}
            {tabs.map((tab, index) => (
              <div
                key={tab.id}
                id={`${id}-panel-${index}`}
                role="tabpanel"
                aria-labelledby={`${id}-tab-${index}`}
                tabIndex={0}
                hidden={index !== selectedIndex}
                className={uiSurfaces.focusRing}
              >
                {tab.content}
              </div>
            ))}
          </div>
          {footer != null && (
            <div className={`flex shrink-0 flex-wrap justify-end gap-2 border-t px-4 pt-3
              pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-6 [&_button]:min-h-11! ${uiSurfaces.border}`}>
              {footer}
            </div>
          )}
        </div>
      </div>
      <AdminConfirmDialog
        open={confirming}
        title="放弃未保存的修改？"
        description="关闭抽屉后，本次修改将丢失。"
        confirmLabel="放弃修改"
        cancelLabel="继续编辑"
        tone="danger"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onClose();
        }}
      />
    </>
  );
}

export function AdminDrawer({ open, ...props }: AdminDrawerProps) {
  return open ? <WorkbenchPortal><DrawerPanel {...props} /></WorkbenchPortal> : null;
}
