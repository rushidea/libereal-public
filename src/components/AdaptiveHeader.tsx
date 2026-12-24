'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Bell, Menu, Plus, Search, X, User, ChevronDown, LogOut, Package, Sun, Moon, Sunset, Shield } from 'lucide-react';
import { useSession, signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useTheme } from './ThemeProvider';
import CartPopover from './CartPopover';
import QuickOrderModal from './QuickOrderModal';
import HeaderSearchField from './HeaderSearchField';
import UserAvatar from './UserAvatar';
import DesktopSiteNavigation, { useNavigationHoverIntent } from './DesktopSiteNavigation';
import MobileSiteMenu from './mobile/MobileSiteMenu';
import type { SiteNavigationId } from '@/data/site-navigation';
import { formatBadgeCount } from '@/lib/design-vocabulary';
import { EmptyState } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { useCustomerNotifications } from '@/context/CustomerNotificationsContext';
import { InquiryIdText } from '@/components/InquiryIdDisplay';

const headerMutedText = 'text-[var(--brand-color-text-secondary)] dark:text-[var(--brand-color-header-nav)]';
const headerPrimaryText = 'text-[var(--brand-color-text)] dark:text-[var(--brand-color-header-nav)]';
const headerInteractiveText = 'text-[var(--brand-color-text-interactive)]';
const headerInteractiveHover = 'hover:text-[var(--brand-color-text-interactive-hover)]';
const headerIconText = `${headerMutedText} pointer-events-none`;
const headerInteractiveIcon = `${headerInteractiveText} pointer-events-none`;
const headerAction = `cursor-pointer select-none touch-manipulation rounded-[var(--brand-border-radius)] ${uiSurfaces.focusRing} active:bg-[var(--brand-color-bg-active)]`;
const popupSurface = `${uiSurfaces.panelStrong} rounded-[var(--brand-border-radius)] border-[var(--brand-color-border)]`;
const popupSection = 'border-[var(--brand-color-border-secondary)]';
const popupItem = `${uiSurfaces.focusRing} ${headerPrimaryText} hover:bg-[var(--brand-color-bg-hover)] ${headerInteractiveHover}`;
const notificationBadge = 'absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-[var(--brand-border-radius-pill)] bg-[var(--brand-color-error)] px-1 text-[length:var(--type-card-meta)] font-medium leading-none tabular-nums text-[var(--brand-color-text-on-primary)]';

interface AdaptiveHeaderProps {
  showNav?: boolean;
  onSearch?: (q: string) => void;
  searchQuery?: string;
  showQuickOrder?: boolean;
  onQuickOrderToggle?: () => void;
  isAdmin?: boolean;
}

export default function AdaptiveHeader({
  showNav = true,
  onSearch,
  searchQuery,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  showQuickOrder = false,
  onQuickOrderToggle,
  isAdmin = false,
}: AdaptiveHeaderProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const { theme, mounted, toggleTheme } = useTheme();
  const { unreadTotal: unreadCount, recentUnread: recentNotifs, bellPulse } = useCustomerNotifications();
  const bellClass = `${headerIconText}${bellPulse ? ' notification-bell-pulse' : ''}`;
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [showQuickOrderModal, setShowQuickOrderModal] = useState(false);
  const [mobileSearchExpanded, setMobileSearchExpanded] = useState(false);
  const [isMobileWidth, setIsMobileWidth] = useState(false);
  const syncedQuery = searchQuery ?? '';
  const [searchState, setSearchState] = useState({ synced: syncedQuery, draft: syncedQuery });
  const searchDraft = searchState.synced === syncedQuery ? searchState.draft : syncedQuery;
  const setSearchDraft = useCallback((next: string) => {
    setSearchState({ synced: syncedQuery, draft: next });
  }, [syncedQuery]);
  const [activeNavId, setActiveNavId] = useState<SiteNavigationId | null>(null);
  const [mobileSiteMenuOpen, setMobileSiteMenuOpen] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const { cancelHover, scheduleHover } = useNavigationHoverIntent();

  const changeActiveNav = useCallback((id: SiteNavigationId | null, hover = false) => {
    if (hover) {
      scheduleHover(() => setActiveNavId(id));
      return;
    }
    cancelHover();
    setActiveNavId(id);
  }, [cancelHover, scheduleHover]);

  useEffect(() => {
    if (!showNav) cancelHover();
  }, [cancelHover, showNav]);

  // 8/4：header 固定 + 滚动隐藏（仅移动端 <1024px，桌面端始终固定显示）
  // 向下滚动隐藏让内容延伸到顶部，向上滚动/回顶显示
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setHeaderScrolled(y > 8);
      if (window.innerWidth >= 1024) {
        setHeaderHidden(false);
        lastY = y;
        return;
      }
      const delta = y - lastY;
      if (delta > 6 && y > 120) {
        setHeaderHidden(true);
      } else if (delta < -6 || y <= 120) {
        setHeaderHidden(false);
      }
      lastY = y;
    };
    const initialScroll = window.requestAnimationFrame(onScroll);
    window.addEventListener('scroll', onScroll, { passive: true });
    const onResize = () => {
      if (window.innerWidth >= 1024) setHeaderHidden(false);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(initialScroll);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const handleSearch = onSearch ?? ((query: string) => {
    const trimmed = query.trim();
    router.push(trimmed ? `/products?q=${encodeURIComponent(trimmed)}` : '/products');
  });
  const submitSearch = () => handleSearch(searchDraft);

  useEffect(() => {
    const checkWidth = () => {
      const w = window.innerWidth;
      setIsMobileWidth(w < 768);
      if (w >= 768 && w < 1024) {
        setMobileSearchExpanded(true);
      }
    };
    checkWidth();
    window.addEventListener('resize', checkWidth);
    return () => window.removeEventListener('resize', checkWidth);
  }, []);
  const [role, setRole] = useState('customer');
  const userRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!session?.user) return;
    fetch('/api/auth/role')
      .then(r => r.json())
      .then(data => setRole(data.role ?? 'customer'))
      .catch(() => setRole('customer'));
  }, [session]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element) || !target.closest('[data-site-nav]')) {
        changeActiveNav(null);
      }
      if (showUserMenu && userRef.current && !userRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
      if (showNotifMenu && notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [changeActiveNav, showUserMenu, showNotifMenu]);

  useEffect(() => {
    if (mobileSearchExpanded && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [mobileSearchExpanded]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !(e.target instanceof Element && e.target.closest('[aria-modal="true"]'))) {
        changeActiveNav(null);
        setShowUserMenu(false);
        setShowNotifMenu(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [changeActiveNav]);

  const unreadBadge = formatBadgeCount(unreadCount);
  const name = session?.user?.name ?? session?.user?.email ?? '用户';
  const themeToggleLabel = !mounted
    ? '切换日夜间模式'
    : theme === 'light'
      ? '当前浅色模式，切换为深色模式'
      : theme === 'dark'
        ? '当前深色模式，切换为跟随系统'
        : '当前跟随系统，切换为浅色模式';
  const handleQuickOrderClick = () => {
    if (onQuickOrderToggle) {
      onQuickOrderToggle();
    } else {
      setShowQuickOrderModal(true);
    }
  };

  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;

    const syncHeight = () => {
      if (headerHidden) {
        // Keep --site-header-height steady so the spacer never jumps scrollY; only zero visible height.
        document.documentElement.style.setProperty('--site-header-visible-height', '0px');
        return;
      }
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) {
        document.documentElement.style.setProperty('--site-header-height', `${height}px`);
        document.documentElement.style.setProperty('--site-header-visible-height', `${height}px`);
      }
    };

    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    window.addEventListener('resize', syncHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [showNav, isMobileWidth, headerHidden]);

  return (
    <>
      <header
        ref={headerRef}
        data-fixed-header="true"
        data-scrolled={headerScrolled || undefined}
        data-header-hidden={headerHidden || undefined}
        className={`overflow-visible border-b border-[var(--brand-color-border)] ${headerHidden ? 'hidden' : 'block'}`}
      >
        <div className="mx-auto max-w-6xl px-2 sm:px-4">
          <div className="relative flex h-14 items-center gap-1 sm:gap-4">
            {isMobileWidth && (
              <button
                type="button"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setMobileSiteMenuOpen(true);
                }}
                className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                aria-label="打开站点导航"
                aria-expanded={mobileSiteMenuOpen}
                aria-controls={mobileSiteMenuOpen ? "mobile-site-menu" : undefined}
                aria-haspopup="dialog"
                data-mobile-site-menu-trigger
              >
                <Menu size={20} className={headerInteractiveIcon} />
              </button>
            )}
            <Link href="/" className="min-w-0 max-w-[38vw] shrink sm:max-w-none lg:shrink-0 flex items-center gap-2">
              <Image
                src="/libereal-wordmark.svg"
                alt="LIBEREAL"
                width={191}
                height={30}
                className={isAdmin
                  ? 'h-auto w-24 min-[360px]:w-[120px] object-contain sm:h-[30px] sm:w-auto'
                  : 'h-[22px] w-auto max-w-full object-contain sm:h-[30px]'}
                priority
                suppressHydrationWarning
              />
              {isAdmin && (
                <span className={`inline-flex shrink-0 items-center gap-0.5 px-1.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.badgeInfo}`}>
                  <Shield className="h-3 w-3" /> 管理
                </span>
              )}
            </Link>

            <div
              className={
                mobileSearchExpanded && isMobileWidth
                  ? 'absolute inset-x-0 top-1/2 z-[80] flex -translate-y-1/2 items-center gap-2 bg-[color-mix(in_srgb,var(--brand-color-bg-container)_95%,transparent)] py-1 backdrop-blur dark:bg-[color-mix(in_srgb,var(--brand-color-bg-elevated)_95%,transparent)]'
                  : 'min-w-0 flex-1 flex items-center justify-end gap-0 sm:gap-2 lg:hidden'
              }
            >
              {!mobileSearchExpanded ? (
                <>
                  <button
                    onClick={() => setMobileSearchExpanded(true)}
                    className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                  >
                    <Search size={20} className={headerInteractiveIcon} />
                  </button>
                  <button
                    onClick={toggleTheme}
                    className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                    aria-label={themeToggleLabel}
                    title={themeToggleLabel}
                  >
                    {!mounted ? (
                      <Sunset size={18} className={headerMutedText} />
                    ) : theme === 'light' ? (
                      <Sun size={18} className="text-[var(--brand-color-warning)]" />
                    ) : theme === 'dark' ? (
                      <Moon size={18} className={headerMutedText} />
                    ) : (
                      <Sunset size={18} className="text-[var(--brand-color-warning-text)]" />
                    )}
                  </button>
                  {!isAdmin && (
                    <button
                      onClick={handleQuickOrderClick}
                      className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} active:bg-[var(--brand-color-primary-bg)] -webkit-tap-highlight-transparent`}
                      aria-label="快速下单"
                    >
                      <Plus size={18} className={headerInteractiveIcon} />
                    </button>
                  )}
                  {!isAdmin && session?.user && (
                    <Link
                      href="/account/notifications"
                      className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                      aria-label="通知"
                    >
                      <Bell size={18} className={bellClass} />
                      {unreadBadge && (
                        <span className={notificationBadge}>
                          {unreadBadge}
                        </span>
                      )}
                    </Link>
                  )}
                </>
              ) : (
                <>
                  <HeaderSearchField
                    value={searchDraft}
                    onChange={setSearchDraft}
                    onSubmit={submitSearch}
                    onClear={() => {
                      if (syncedQuery) handleSearch('');
                    }}
                    onEscape={() => setMobileSearchExpanded(false)}
                    enableSuggestions
                    wrapperClassName={`relative ${isMobileWidth ? 'min-w-0 flex-1' : 'w-64 md:w-80'}`}
                    inputClassName={`w-full pl-10 ${searchDraft ? 'pr-10' : 'pr-4'} text-[length:var(--type-body)] ${uiSurfaces.input}`}
                    inputRef={searchInputRef}
                    showSearchIcon
                    autoFocus
                  />
                  {!isMobileWidth && !isAdmin && (
                    <button
                      onClick={handleQuickOrderClick}
                      className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} active:bg-[var(--brand-color-primary-bg)] -webkit-tap-highlight-transparent`}
                      aria-label="快速下单"
                    >
                      <Plus size={18} className={headerInteractiveIcon} />
                    </button>
                  )}
                  {!isMobileWidth && (
                    <button
                      onClick={toggleTheme}
                      className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                      aria-label={themeToggleLabel}
                      title={themeToggleLabel}
                    >
                      {!mounted ? (
                        <Sunset size={18} className={headerMutedText} />
                      ) : theme === 'light' ? (
                        <Sun size={18} className="text-[var(--brand-color-warning)]" />
                      ) : theme === 'dark' ? (
                        <Moon size={18} className={headerMutedText} />
                      ) : (
                        <Sunset size={18} className="text-[var(--brand-color-warning-text)]" />
                      )}
                    </button>
                  )}
                  {!isMobileWidth && !isAdmin && session?.user && (
                    <Link
                      href="/account/notifications"
                      className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                      aria-label="通知"
                    >
                      <Bell size={18} className={bellClass} />
                      {unreadBadge && (
                        <span className={notificationBadge}>
                          {unreadBadge}
                        </span>
                      )}
                    </Link>
                  )}
                  <button
                    type="button"
                    aria-label="关闭搜索"
                    onClick={() => setMobileSearchExpanded(false)}
                    className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${headerAction} -webkit-tap-highlight-transparent`}
                  >
                    <X size={20} className={headerIconText} />
                  </button>
                </>
              )}
            </div>

            <div className="hidden lg:flex flex-1 justify-center px-4">
              <HeaderSearchField
                value={searchDraft}
                onChange={setSearchDraft}
                onSubmit={submitSearch}
                onClear={() => {
                  if (syncedQuery) handleSearch('');
                }}
                enableSuggestions
                wrapperClassName="relative w-full max-w-md"
                inputClassName={`w-full h-9 pl-4 ${searchDraft ? 'pr-10' : 'pr-4'} text-[length:var(--type-body)] ${uiSurfaces.inputCompact}`}
              />
            </div>

            <div className="hidden lg:flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={themeToggleLabel}
                title={themeToggleLabel}
                className={`flex h-9 w-9 items-center justify-center rounded-[var(--brand-border-radius)] transition-colors hover:bg-[var(--brand-color-bg-hover)] ${headerAction}`}
              >
                {!mounted ? (
                  <Sunset size={18} className={headerMutedText} />
                ) : theme === 'light' ? (
                  <Sun size={18} className="text-[var(--brand-color-warning)]" />
                ) : theme === 'dark' ? (
                  <Moon size={18} className={headerMutedText} />
                ) : (
                  <Sunset size={18} className="text-[var(--brand-color-warning-text)]" />
                )}
              </button>

              {!isAdmin && session?.user && (
                <div className="relative" ref={notifRef}>
                  <button
                    onClick={() => setShowNotifMenu(v => !v)}
                    className={`relative rounded-[var(--brand-border-radius)] p-1.5 transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                    type="button"
                    aria-label="消息中心"
                    aria-expanded={showNotifMenu}
                    title="消息中心"
                  >
                    <Bell size={18} className={bellClass} />
                    {unreadBadge && (
                      <span className={notificationBadge}>
                        {unreadBadge}
                      </span>
                    )}
                  </button>

                  {showNotifMenu && (
                    <div data-header-popup className={`absolute right-0 top-full z-[100] mt-2 w-80 max-w-[calc(100dvw-32px)] origin-top-right overflow-hidden ${uiSurfaces.popoverEnter} ${popupSurface}`}>
                      <div data-header-popup-section className={`flex items-center justify-between border-b px-4 py-3 ${popupSection}`}>
                        <p className={`text-[length:var(--type-body)] font-medium ${headerPrimaryText}`}>未读消息</p>
                        <Link href="/account/notifications" onClick={() => setShowNotifMenu(false)} className={`text-[length:var(--type-meta)] font-medium ${headerInteractiveText} ${headerInteractiveHover} ${uiSurfaces.focusRing}`}>
                          查看全部
                        </Link>
                      </div>
                      {recentNotifs.length === 0 ? (
                        <div data-header-popup-body><EmptyState title="暂无未读消息" icon={<Bell size={18} />} className="px-4" /></div>
                      ) : (
                        <div data-header-popup-body className="py-1 max-h-80 overflow-y-auto">
                          {recentNotifs.map((n) => (
                            <Link
                              key={n.id}
                              href={n.linkUrl || '/account/notifications'}
                              onClick={() => setShowNotifMenu(false)}
                              className={`flex items-start gap-3 border-b px-4 py-3 transition-colors last:border-0 ${popupSection} ${popupItem}`}
                            >
                              <div className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-[var(--brand-border-radius-pill)] bg-[var(--brand-color-error)]" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[length:var(--type-body)] font-medium">{n.title}</p>
                                <InquiryIdText text={n.content} className={`mt-0.5 block text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`} />
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {session?.user ? (
                <div className="relative" ref={userRef}>
                  <button
                    type="button"
                    aria-expanded={showUserMenu}
                    onClick={() => { setShowUserMenu(v => !v); setShowNotifMenu(false); }}
                    className={`flex h-9 items-center gap-2 rounded-[var(--brand-border-radius)] px-2 transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                  >
                    <UserAvatar src={session.user.image} name={name} />
                    <span className={`max-w-[120px] truncate text-[length:var(--type-body)] font-medium ${headerPrimaryText}`}>
                      {name}
                    </span>
                    <ChevronDown className={`h-4 w-4 ${headerMutedText}`} />
                  </button>

                  {showUserMenu && (
                    <div data-header-popup className={`absolute right-0 top-full z-[210] mt-2 w-52 origin-top-right overflow-hidden ${uiSurfaces.popoverEnter} ${popupSurface}`}>
                      <div data-header-popup-section className={`border-b px-4 py-3 ${popupSection}`}>
                        <p className={`truncate text-[length:var(--type-body)] font-medium ${headerPrimaryText}`}>{name}</p>
                        <p className={`mt-0.5 truncate text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>{session.user.email}</p>
                      </div>
                      <div data-header-popup-body className="py-1">
                        <Link href="/account/orders" onClick={() => setShowUserMenu(false)} className={`flex items-center gap-2.5 px-4 py-2.5 text-[length:var(--type-body)] transition-colors ${popupItem}`}>
                          <Package className={`h-4 w-4 ${headerMutedText}`} /> 我的订单
                        </Link>
                        <Link href="/account" onClick={() => setShowUserMenu(false)} className={`flex items-center gap-2.5 px-4 py-2.5 text-[length:var(--type-body)] transition-colors ${popupItem}`}>
                          <User className={`h-4 w-4 ${headerMutedText}`} /> 我的账户
                        </Link>
                        {role === 'admin' && (
                          <Link href="/admin" onClick={() => setShowUserMenu(false)} className={`flex items-center gap-2.5 px-4 py-2.5 text-[length:var(--type-body)] font-medium transition-colors ${popupItem}`}>
                            <Shield className={`h-4 w-4 ${headerMutedText}`} /> 管理后台
                          </Link>
                        )}
                        <div className="dv-destructive-divider mx-4" aria-hidden="true" />
                        <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className={`flex w-full items-center justify-start gap-2.5 px-4 py-2.5 text-left !text-[length:var(--type-button)] transition-colors ${uiSurfaces.buttonDanger} !min-h-0 !justify-start !border-0 !bg-transparent !px-4 !py-2.5 !shadow-none hover:!bg-[var(--brand-color-error-bg)]`}>
                          <LogOut aria-hidden="true" className="h-4 w-4 text-[var(--brand-color-error-text)]" /> 退出登录
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Link href="/login" className={`text-[length:var(--type-body)] font-medium transition-colors ${headerInteractiveText} ${headerInteractiveHover} ${uiSurfaces.focusRing}`}>登录</Link>
                  <Link href="/register" className={`${uiSurfaces.buttonPrimary} !min-h-0 h-9 px-4 text-[length:var(--type-body)]`}>注册</Link>
                </div>
              )}

              {!isAdmin && (
                <button
                  onClick={handleQuickOrderClick}
                  className={`${uiSurfaces.buttonSecondary} !min-h-0 h-9 px-3 text-[length:var(--type-body)]`}
                >
                  <Plus size={15} /> 快速下单
                </button>
              )}

              <CartPopover />
            </div>
          </div>

          {showNav && (
            <DesktopSiteNavigation
              activeNavId={activeNavId}
              onActiveNavChange={changeActiveNav}
              onQuickOrder={handleQuickOrderClick}
            />
          )}
        </div>
      </header>

      <MobileSiteMenu
        key={mobileSiteMenuOpen ? 'open' : 'closed'}
        isOpen={mobileSiteMenuOpen}
        onClose={() => setMobileSiteMenuOpen(false)}
        onQuickOrder={handleQuickOrderClick}
      />

      {/* 文档流占位：实测 header 高度 + 额外间距，避免内容顶住页头 */}
      <div
        aria-hidden
        data-site-header-spacer="true"
        className="shrink-0 w-full pointer-events-none"
        style={{ height: 'calc(var(--site-header-height) + var(--site-header-gap))' }}
      />

      {showQuickOrderModal && (
        <QuickOrderModal onClose={() => setShowQuickOrderModal(false)} />
      )}
    </>
  );
}
