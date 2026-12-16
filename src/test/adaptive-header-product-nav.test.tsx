import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdaptiveHeader from '@/components/AdaptiveHeader';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null }),
  signOut: vi.fn(),
}));

vi.mock('@/components/ThemeProvider', () => ({
  useTheme: () => ({ theme: 'light', mounted: true, toggleTheme: vi.fn() }),
}));

vi.mock('@/context/CustomerNotificationsContext', () => ({
  useCustomerNotifications: () => ({ unreadTotal: 0, recentUnread: [], bellPulse: false }),
}));

vi.mock('@/components/CartPopover', () => ({ default: () => <div data-testid="cart-popover" /> }));
vi.mock('@/components/QuickOrderModal', () => ({ default: () => null }));
vi.mock('@/components/HeaderSearchField', () => ({ default: () => <div data-testid="header-search" /> }));
vi.mock('@/components/UserAvatar', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileSiteMenu', () => ({ default: () => null }));

const sampleCategories = [
  {
    name: '细胞生物试剂',
    sub: [
      { name: '通用培养试剂', child: ['平衡盐缓冲液', '基础培养基'] },
      { name: '辅助添加剂' },
    ],
  },
];

function Harness() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoverL2Open, setHoverL2Open] = useState(false);

  return (
    <div>
      <button type="button">页面外部区域</button>
      <AdaptiveHeader
        showNav={false}
        showProductNav
        productCategories={sampleCategories}
        l1Index={0}
        l2Index={0}
        l3Type="平衡盐缓冲液"
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
        hoverL2Open={hoverL2Open}
        onHoverL2OpenChange={setHoverL2Open}
      />
    </div>
  );
}

describe('AdaptiveHeader product breadcrumb navigation', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it('keeps only the top header theme toggle and omits duplicate toggle in #products-nav', () => {
    render(<Harness />);

    const productsNav = document.getElementById('products-nav');
    expect(productsNav).not.toBeNull();
    expect(productsNav?.querySelectorAll('button[title*="模式"]').length).toBe(0);

    const themeButtons = screen.getAllByRole('button', { name: /浅色模式/ });
    expect(themeButtons.length).toBeGreaterThanOrEqual(1);
    expect(themeButtons.every((button) => !productsNav?.contains(button))).toBe(true);
  });

  it('does not auto-open L2 submenu before pointer movement and closes cleanly on Escape, outside click, and submenu click', () => {
    render(<Harness />);

    const productsNav = document.getElementById('products-nav')!;
    const l1Link = screen.getByRole('link', { name: '细胞生物试剂' });
    const l1Container = l1Link.parentElement!;
    const submenu = productsNav.querySelector('[data-nav-submenu]')!;

    expect(submenu).toHaveAttribute('data-nav-open', 'false');

    // Immediate mouseEnter right after navigation/mount without pointer movement is ignored.
    fireEvent.mouseEnter(l1Container);
    expect(submenu).toHaveAttribute('data-nav-open', 'false');

    // After pointer movement, hovering opens the L2 submenu.
    fireEvent.pointerMove(window);
    fireEvent.mouseEnter(l1Container);
    expect(submenu).toHaveAttribute('data-nav-open', 'true');

    // Pressing Escape closes the open breadcrumb submenu.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(submenu).toHaveAttribute('data-nav-open', 'false');

    // Reopen and close via clicking outside #products-nav.
    fireEvent.mouseEnter(l1Container);
    expect(submenu).toHaveAttribute('data-nav-open', 'true');
    fireEvent.mouseDown(screen.getByRole('button', { name: '页面外部区域' }));
    expect(submenu).toHaveAttribute('data-nav-open', 'false');

    // Reopen and close when selecting a submenu option.
    fireEvent.mouseEnter(l1Container);
    expect(submenu).toHaveAttribute('data-nav-open', 'true');
    fireEvent.click(screen.getByRole('button', { name: /通用培养试剂/ }));
    expect(submenu).toHaveAttribute('data-nav-open', 'false');
  });
});
