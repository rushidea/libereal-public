'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Menu } from 'lucide-react';
import BottomPopup from './BottomPopup';
import {
  mobileSiteNavigation,
  type SiteNavigationId,
  type SiteNavigationLink,
} from '@/data/site-navigation';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { EdgeFade } from '@/components/ui';

function isExternalHref(href?: string): boolean {
  return Boolean(href && (href.startsWith('http://') || href.startsWith('https://')));
}

type MobileSiteMenuProps = {
  isOpen: boolean;
  onClose: () => void;
  onQuickOrder: () => void;
};

type MobileNavigationLinkProps = {
  link: SiteNavigationLink;
  depth?: number;
  directLinksWithChildren?: boolean;
  expandedLinkIds: Set<string>;
  onToggle: (id: string) => void;
  onClose: () => void;
  onQuickOrder: () => void;
};

function MobileNavigationLink({
  link,
  depth = 0,
  directLinksWithChildren = false,
  expandedLinkIds,
  onToggle,
  onClose,
  onQuickOrder,
}: MobileNavigationLinkProps) {
  const hasChildren = Boolean(link.children?.length);
  const expanded = expandedLinkIds.has(link.id);
  const linkTextClassName = `min-w-0 flex-1 min-h-[44px] py-2.5 text-left text-[length:var(--type-body)] ${depth > 0 ? uiSurfaces.textSecondary : 'text-[var(--brand-color-header-nav)]'} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;
  const toggleLabel = `${expanded ? '收起' : '展开'}${link.label}`;

  return (
    <li>
      <div className="flex min-h-11 items-center border-b border-[var(--brand-color-border-secondary)]">
        {link.action === 'quick-order' ? (
          <button
            type="button"
            onClick={() => { onQuickOrder(); onClose(); }}
            className={`min-w-0 flex-1 min-h-[44px] py-2.5 text-left text-[length:var(--type-body)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            {link.label}
          </button>
        ) : hasChildren && (!directLinksWithChildren || !link.href) ? (
          <button
            type="button"
            onClick={() => onToggle(link.id)}
            aria-expanded={expanded}
            aria-controls={`mobile-submenu-${link.id}`}
            className={linkTextClassName}
          >
            {link.label}
          </button>
        ) : link.href ? (
          isExternalHref(link.href) ? (
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className={`flex items-center justify-between gap-2 ${linkTextClassName}`}
            >
              <span>{link.label}</span>
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-60" />
            </a>
          ) : (
            <Link
              href={link.href}
              onClick={onClose}
              className={linkTextClassName}
            >
              {link.label}
            </Link>
          )
        ) : (
          <span className={`min-w-0 flex-1 min-h-[44px] py-2.5 text-left text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>{link.label}</span>
        )}
        {hasChildren && (
          link.href && !directLinksWithChildren ? (
            <Link
              href={link.href}
              onClick={onClose}
              aria-label={`前往${link.label}`}
              className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => onToggle(link.id)}
              aria-expanded={expanded}
              aria-label={toggleLabel}
              aria-controls={expanded ? `mobile-submenu-${link.id}` : undefined}
              className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
            >
              <ChevronRight className={`h-4 w-4 transition-transform ${expanded ? 'rotate-90' : ''}`} />
            </button>
          )
        )}
      </div>
      {expanded && hasChildren && (
        <ul id={`mobile-submenu-${link.id}`} className="ml-3 border-l border-[var(--brand-color-border)] pl-3">
          {link.children?.map((child) => (
            <MobileNavigationLink
              key={child.id}
              link={child}
              depth={depth + 1}
              directLinksWithChildren={directLinksWithChildren}
              expandedLinkIds={expandedLinkIds}
              onToggle={onToggle}
              onClose={onClose}
              onQuickOrder={onQuickOrder}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function MobileSiteMenu({ isOpen, onClose, onQuickOrder }: MobileSiteMenuProps) {
  const [activeNavId, setActiveNavId] = useState<SiteNavigationId | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [expandedLinkIds, setExpandedLinkIds] = useState<Set<string>>(new Set());
  const activeNavigation = mobileSiteNavigation.find((item) => item.id === activeNavId) ?? null;
  const isProductNavigation = activeNavigation?.id === 'products';
  const activeGroup = activeNavigation?.groups.find((group) => group.id === activeGroupId)
    ?? (isProductNavigation ? undefined : activeNavigation?.groups[0]);

  const closeMenu = () => {
    setActiveNavId(null);
    setActiveGroupId(null);
    setExpandedLinkIds(new Set());
    onClose();
  };

  const selectNavigation = (id: SiteNavigationId) => {
    const navigation = mobileSiteNavigation.find((item) => item.id === id);
    setActiveNavId(id);
    setActiveGroupId(id === 'products' ? null : navigation?.groups[0]?.id ?? null);
    setExpandedLinkIds(new Set());
  };

  const toggleLink = (id: string) => {
    setExpandedLinkIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <BottomPopup isOpen={isOpen} onClose={closeMenu} placement="top-left" label="站点导航">
      <div id="mobile-site-menu">
        <div className={`flex min-h-[68px] items-center gap-2 border-b py-3 pl-4 pr-16 ${uiSurfaces.border}`}>
          {activeNavigation ? (
            <button
              type="button"
              onClick={() => { setActiveNavId(null); setActiveGroupId(null); setExpandedLinkIds(new Set()); }}
              className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
              aria-label="返回一级栏目"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : (
            <Menu className={`h-5 w-5 ${uiSurfaces.textInteractive}`} />
          )}
          <div className="min-w-0 flex-1">
            {activeNavigation ? (
              <Link href={activeNavigation.href} onClick={closeMenu} className={`flex min-h-[44px] items-center text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}>
                {activeNavigation.label}
              </Link>
            ) : (
              <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>站点导航</p>
            )}
          </div>
        </div>

        {!activeNavigation ? (
          <nav className="max-h-[70vh] overflow-y-auto px-4 py-2" aria-label="移动端站点导航">
            {mobileSiteNavigation.map((item) => (
              <div key={item.id} className="flex min-h-[48px] items-center border-b border-[var(--brand-color-border-secondary)]">
                <button
                  type="button"
                  onClick={() => selectNavigation(item.id)}
                  className={`min-w-0 flex-1 min-h-[44px] py-2 text-left text-[length:var(--type-body)] font-medium text-[var(--brand-color-header-nav)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                >
                  {item.label}
                </button>
                <Link
                  href={item.href}
                  onClick={closeMenu}
                  aria-label={`前往${item.label}`}
                  className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
                >
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            ))}
          </nav>
        ) : (
          <div className="max-h-[70vh] overflow-y-auto px-4 py-3">
            {isProductNavigation ? (
              <nav className={`mb-3 divide-y border-b ${uiSurfaces.border}`} aria-label="产品中心分组">
                {activeNavigation.groups.map((group) => {
                  const groupLink = activeNavigation.footerLinks.find((link) => link.id === group.id);
                  const selected = activeGroup?.id === group.id;
                  return (
                    <div key={group.id} className={`flex items-center gap-6 ${uiSurfaces.border}`}>
                      {groupLink?.href && (
                        <Link
                          href={groupLink.href}
                          onClick={closeMenu}
                          className={`flex min-h-11 flex-1 items-center px-3.5 py-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                        >
                          {group.label}
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => { setActiveGroupId(selected ? null : group.id); setExpandedLinkIds(new Set()); }}
                        aria-expanded={selected}
                        aria-controls="mobile-product-group"
                        aria-label={`${selected ? '收起' : '展开'}${group.label}`}
                        className={`ml-auto flex size-11 shrink-0 items-center justify-center ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
                      >
                        <ChevronRight aria-hidden="true" className={`size-4 motion-safe:transition-transform ${selected ? 'rotate-90' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </nav>
            ) : activeNavigation.groups.length > 1 ? (
              <EdgeFade className="mb-3">
                <div className="flex gap-2 overflow-x-auto pb-1" aria-label={`${activeNavigation.label}分组`}>
                  {activeNavigation.groups.map((group) => (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => { setActiveGroupId(group.id); setExpandedLinkIds(new Set()); }}
                      aria-pressed={activeGroup?.id === group.id}
                      className={`shrink-0 min-h-[44px] border-b-2 px-1 py-2 text-[length:var(--type-button)] ${activeGroup?.id === group.id ? `border-[var(--brand-color-primary)] font-medium ${uiSurfaces.textInteractive}` : `border-transparent ${uiSurfaces.textSecondary}`} ${uiSurfaces.focusRing}`}
                    >
                      {group.label}
                    </button>
                  ))}
                </div>
              </EdgeFade>
            ) : null}
            <div id={isProductNavigation ? 'mobile-product-group' : undefined}>
              {activeGroup && (
                <section aria-labelledby={`mobile-${activeGroup.id}`}>
                  <h3 id={`mobile-${activeGroup.id}`} className={`mb-1 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                    {activeGroup.label}
                  </h3>
                  <ul>
                    {activeGroup.links.map((link) => (
                      <MobileNavigationLink
                        key={link.id}
                        link={link}
                        directLinksWithChildren={activeGroup.id === 'product-promotions'}
                        expandedLinkIds={expandedLinkIds}
                        onToggle={toggleLink}
                        onClose={closeMenu}
                        onQuickOrder={onQuickOrder}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        )}
      </div>
    </BottomPopup>
  );
}
