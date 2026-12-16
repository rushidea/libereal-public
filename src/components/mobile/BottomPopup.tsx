'use client';

import { ReactNode, useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useModalFocus } from '@/hooks/useModalFocus';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface BottomPopupProps {
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
  label?: string;
  placement?: 'bottom' | 'top-left';
}

const DISMISS_THRESHOLD = 100;
const ACTIVE_POPUP_COUNT_ATTR = 'data-mobile-bottom-popup-count';
const ACTIVE_POPUP_OPEN_ATTR = 'data-mobile-bottom-popup-open';
const SCROLL_LOCK_Y_ATTR = 'data-mobile-bottom-popup-scroll-y';

function isScrollableOverflow(overflowY: string) {
  return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
}

/** Allow touchmove only inside a scrollable sheet region that still has room to scroll. */
function touchMoveAllowed(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;

  let el: Element | null = target;
  while (el && el !== document.body) {
    if (el instanceof HTMLElement) {
      const style = window.getComputedStyle(el);
      if (isScrollableOverflow(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

function lockBodyScroll() {
  if (document.body.hasAttribute(SCROLL_LOCK_Y_ATTR)) return;

  const scrollY = window.scrollY;
  document.body.setAttribute(SCROLL_LOCK_Y_ATTR, String(scrollY));
  document.body.style.overflow = 'hidden';
  document.body.style.position = 'fixed';
  document.body.style.top = `-${scrollY}px`;
  document.body.style.left = '0';
  document.body.style.right = '0';
  document.body.style.width = '100%';
  document.documentElement.style.overscrollBehavior = 'none';
}

function unlockBodyScroll() {
  const raw = document.body.getAttribute(SCROLL_LOCK_Y_ATTR);
  if (raw === null) return;

  const scrollY = Number(raw) || 0;
  document.body.removeAttribute(SCROLL_LOCK_Y_ATTR);
  document.body.style.overflow = '';
  document.body.style.position = '';
  document.body.style.top = '';
  document.body.style.left = '';
  document.body.style.right = '';
  document.body.style.width = '';
  document.documentElement.style.overscrollBehavior = '';
  window.scrollTo(0, scrollY);
}

export default function BottomPopup({ isOpen, onClose, children, label = '操作面板', placement = 'bottom' }: BottomPopupProps) {
  const [translateY, setTranslateY] = useState(0);
  const [isClosing, setIsClosing] = useState(false);
  const isTopLeft = placement === 'top-left';
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visible = isOpen || isClosing;
  const pointerStartY = useRef(0);
  const currentTranslateY = useRef(0);

  const handleClose = useCallback(() => {
    if (closeTimer.current !== null) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setTranslateY(0);
      onClose();
      return;
    }
    setIsClosing(true);
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setIsClosing(false);
      setTranslateY(0);
      onClose();
    }, 200);
  }, [onClose]);

  const handlePointerStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    pointerStartY.current = e.clientY;
    currentTranslateY.current = translateY;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, [translateY]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const deltaY = e.clientY - pointerStartY.current;
    if (deltaY > 0) {
      setTranslateY(currentTranslateY.current + deltaY);
    }
  }, []);

  const handlePointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (currentTranslateY.current + Math.max(e.clientY - pointerStartY.current, 0) > DISMISS_THRESHOLD) {
      handleClose();
    } else {
      setTranslateY(0);
    }
  }, [handleClose]);

  useModalFocus(visible, dialogRef, handleClose);

  useEffect(() => () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
  }, []);

  useEffect(() => {
    if (!visible) return;

    const currentCount = Number(document.body.getAttribute(ACTIVE_POPUP_COUNT_ATTR) || '0');
    document.body.setAttribute(ACTIVE_POPUP_COUNT_ATTR, String(currentCount + 1));
    document.body.setAttribute(ACTIVE_POPUP_OPEN_ATTR, 'true');
    if (currentCount === 0) {
      lockBodyScroll();
    }

    const onTouchMove = (event: TouchEvent) => {
      if (touchMoveAllowed(event.target)) return;
      event.preventDefault();
    };
    document.addEventListener('touchmove', onTouchMove, { passive: false });

    return () => {
      document.removeEventListener('touchmove', onTouchMove);

      const nextCount = Math.max(
        Number(document.body.getAttribute(ACTIVE_POPUP_COUNT_ATTR) || '1') - 1,
        0,
      );

      if (nextCount === 0) {
        document.body.removeAttribute(ACTIVE_POPUP_COUNT_ATTR);
        document.body.removeAttribute(ACTIVE_POPUP_OPEN_ATTR);
        unlockBodyScroll();
      } else {
        document.body.setAttribute(ACTIVE_POPUP_COUNT_ATTR, String(nextCount));
      }
    };
  }, [visible]);

  if (!visible) return null;

  const popupContent = (
    <div
      className={`fixed inset-0 z-site-overlay motion-safe:transition-opacity motion-safe:duration-200 ${isClosing ? 'opacity-0' : 'opacity-100'}`}
    >
      <div
        className={`absolute inset-0 touch-none ${uiSurfaces.modalBackdrop}`}
        onClick={handleClose}
        aria-hidden
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-mobile-popup-placement={placement}
        className={`absolute min-w-0 overscroll-contain ${isTopLeft ? 'libereal-mobile-top-popup motion-safe:transition-[opacity,transform] motion-safe:duration-200 ease-out' : 'left-0 right-0 rounded-t-[var(--brand-border-radius-lg)] motion-safe:transition-transform motion-safe:duration-200 ease-out libereal-mobile-bottom-sheet'} ${uiSurfaces.modal} ${isClosing ? (isTopLeft ? '-translate-y-2 scale-[.98] opacity-0' : 'translate-y-full') : ''}`}
        style={isTopLeft || isClosing ? undefined : { transform: `translateY(${translateY}px)` }}
        onClick={(e) => e.stopPropagation()}
      >
        {isTopLeft ? (
          <button
            type="button"
            data-modal-initial-focus
            aria-label={`关闭${label}`}
            className={`absolute right-4 top-3 z-10 flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.mobilePopupControl} ${uiSurfaces.focusRing}`}
            onClick={handleClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        ) : (
          <div className="relative flex min-h-[44px] items-center justify-center px-12">
            <div
              aria-hidden="true"
              className="flex min-h-[44px] w-full touch-none cursor-grab items-center justify-center active:cursor-grabbing"
              onPointerDown={handlePointerStart}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={() => setTranslateY(0)}
            >
              <div className="h-1 w-10 rounded-full bg-[var(--brand-color-border)]" />
            </div>
            <button
              type="button"
              data-modal-initial-focus
              aria-label={`关闭${label}`}
              className={`absolute right-2 top-0 flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.mobilePopupControl} ${uiSurfaces.focusRing}`}
              onClick={handleClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );

  return createPortal(popupContent, document.body);
}
