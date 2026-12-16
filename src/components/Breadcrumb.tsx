'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { middleTruncate } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface BreadcrumbDropdownItem {
  label: string;
  href: string;
  active?: boolean;
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
  dropdownItems?: BreadcrumbDropdownItem[];
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
  className?: string;
}

export default function Breadcrumb({ items, className = 'mb-4' }: BreadcrumbProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [alignRight, setAlignRight] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hasAnyDropdown = items.some((item) => Boolean(item.dropdownItems?.length));

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const computeAlignRight = (el: HTMLElement | null, itemCount = 0) => {
    if (!el || typeof window === 'undefined') return false;
    const estimatedWidth = itemCount > 26 ? 576 : itemCount > 14 ? 384 : 288;
    return el.getBoundingClientRect().left + estimatedWidth > window.innerWidth - 16;
  };

  const openMenu = (index: number, el: HTMLElement | null, itemCount = 0) => {
    clearCloseTimer();
    setAlignRight(computeAlignRight(el, itemCount));
    setOpenIndex(index);
  };

  const toggleMenu = (index: number, el: HTMLElement | null, itemCount = 0) => {
    clearCloseTimer();
    if (openIndex === index) {
      setOpenIndex(null);
      return;
    }
    setAlignRight(computeAlignRight(el, itemCount));
    setOpenIndex(index);
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setOpenIndex(null);
    }, 150);
  };

  useEffect(() => {
    if (openIndex === null) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenIndex(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenIndex(null);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openIndex]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  if (!items.length) return null;

  return (
    <nav ref={navRef} aria-label="面包屑导航" className={className}>
      <ol
        className={
          hasAnyDropdown
            ? `flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs sm:text-sm ${uiSurfaces.textSecondary}`
            : `flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-xs sm:text-sm ${uiSurfaces.textSecondary}`
        }
      >
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          const displayLabel = isLast ? middleTruncate(item.label, 20, 12) : item.label;
          const dropdownItems = item.dropdownItems;
          const hasDropdown = Boolean(dropdownItems && dropdownItems.length > 0);
          const isOpen = openIndex === index;

          return (
            <li key={`${item.label}-${index}`} className="inline-flex min-w-0 items-center gap-1.5">
              {index > 0 && (
                <ChevronRight
                  size={13}
                  aria-hidden="true"
                  className={`shrink-0 opacity-60 ${uiSurfaces.textQuaternary}`}
                />
              )}
              {hasDropdown && dropdownItems ? (
                <div
                  className="relative inline-flex min-w-0 items-center gap-0.5"
                  onMouseEnter={(e) => openMenu(index, e.currentTarget, dropdownItems.length)}
                  onMouseLeave={scheduleClose}
                >
                  {item.href && !isLast ? (
                    <>
                      <Link
                        href={item.href}
                        onClick={() => setOpenIndex(null)}
                        className={`rounded-[var(--brand-border-radius-xs)] px-0.5 transition-colors ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                      >
                        {displayLabel}
                      </Link>
                      <button
                        type="button"
                        onClick={(e) => toggleMenu(index, e.currentTarget.parentElement, dropdownItems.length)}
                        aria-haspopup="menu"
                        aria-expanded={isOpen}
                        aria-label={`展开${item.label}下级菜单`}
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-[var(--brand-border-radius-xs)] transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                      >
                        <ChevronDown
                          size={12}
                          aria-hidden="true"
                          className={`opacity-70 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-current={isLast ? 'page' : undefined}
                      aria-haspopup="menu"
                      aria-expanded={isOpen}
                      title={item.label}
                      onClick={(e) => toggleMenu(index, e.currentTarget.parentElement, dropdownItems.length)}
                      className={`inline-flex min-w-0 items-center gap-0.5 rounded-[var(--brand-border-radius-xs)] px-0.5 transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing} ${
                        isLast ? `font-medium ${uiSurfaces.titleText}` : ''
                      }`}
                    >
                      <span className="min-w-0 truncate">{displayLabel}</span>
                      <ChevronDown
                        size={12}
                        aria-hidden="true"
                        className={`shrink-0 opacity-70 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  )}

                  {isOpen && (
                    <div
                      role="menu"
                      aria-label={`${item.label}快速跳转`}
                      className={`absolute top-full z-[70] pt-1.5 ${alignRight ? 'right-0' : 'left-0'}`}
                    >
                      <div
                        className={`grid max-w-[calc(100vw-2rem)] gap-x-1 gap-y-0.5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-modal)] p-1.5 shadow-lg ${uiSurfaces.popoverEnter} ${
                          dropdownItems.length > 26
                            ? 'w-[18rem] grid-cols-1 sm:w-[24rem] sm:grid-cols-2 md:w-[36rem] md:grid-cols-3'
                            : dropdownItems.length > 14
                              ? 'w-[15rem] grid-cols-1 sm:w-[24rem] sm:grid-cols-2'
                              : 'min-w-[12rem] w-max max-w-[18rem] grid-cols-1'
                        }`}
                      >
                        {dropdownItems.map((option) => (
                          <Link
                            key={`${option.href}-${option.label}`}
                            href={option.href}
                            role="menuitem"
                            onClick={() => setOpenIndex(null)}
                            className={`flex w-full items-center justify-between gap-2 rounded-[var(--brand-border-radius-xs)] px-3 py-1.5 text-left text-xs transition-colors sm:text-[13px] ${uiSurfaces.focusRing} ${
                              option.active
                                ? `bg-[var(--brand-color-primary-bg)] font-medium ${uiSurfaces.textInteractiveActive}`
                                : `${uiSurfaces.text} hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover}`
                            }`}
                          >
                            <span className="truncate">{option.label}</span>
                            {option.active ? (
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]"
                              />
                            ) : null}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : item.href && !isLast ? (
                <Link
                  href={item.href}
                  className={`rounded-[var(--brand-border-radius-xs)] px-0.5 transition-colors ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                >
                  {displayLabel}
                </Link>
              ) : (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  title={item.label}
                  className={`min-w-0 truncate ${isLast ? `font-medium ${uiSurfaces.titleText}` : ''}`}
                >
                  {displayLabel}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
