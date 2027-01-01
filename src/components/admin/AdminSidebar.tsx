'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard, Receipt, MessageSquare,
  Users, Coins, Tag, Home, ClipboardList, Zap, Package, BookOpen, MoreHorizontal, Scale,
  Warehouse, BadgePercent, ShieldCheck, ListTodo, Megaphone, Newspaper, Building2,
  SlidersHorizontal, Ticket, Fingerprint, ChevronDown, ChevronRight, PanelLeftClose, PanelLeftOpen, Mail,
} from 'lucide-react';
import BottomPopup from '@/components/mobile/BottomPopup';
import { useAdminAccess } from '@/components/admin/workbench/AdminAccessContext';
import { workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import { ADMIN_TODO_REFRESH_EVENT } from '@/lib/admin-inquiry-todo';

interface NavItem {
  href: string;
  matchPaths?: readonly string[];
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  permission: AdminPermissionKey;
  alternativePermission?: AdminPermissionKey;
  alternativePermissions?: readonly AdminPermissionKey[];
}

interface NavSection {
  id: string;
  title?: string;
  defaultCollapsed?: boolean;
  items: NavItem[];
}

interface TodoCounts {
  orders: number;
  inquiries: number;
  users: number;
  community: number;
  organizations: number;
}

const ADMIN_SIDEBAR_SECTIONS_KEY = 'admin-sidebar-sections';
const ADMIN_SIDEBAR_SECTIONS_EVENT = 'admin-sidebar-sections-change';

const NAV_SECTIONS: NavSection[] = [
  {
    id: 'overview',
    items: [
      { href: '/admin', label: '管理概览', icon: LayoutDashboard, exact: true, permission: 'admin.access' },
    ],
  },
  {
    id: 'commerce',
    title: '交易与履约',
    items: [
      { href: '/admin/orders', label: '活跃订单', icon: ClipboardList, exact: true, permission: 'orders.read' },
      { href: '/admin/inquiries', label: '询价管理', icon: MessageSquare, permission: 'inquiries.read' },
      { href: '/admin/purchases', label: '供应商采购', icon: Package, permission: 'purchases.read' },
      { href: '/admin/suppliers', label: '供应链管理', icon: Building2, permission: 'purchases.read', alternativePermissions: ['pricing.read', 'finance.read', 'inquiries.read'] },
      { href: '/admin/finance', label: '票款与对账', icon: Receipt, permission: 'finance.read' },
      { href: '/admin/after-sales', label: '订单售后', icon: Ticket, permission: 'orders.read', alternativePermissions: ['purchases.read', 'finance.read'] },
      { href: '/admin/orders/new', label: '代客下单', icon: Receipt, permission: 'orders.write' },
    ],
  },
  {
    id: 'customers',
    title: '客户与营销',
    items: [
      { href: '/admin/users', label: '用户列表', icon: Users, permission: 'customers.read' },
      { href: '/admin/organizations', label: '组织审核', icon: Building2, permission: 'organizations.read' },
      { href: '/admin/points', label: '积分管理', icon: Coins, permission: 'points.read' },
      { href: '/admin/discounts', label: '折扣模板', icon: Tag, exact: true, permission: 'pricing.read' },
      { href: '/admin/discounts/apply', label: '批量应用', icon: Zap, permission: 'pricing.write' },
      { href: '/admin/promotions', label: '促销活动', icon: BadgePercent, permission: 'pricing.read' },
      { href: '/admin/coupons', label: '优惠券', icon: Ticket, permission: 'pricing.read' },
    ],
  },
  {
    id: 'catalog',
    title: '商品与库存',
    items: [
      { href: '/admin/products', label: '商品库', icon: Package, permission: 'products.read' },
      { href: '/admin/pricing-adjustments', label: '集中调价', icon: SlidersHorizontal, permission: 'pricing.write' },
      { href: '/admin/inventory', label: '库存与批次', icon: Warehouse, permission: 'inventory.read' },
    ],
  },
  {
    id: 'system',
    title: '内容与系统',
    defaultCollapsed: true,
    items: [
      { href: '/admin/notifications', label: '消息管理', icon: Megaphone, permission: 'content.read' },
      {
        href: '/admin/business-letters',
        matchPaths: ['/admin/mail-logs'],
        label: '邮件中心',
        icon: Mail,
        permission: 'inquiries.read',
        alternativePermissions: ['content.read', 'audit.read'],
      },
      { href: '/admin/wechat-articles', label: '服务号文章', icon: Newspaper, permission: 'content.read' },
      { href: '/admin/legal', label: '文书管理', icon: Scale, permission: 'content.read' },
      { href: '/admin/community', label: '社区共创', icon: BookOpen, permission: 'content.read' },
      { href: '/admin/tasks', label: '待办与系统队列', icon: ListTodo, permission: 'tasks.read' },
      { href: '/admin/price-trace', label: '价格溯源', icon: Fingerprint, permission: 'audit.read' },
      { href: '/admin/access', label: '权限与审计', icon: ShieldCheck, permission: 'audit.read', alternativePermission: 'roles.manage' },
    ],
  },
];

const DEFAULT_COLLAPSED_SECTIONS: Record<string, boolean> = Object.fromEntries(
  NAV_SECTIONS.filter((section) => section.defaultCollapsed).map((section) => [section.id, true]),
);

let collapsedSectionsState: Record<string, boolean> | null = null;

function subscribeCollapsedSections(onStoreChange: () => void) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === ADMIN_SIDEBAR_SECTIONS_KEY || event.key === null) {
      collapsedSectionsState = null;
      onStoreChange();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(ADMIN_SIDEBAR_SECTIONS_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(ADMIN_SIDEBAR_SECTIONS_EVENT, onStoreChange);
  };
}

function readInitialCollapsedSections(): Record<string, boolean> {
  try {
    const raw = typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function'
      ? localStorage.getItem(ADMIN_SIDEBAR_SECTIONS_KEY)
      : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...DEFAULT_COLLAPSED_SECTIONS, ...(parsed as Record<string, boolean>) };
      }
    }
  } catch {
    // ignore invalid storage payload
  }
  return DEFAULT_COLLAPSED_SECTIONS;
}

function setCollapsedSectionsSnapshot(next: Record<string, boolean>) {
  collapsedSectionsState = next;
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(ADMIN_SIDEBAR_SECTIONS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ADMIN_SIDEBAR_SECTIONS_EVENT));
  }
}

function getCollapsedSectionsSnapshot(): Record<string, boolean> {
  if (typeof window === 'undefined') return DEFAULT_COLLAPSED_SECTIONS;
  if (collapsedSectionsState === null) {
    collapsedSectionsState = readInitialCollapsedSections();
  }
  return collapsedSectionsState;
}

function isActive(pathname: string, item: NavItem): boolean {
  // href 带 query（如 /admin/orders?view=receivable）时，用 query 前的路径匹配
  const paths = [item.href, ...(item.matchPaths ?? [])];
  return paths.some((rawPath) => {
    const hrefPath = rawPath.split('?')[0];
    if (item.exact) return pathname === hrefPath;
    return pathname === hrefPath || pathname.startsWith(hrefPath + '/');
  });
}

function TodoBadge({ count, compact = false, testId }: { count: number; compact?: boolean; testId?: string }) {
  if (count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center justify-center rounded-full bg-red-500 font-medium leading-none text-white tabular-nums ${
        compact ? 'min-w-4 h-4 px-1 text-[10px]' : 'min-w-5 h-5 px-1.5 text-[11px]'
      }`}
    >
      {label}
    </span>
  );
}

type AdminSidebarProps = {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
};

export default function AdminSidebar({ collapsed = false, onToggleCollapse }: AdminSidebarProps) {
  const pathname = usePathname();
  const { ok: accessOk, permissionList } = useAdminAccess();
  const [showMore, setShowMore] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const collapsedSections = useSyncExternalStore(
    subscribeCollapsedSections,
    getCollapsedSectionsSnapshot,
    () => DEFAULT_COLLAPSED_SECTIONS,
  );
  const [todoCounts, setTodoCounts] = useState<TodoCounts>({ orders: 0, inquiries: 0, users: 0, community: 0, organizations: 0 });
  const permissions = accessOk ? permissionList : null;

  const toggleSection = (sectionId: string) => {
    const current = getCollapsedSectionsSnapshot();
    const next = { ...current, [sectionId]: !current[sectionId] };
    setCollapsedSectionsSnapshot(next);
  };

  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => (permissions
      ? permissions.includes(item.permission)
        || Boolean(item.alternativePermission && permissions.includes(item.alternativePermission))
        || Boolean(item.alternativePermissions?.some((alt) => permissions.includes(alt)))
      : item.permission === 'admin.access')),
  })).filter((section) => section.items.length > 0);
  const mobileItems = visibleSections.flatMap(section => section.items);
  const preferredMobileHrefs = ['/admin', '/admin/orders', '/admin/inquiries', '/admin/users'];
  const primaryMobileItems = preferredMobileHrefs.map((href) => mobileItems.find((item) => item.href === href)).filter((item): item is NavItem => Boolean(item)).slice(0, 4);
  const primaryHrefs = new Set(primaryMobileItems.map(item => item.href));
  const moreItems = mobileItems.filter(item => !primaryHrefs.has(item.href));
  const moreActive = moreItems.some(item => isActive(pathname, item));
  const badgeByHref = useMemo<Record<string, number>>(() => ({
    '/admin/orders': todoCounts.orders,
    '/admin/inquiries': todoCounts.inquiries,
    '/admin/users': todoCounts.users,
    '/admin/community': todoCounts.community,
    '/admin/organizations': todoCounts.organizations,
  }), [todoCounts]);
  const moreTodoTotal = moreItems.reduce((sum, item) => sum + (badgeByHref[item.href] || 0), 0);

  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 80;
      if (delta > 6 && y > 100 && !nearBottom) {
        setNavHidden(true);
      } else if (delta < -6 || y <= 100 || nearBottom) {
        setNavHidden(false);
      }
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function fetchTodos() {
      try {
        const res = await fetch('/api/admin/analytics', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const todo = data?.todo;
        if (!todo) return;
        setTodoCounts({
          orders: todo.orders ?? 0,
          inquiries: todo.inquiries ?? 0,
          users: todo.users ?? 0,
          community: todo.community ?? 0,
          organizations: todo.organizations ?? 0,
        });
      } catch {
        if (!cancelled) setTodoCounts({ orders: 0, inquiries: 0, users: 0, community: 0, organizations: 0 });
      }
    }

    function onTodoRefresh(event: Event) {
      const delta = (event as CustomEvent<{ inquiriesDelta?: number }>).detail?.inquiriesDelta;
      if (typeof delta === 'number' && delta !== 0) {
        setTodoCounts((current) => ({
          ...current,
          inquiries: Math.max(0, current.inquiries + delta),
        }));
      }
      void fetchTodos();
    }

    fetchTodos();
    const timer = window.setInterval(fetchTodos, 60_000);
    window.addEventListener(ADMIN_TODO_REFRESH_EVENT, onTodoRefresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(ADMIN_TODO_REFRESH_EVENT, onTodoRefresh);
    };
  }, []);

  return (
    <>
      <aside className={`hidden flex-shrink-0 lg:block ${collapsed ? 'w-14' : 'w-56'}`}>
        <nav
          aria-label="后台导航"
          className={`${uiSurfaces.panelStrong} sticky top-[calc(var(--site-header-height)+var(--site-header-gap)+0.5rem)] max-h-[calc(100dvh-var(--site-header-height)-var(--site-header-gap)-1rem)] overflow-y-auto overscroll-contain space-y-2 p-2.5`}
        >
          {onToggleCollapse && (
            <div className={`flex items-center border-b border-[var(--surface-border)] pb-2 ${collapsed ? 'justify-center' : 'justify-between px-1.5'}`}>
              {!collapsed && (
                <span className={`text-xs font-medium tracking-wide ${uiSurfaces.textSecondary}`}>
                  管理后台
                </span>
              )}
              <button
                type="button"
                onClick={onToggleCollapse}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-[var(--brand-border-radius)] ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing} transition-colors`}
                title={collapsed ? '展开左侧栏' : '收起左侧栏'}
                aria-label={collapsed ? '展开左侧栏' : '收起左侧栏'}
              >
                {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              </button>
            </div>
          )}

          {visibleSections.map((section) => {
            const hasActiveItem = section.items.some((item) => isActive(pathname, item));
            const sectionExpanded = !section.title || collapsed || hasActiveItem || !collapsedSections[section.id];
            const sectionTodoTotal = section.items.reduce((sum, item) => sum + (badgeByHref[item.href] || 0), 0);
            return (
              <div key={section.id} className={section.title && !collapsed ? 'pt-0.5' : undefined}>
                {section.title && !collapsed && (
                  <button
                    type="button"
                    aria-expanded={sectionExpanded}
                    onClick={() => toggleSection(section.id)}
                    className={`mb-0.5 flex w-full items-center justify-between rounded-[var(--brand-border-radius-sm)] px-2 py-1 text-left text-[11px] font-medium tracking-wide ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing} transition-colors`}
                  >
                    <span className="truncate">{section.title}</span>
                    <span className="flex items-center gap-1.5">
                      {!sectionExpanded && sectionTodoTotal > 0 && (
                        <TodoBadge count={sectionTodoTotal} compact />
                      )}
                      {sectionExpanded
                        ? <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                        : <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />}
                    </span>
                  </button>
                )}
                {sectionExpanded && (
                  <div className="space-y-0.5">
                    {section.items.map(item => {
                      const active = isActive(pathname, item);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          title={collapsed ? item.label : undefined}
                          className={`relative flex items-center rounded-[var(--brand-border-radius)] text-[13px] font-medium transition-colors ${uiSurfaces.focusRing} ${
                            active
                              ? `${workbenchSelected} shadow-none before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-[var(--brand-color-primary)]`
                              : `${uiSurfaces.text} hover:bg-[var(--surface-hover)]`
                          } ${collapsed ? 'justify-center px-2 py-2' : 'gap-2 px-2.5 py-1.5'}`}
                        >
                          <Icon className={`h-4 w-4 flex-shrink-0 ${active ? uiSurfaces.textInteractive : uiSurfaces.mutedText}`} />
                          {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                          {collapsed ? (
                            <span className="absolute translate-x-3 -translate-y-2.5">
                              <TodoBadge count={badgeByHref[item.href] || 0} compact testId={item.href === '/admin/inquiries' ? 'admin-nav-badge-inquiries' : undefined} />
                            </span>
                          ) : (
                            <TodoBadge count={badgeByHref[item.href] || 0} compact testId={item.href === '/admin/inquiries' ? 'admin-nav-badge-inquiries' : undefined} />
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          <div className="border-t border-[var(--surface-border)] pt-2">
            <Link
              href="/account"
              title={collapsed ? '返回我的账户' : undefined}
              className={`flex items-center rounded-[var(--brand-border-radius)] text-[13px] font-medium ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing} ${
                collapsed ? 'justify-center px-2 py-2' : 'gap-2 px-2.5 py-1.5'
              }`}
            >
              <Home className={`h-4 w-4 ${uiSurfaces.mutedText}`} />
              {!collapsed && '返回我的账户'}
            </Link>
          </div>
        </nav>
      </aside>

      <nav
        aria-label="移动端管理导航"
        aria-hidden={navHidden || undefined}
        data-hidden={navHidden ? 'true' : 'false'}
        className={`z-50 lg:hidden ${uiSurfaces.mobileNav}`}
      >
        <div className="flex w-full items-stretch gap-0.5">
          {primaryMobileItems.map(item => {
            const active = isActive(pathname, item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`min-w-0 flex-1 ${uiSurfaces.mobileNavItem} ${active ? uiSurfaces.mobileNavItemActive : ''}`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5 pointer-events-none" />
                  <span className="absolute -top-1.5 -right-2">
                    <TodoBadge count={badgeByHref[item.href] || 0} compact testId={item.href === '/admin/inquiries' ? 'admin-nav-badge-inquiries' : undefined} />
                  </span>
                </span>
                <span className="max-w-full truncate whitespace-nowrap text-xs font-medium">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setShowMore(true)}
            aria-expanded={showMore}
            aria-haspopup="dialog"
            className={`min-w-0 flex-1 ${uiSurfaces.mobileNavItem} ${moreActive || showMore ? uiSurfaces.mobileNavItemActive : ''}`}
          >
            <span className="relative">
              <MoreHorizontal className="h-5 w-5 pointer-events-none" />
              <span className="absolute -top-1.5 -right-2">
                <TodoBadge count={moreTodoTotal} compact />
              </span>
            </span>
            <span className="max-w-full truncate whitespace-nowrap text-xs font-medium">更多</span>
          </button>
        </div>
      </nav>

      <BottomPopup isOpen={showMore} onClose={() => setShowMore(false)}>
        <div className="max-h-[80dvh] overflow-y-auto px-4 pb-6">
          <div className="mb-3">
            <p className={`text-base font-medium ${uiSurfaces.titleText}`}>后台管理</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {moreItems.map(item => {
              const active = isActive(pathname, item);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setShowMore(false)}
                  className={`flex min-h-11 items-center gap-2.5 rounded-brand border px-3 py-3 text-sm font-medium transition-colors ${uiSurfaces.focusRing} ${
                    active
                      ? `${workbenchSelected} border-[var(--focus-ring)] shadow-none`
                      : `${uiSurfaces.panel} ${uiSurfaces.text} active:bg-[var(--surface-hover)]`
                  }`}
                >
                  <Icon className={`h-4 w-4 flex-shrink-0 ${active ? uiSurfaces.textInteractive : uiSurfaces.mutedText}`} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <TodoBadge count={badgeByHref[item.href] || 0} testId={item.href === '/admin/inquiries' ? 'admin-nav-badge-inquiries' : undefined} />
                </Link>
              );
            })}
            <Link
              href="/account"
              onClick={() => setShowMore(false)}
              className={`flex min-h-11 items-center gap-2.5 rounded-brand border px-3 py-3 text-sm font-medium ${uiSurfaces.panel} ${uiSurfaces.text} active:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
            >
              <Home className={`h-4 w-4 ${uiSurfaces.mutedText}`} />
              <span>返回账户</span>
            </Link>
          </div>
        </div>
      </BottomPopup>
    </>
  );
}
