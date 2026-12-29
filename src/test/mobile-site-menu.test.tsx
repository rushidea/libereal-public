import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MobileSiteMenu from '@/components/mobile/MobileSiteMenu';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { PROTOCOL_DISCIPLINE_GROUPS } from '@/data/protocol-taxonomy';

vi.mock('@/components/mobile/BottomPopup', () => ({
  default: ({ isOpen, placement, children }: { isOpen: boolean; placement?: string; children: ReactNode }) => (
    isOpen ? <div data-testid="mobile-site-menu-popup" data-placement={placement}>{children}</div> : null
  ),
}));

describe('MobileSiteMenu', () => {
  afterEach(() => cleanup());

  it('renders from the top-left popup placement', () => {
    render(<MobileSiteMenu isOpen onClose={vi.fn()} onQuickOrder={vi.fn()} />);

    expect(screen.getByTestId('mobile-site-menu-popup')).toHaveAttribute('data-placement', 'top-left');
  });

  it('expands from the label and navigates from the right arrow', () => {
    render(<MobileSiteMenu isOpen onClose={vi.fn()} onQuickOrder={vi.fn()} />);

    expect(screen.getByRole('link', { name: '前往研究工具' })).toHaveAttribute('href', '/research-tools');
    fireEvent.click(screen.getByRole('button', { name: '研究工具' }));

    expect(screen.getByRole('button', { name: '公共工具与分析软件' })).toBeInTheDocument();
  });

  it('closes the menu when the right arrow link is clicked', () => {
    const onClose = vi.fn();
    render(<MobileSiteMenu isOpen onClose={onClose} onQuickOrder={vi.fn()} />);

    fireEvent.click(screen.getByRole('link', { name: '前往研究工具' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('uses the same interaction for nested links with children', () => {
    render(<MobileSiteMenu isOpen onClose={vi.fn()} onQuickOrder={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '研究工具' }));

    const publicTools = screen.getByRole('button', { name: '公共工具与分析软件' });
    fireEvent.click(publicTools);

    expect(screen.getByText('抗体验证与免疫资源')).toBeInTheDocument();
    expect(screen.getByText('实验计算与科研效率')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往公共工具与分析软件' })).toHaveAttribute('href', '/public-tools');
  });

  it('expands protocol groups and buffer categories under 资源中心', () => {
    render(<MobileSiteMenu isOpen onClose={vi.fn()} onQuickOrder={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '资源中心' }));

    expect(screen.getByRole('link', { name: '前往标准实验方法' })).toHaveAttribute('href', '/protocols');
    fireEvent.click(screen.getByRole('button', { name: '标准实验方法' }));
    for (const group of PROTOCOL_DISCIPLINE_GROUPS) {
      expect(screen.getByRole('button', { name: group.label })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: `前往${group.label}` })).toHaveAttribute(
        'href',
        `/protocols?group=${encodeURIComponent(group.id)}`,
      );
    }

    const firstGroup = PROTOCOL_DISCIPLINE_GROUPS[0];
    fireEvent.click(screen.getByRole('button', { name: firstGroup.label }));
    const protocolSubmenu = document.getElementById(`mobile-submenu-protocol-group-${firstGroup.id}`);
    expect(protocolSubmenu).not.toBeNull();
    const protocolScoped = within(protocolSubmenu as HTMLElement);
    for (const category of firstGroup.categories) {
      expect(protocolScoped.getByRole('link', { name: category })).toHaveAttribute(
        'href',
        `/protocols?group=${encodeURIComponent(firstGroup.id)}&category=${encodeURIComponent(category)}`,
      );
    }

    expect(screen.getByRole('link', { name: '前往缓冲液配制' })).toHaveAttribute('href', '/protocols?tab=buffers');
    fireEvent.click(screen.getByRole('button', { name: '缓冲液配制' }));
    const bufferSubmenu = document.getElementById('mobile-submenu-buffers');
    expect(bufferSubmenu).not.toBeNull();
    const bufferScoped = within(bufferSubmenu as HTMLElement);
    for (const category of BUFFER_CATEGORY_ORDER) {
      expect(bufferScoped.getByRole('link', { name: category })).toHaveAttribute(
        'href',
        `/protocols?tab=buffers&category=${encodeURIComponent(category)}`,
      );
    }
  });

  it('links to all three product groups and expands them separately', () => {
    render(<MobileSiteMenu isOpen onClose={vi.fn()} onQuickOrder={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '产品中心' }));

    expect(screen.getByRole('link', { name: '产品目录' })).toHaveAttribute('href', '/products');
    expect(screen.getByRole('link', { name: '品牌中心' })).toHaveAttribute('href', '/brands');
    expect(screen.getByRole('link', { name: '促销产品' })).toHaveAttribute('href', '/promotions');
    fireEvent.click(screen.getByRole('button', { name: '展开促销产品' }));
    expect(screen.getByRole('button', { name: '收起促销产品' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: '收起促销产品' }));
    expect(screen.getByRole('button', { name: '展开促销产品' })).toHaveAttribute('aria-expanded', 'false');
  });
});
