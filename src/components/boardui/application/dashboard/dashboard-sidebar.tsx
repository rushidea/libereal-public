/* Adapted from BoardUI components/application/dashboard/dashboard-sidebar.tsx.
 * MIT · Copyright (c) 2026 Mertcan Dundar Esmergul.
 * Keeps floating sidebar geometry, nav recipes, collapse and search. Libereal
 * supplies the real identity and navigation; no starter accounts or actions. */
'use client';

import { useState, type ComponentType } from 'react';
import { RiArrowRightUpLine, RiSideBarFill, RiCloseLine, RiSearchLine } from '@remixicon/react';
import { Avatar } from '../../base/avatar/avatar';
import { SearchField } from '../../base/search-field/search-field';
import { ScrollFade, useScrollFade } from '../../foundations/scroll-fade/scroll-fade';
import { cx } from '../../utils/cx';

type Icon = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
export type DashboardNavItem = { key: string; label: string; icon: Icon };
export type BusinessNavItem = { label: string; href: string; icon: Icon };

export function DashboardSidebar({ items, links, selected, onSelect, operatorName, mobile = false, onClose }: {
  items: readonly DashboardNavItem[];
  links: BusinessNavItem[];
  selected: string;
  onSelect: (key: string) => void;
  operatorName: string;
  mobile?: boolean;
  onClose?: () => void;
}) {
  const [collapsedState, setCollapsed] = useState(false);
  const [query, setQuery] = useState('');
  const fade = useScrollFade();
  const collapsed = !mobile && collapsedState;
  const matches = (label: string) => label.toLowerCase().includes(query.trim().toLowerCase());
  const visibleItems = items.filter((item) => matches(item.label));
  const visibleLinks = links.filter((item) => matches(item.label));
  const labelClass = cx('min-w-0 overflow-hidden text-body-medium whitespace-nowrap transition-[max-width,opacity] duration-300', collapsed ? 'max-w-0 opacity-0' : 'max-w-[190px] opacity-100');
  return <aside aria-label="工作区侧栏" className={cx(
    'flex h-full shrink-0 flex-col justify-between overflow-hidden transition-[width] duration-300 ease-in-out',
    mobile ? 'w-full bg-background-secondary-default p-3' : 'rounded-3xl border border-border-button-white bg-background-secondary-default shadow-sidebar',
    !mobile && (collapsed ? 'w-[60px] px-[11px] py-3' : 'w-[260px] p-3'),
  )}>
    <div className="relative min-h-0 flex-1"><div onScroll={fade.onScroll} className="-m-2 flex h-full min-h-0 w-[calc(100%+16px)] flex-col gap-5 overflow-y-auto p-2 [scrollbar-width:thin]">
      <div className={cx('flex w-full', collapsed ? 'flex-col-reverse items-start gap-3' : 'items-center justify-between gap-2')}>
        <div className="flex min-w-0 items-center gap-2.5 px-0.5 py-1">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-2lg bg-text-primary text-headline-semibold text-background-full">L</span>
          <div className={labelClass}><p className="text-headline-semibold text-text-primary">Libereal</p><p className="text-caption-1-regular text-text-tertiary">业务工作区</p></div>
        </div>
        <button type="button" aria-label={mobile ? '关闭工作区导航' : collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!collapsed}
          onClick={() => { if (mobile) onClose?.(); else { setCollapsed(!collapsed); setQuery(''); } }}
          className={cx('flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground-icon-secondary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring', collapsed && 'w-9')}>
          {mobile ? <RiCloseLine className="size-5" aria-hidden /> : <RiSideBarFill className="size-5" aria-hidden />}
        </button>
      </div>
      {collapsed ? <button type="button" aria-label="搜索工作区导航" onClick={() => setCollapsed(false)}
        className="flex size-9 items-center justify-center rounded-full bg-background-tertiary-default text-foreground-icon-secondary"><RiSearchLine className="size-5" aria-hidden /></button>
        : <SearchField aria-label="搜索工作区导航" placeholder="搜索工作区…" clearLabel="清除导航搜索" value={query} onChange={setQuery} />}
      <nav aria-label="Harness 工作台导航" className="flex flex-col gap-1">
        {!collapsed && <p className="px-2 pb-1 text-caption-1-medium text-text-tertiary">工作台</p>}
        {visibleItems.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-label={label}
          aria-current={selected === key ? 'page' : undefined} title={collapsed ? label : undefined}
          onClick={() => { onSelect(key); onClose?.(); }}
          className={cx('flex cursor-pointer items-center gap-2 overflow-hidden rounded-2lg p-2 text-start outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-border-focus-ring',
            collapsed ? 'w-9' : 'w-full', selected === key ? 'bg-linear-to-b from-accent-500 to-accent-600 text-white shadow-nav-selected' : 'text-text-secondary hover:bg-background-secondary-hover')}>
          <Icon className="size-5 shrink-0" aria-hidden /><span className={labelClass}>{label}</span>
        </button>)}
        {visibleItems.length === 0 && !collapsed && <p className="px-2 py-2 text-body-regular text-text-tertiary">没有匹配的工作台</p>}
      </nav>
      {visibleLinks.length > 0 && <nav aria-label="原业务工作区" className="flex flex-col gap-1">
        {!collapsed && <p className="px-2 pb-1 text-caption-1-medium text-text-tertiary">业务入口</p>}
        {visibleLinks.map(({ href, label, icon: Icon }) => <a key={href} href={href} title={collapsed ? label : undefined} aria-label={label}
          className={cx('flex items-center gap-2 overflow-hidden rounded-2lg p-2 text-text-secondary outline-none transition-colors duration-150 hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring', collapsed ? 'w-9' : 'w-full')}>
          <Icon className="size-5 shrink-0" aria-hidden /><span className={cx(labelClass, 'flex-1')}>{label}</span>{!collapsed && <RiArrowRightUpLine className="size-4 text-foreground-icon-secondary" aria-hidden />}
        </a>)}
      </nav>}
    </div><ScrollFade progress={fade.progress} surfaceClassName="from-background-secondary-default" /></div>
    <div className="mt-6 flex min-w-0 items-center gap-2.5 border-t border-separator-border pt-3">
      <Avatar size="md" initials={operatorName.slice(0, 1)} color="neutral" aria-label={operatorName} />
      <div className={labelClass}><p className="truncate text-body-medium text-text-primary">{operatorName}</p><p className="text-caption-1-regular text-text-tertiary">当前登录账户</p></div>
    </div>
  </aside>;
}
