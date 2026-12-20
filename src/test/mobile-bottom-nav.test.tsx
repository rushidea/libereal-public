import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { uiSurfaces } from '@/lib/ui-surfaces';

const navigationState = vi.hoisted(() => ({
  pathname: '/',
  sessionStatus: 'unauthenticated' as 'authenticated' | 'unauthenticated' | 'loading',
  totalItems: 3,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationState.pathname,
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: navigationState.sessionStatus, data: null }),
  signOut: vi.fn(),
}));

vi.mock('@/context/CartContext', () => ({
  getCartItemKey: (item: { product?: { id?: string } }) => item.product?.id ?? 'item',
  useCart: () => ({
    items: [],
    totalItems: navigationState.totalItems,
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    promotionPreference: 'auto',
    promotionViewerKey: 'guest',
    promotionIdentityReady: true,
    promotionIdentityError: false,
    promotionQuoteGeneration: 1,
  }),
}));

function setScrollMetrics({
  scrollY,
  innerHeight = 844,
  scrollHeight = 2000,
}: {
  scrollY: number;
  innerHeight?: number;
  scrollHeight?: number;
}) {
  Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true, writable: true });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: scrollHeight, configurable: true, writable: true });
}

describe('MobileBottomNav floating glass capsule', () => {
  beforeEach(() => {
    navigationState.pathname = '/';
    navigationState.sessionStatus = 'unauthenticated';
    navigationState.totalItems = 3;
    setScrollMetrics({ scrollY: 0 });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders 4 items with active state styling and tabular cart badge', () => {
    navigationState.pathname = '/products';
    const { rerender } = render(<MobileBottomNav />);

    const nav = screen.getByRole('navigation', { name: '移动端主导航' });
    expect(nav).toHaveClass(uiSurfaces.mobileNav);
    expect(nav).toHaveAttribute('data-hidden', 'false');
    expect(nav).not.toHaveAttribute('aria-hidden');

    const productBtn = within(nav).getByRole('button', { name: '产品' });
    const supportBtn = within(nav).getByRole('button', { name: '工具' });
    const accountLink = within(nav).getByRole('link', { name: '账户' });
    const cartBtn = within(nav).getByRole('button', { name: '购物车' });

    expect(productBtn).toHaveClass(uiSurfaces.mobileNavItemActive);
    expect(supportBtn).not.toHaveClass(uiSurfaces.mobileNavItemActive);
    expect(accountLink).not.toHaveAttribute('aria-current');
    expect(cartBtn).not.toHaveClass(uiSurfaces.mobileNavItemActive);

    const badge = within(cartBtn).getByText('3');
    expect(badge).toHaveClass('tabular-nums');

    navigationState.pathname = '/cart';
    rerender(<MobileBottomNav />);
    expect(within(nav).getByRole('button', { name: '购物车' })).toHaveClass(uiSurfaces.mobileNavItemActive);
    expect(within(nav).getByRole('button', { name: '产品' })).not.toHaveClass(uiSurfaces.mobileNavItemActive);

    navigationState.pathname = '/login';
    rerender(<MobileBottomNav />);
    expect(within(nav).getByRole('link', { name: '账户' })).toHaveAttribute('aria-current', 'page');
  });

  it('hides smoothly on scroll down and reveals on scroll up or near bottom', () => {
    render(<MobileBottomNav />);
    const nav = screen.getByRole('navigation', { name: '移动端主导航' });
    expect(nav).toHaveAttribute('data-hidden', 'false');

    act(() => {
      setScrollMetrics({ scrollY: 240 });
      fireEvent.scroll(window);
    });
    expect(nav).toHaveAttribute('data-hidden', 'true');
    expect(nav).toHaveAttribute('aria-hidden', 'true');

    act(() => {
      setScrollMetrics({ scrollY: 180 });
      fireEvent.scroll(window);
    });
    expect(nav).toHaveAttribute('data-hidden', 'false');
    expect(nav).not.toHaveAttribute('aria-hidden');

    act(() => {
      setScrollMetrics({ scrollY: 500 });
      fireEvent.scroll(window);
    });
    expect(nav).toHaveAttribute('data-hidden', 'true');

    act(() => {
      setScrollMetrics({ scrollY: 1120, innerHeight: 844, scrollHeight: 2000 });
      fireEvent.scroll(window);
    });
    expect(nav).toHaveAttribute('data-hidden', 'false');
    expect(nav).not.toHaveAttribute('aria-hidden');
  });

  it('keeps floating glass, dark mode, desktop guard, and accessibility CSS contracts in globals.css', () => {
    const globalsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
    const reserveCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/design-vocabulary-reserve.css'), 'utf8');

    expect(globalsCss).toContain('.libereal-mobile-nav');
    expect(globalsCss).toContain('border-radius: 9999px;');
    expect(globalsCss).toContain('backdrop-filter: blur(22px) saturate(180%);');
    expect(globalsCss).toContain('.libereal-mobile-nav[data-hidden="true"]');
    expect(globalsCss).toContain('html.dark .libereal-mobile-nav');
    expect(globalsCss).toContain('@media (min-width: 1024px)');
    expect(globalsCss).toContain('@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))');
    expect(globalsCss).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(globalsCss).toContain('@media (prefers-contrast: more)');
    expect(globalsCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(globalsCss).toContain('html[data-theme-transition] .libereal-mobile-nav');

    // Option B (1+2+3+4) aligned chrome & elevated glass surfaces
    expect(globalsCss).toContain('header[data-fixed-header="true"]');
    expect(globalsCss).toContain('backdrop-filter: blur(18px) saturate(180%);');
    expect(globalsCss).toContain('.libereal-mobile-bottom-sheet');
    expect(globalsCss).toContain('border-top-left-radius: 20px;');
    expect(globalsCss).toContain('backdrop-filter: blur(22px) saturate(165%);');
    expect(globalsCss).toContain('.libereal-mobile-top-popup');
    expect(globalsCss).toContain('border-radius: 18px;');
    expect(globalsCss).toContain('backdrop-filter: blur(22px) saturate(175%);');
    expect(globalsCss).toContain('.libereal-floating-toast');
    expect(globalsCss).toContain('.libereal-floating-batch-bar');
    expect(globalsCss).toContain('html[data-theme-transition] .libereal-mobile-bottom-sheet');
    expect(globalsCss).toContain('html[data-theme-transition] .libereal-mobile-top-popup');

    expect(reserveCss).toContain('.dv-undo-toast');
    expect(reserveCss).toContain('backdrop-filter: blur(18px) saturate(170%);');
    expect(reserveCss).toContain('prefers-reduced-transparency: reduce');
  });
});
