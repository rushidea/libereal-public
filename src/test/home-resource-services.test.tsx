import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HomeResourceServices from '@/components/home/HomeResourceServices';
import { protocolSummaries } from '@/data/protocols-summary';
import { getUniquePublicTools } from '@/lib/public-tools';

const expectedToolCount = getUniquePublicTools().length;
const expectedProtocolPages = Math.ceil(protocolSummaries.length / 4);
const expectedToolPages = Math.ceil(expectedToolCount / 4);

function mockMatchMedia({ reduced = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null,
  }));
}

describe('HomeResourceServices', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('renders the asymmetric bento layout with real counts and support quick links', () => {
    mockMatchMedia();
    const { container } = render(<HomeResourceServices />);

    expect(screen.getByRole('heading', { name: '资源与服务' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '实验方法' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '公共分析工具' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '技术支持' })).toBeInTheDocument();

    expect(screen.getByText(`${protocolSummaries.length} 篇指南`)).toBeInTheDocument();
    expect(screen.getByText(`${expectedToolCount} 个开源/免费工具`)).toBeInTheDocument();
    expect(screen.getByText('4 项站内在线工具')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /计算工具/ })).toHaveAttribute('href', '/support?tab=calculators');
    expect(screen.getByRole('link', { name: /荧光光谱/ })).toHaveAttribute('href', '/support?tab=spectra');
    expect(screen.getByRole('link', { name: /缓冲液配制/ })).toHaveAttribute('href', '/support?tab=buffers');
    expect(screen.getByRole('link', { name: /CD 分子（HLDA）查询/ })).toHaveAttribute('href', '/support?tab=cd-markers');

    const toolsCard = screen.getByRole('heading', { name: '公共分析工具' }).closest('[data-nosnippet]');
    expect(toolsCard).not.toBeNull();
    expect(container.querySelectorAll('[data-nosnippet]')).toHaveLength(1);
  });

  it('renders all 6 pixel-aligned day and night webp banners with dark crossfade classes', () => {
    mockMatchMedia();
    const { container } = render(<HomeResourceServices />);
    const images = Array.from(container.querySelectorAll('img'));
    const decodedSrcs = images.map((img) => decodeURIComponent(img.getAttribute('src') ?? ''));

    const expectedPairs = [
      {
        day: '/images/home/resource-methods-wide-day.webp',
        night: '/images/home/resource-methods-wide-night.webp',
      },
      {
        day: '/images/home/resource-tools-wide-day.webp',
        night: '/images/home/resource-tools-wide-night.webp',
      },
      {
        day: '/images/home/resource-support-wide-day.webp',
        night: '/images/home/resource-support-wide-night.webp',
      },
    ];

    expect(images).toHaveLength(6);
    for (const pair of expectedPairs) {
      const dayImg = images.find((_, idx) => decodedSrcs[idx].includes(pair.day));
      const nightImg = images.find((_, idx) => decodedSrcs[idx].includes(pair.night));
      expect(dayImg).toBeDefined();
      expect(nightImg).toBeDefined();
      expect(nightImg).toHaveAttribute('aria-hidden', 'true');
      expect(nightImg).toHaveClass('opacity-0', 'dark:opacity-100');
    }
  });

  it('auto-advances protocols and tools on staggered timers with manual pagination reset', () => {
    vi.useFakeTimers();
    mockMatchMedia();
    render(<HomeResourceServices />);

    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(`1 / ${expectedToolPages}`)).toBeInTheDocument();
    expect(screen.getByTestId('protocols-auto-progress')).toHaveAttribute('data-running', 'true');
    expect(screen.getByTestId('tools-auto-progress')).toHaveAttribute('data-running', 'true');

    // Protocols advance at 6500ms while tools stays on page 1 (8200ms stagger)
    act(() => {
      vi.advanceTimersByTime(6_500);
    });
    expect(screen.getByText(`2 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(`1 / ${expectedToolPages}`)).toBeInTheDocument();

    // Tools advance 1700ms later (at 8200ms total)
    act(() => {
      vi.advanceTimersByTime(1_700);
    });
    expect(screen.getByText(`2 / ${expectedToolPages}`)).toBeInTheDocument();

    // Manual pagination resets timer cleanly & wraps around
    fireEvent.click(screen.getByRole('button', { name: '上一组实验方法' }));
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(protocolSummaries[0].title)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2_500);
    });
    expect(screen.getByText(`2 / ${expectedProtocolPages}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一组实验方法' }));
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '上一组实验方法' }));
    expect(screen.getByText(`${expectedProtocolPages} / ${expectedProtocolPages}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一组公共工具' }));
    expect(screen.getByText('Antibodypedia')).toBeInTheDocument();
    expect(screen.queryByText('QuPath')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下一组公共工具' }));
    expect(screen.getByText('QuPath')).toBeInTheDocument();
  });

  it('pauses auto-advance on card hover, explicit pause button, off-screen state, and reduced motion', () => {
    vi.useFakeTimers();
    mockMatchMedia();

    const observerCallbacks: Array<
      (entries: IntersectionObserverEntry[], observer: IntersectionObserver) => void
    > = [];
    class MockIntersectionObserver {
      constructor(cb: (entries: IntersectionObserverEntry[], observer: IntersectionObserver) => void) {
        observerCallbacks.push(cb);
      }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
      root = null;
      rootMargin = '';
      thresholds = [];
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    render(<HomeResourceServices />);

    const protocolsHeading = screen.getByRole('heading', { name: '实验方法' });
    const protocolsCard = protocolsHeading.closest('.rounded-xl') as HTMLElement;
    expect(protocolsCard).not.toBeNull();

    // Hover pauses protocols while tools continues advancing
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    fireEvent.mouseEnter(protocolsCard);
    expect(screen.getByTestId('protocols-auto-progress')).toHaveAttribute('data-running', 'false');

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(`2 / ${expectedToolPages}`)).toBeInTheDocument();

    // Leaving resumes remaining 4500ms on protocols
    fireEvent.mouseLeave(protocolsCard);
    expect(screen.getByTestId('protocols-auto-progress')).toHaveAttribute('data-running', 'true');
    act(() => {
      vi.advanceTimersByTime(4_500);
    });
    expect(screen.getByText(`2 / ${expectedProtocolPages}`)).toBeInTheDocument();

    // Explicit Pause/Play button hides progress bar and freezes page until resumed
    const pauseProtocolsBtn = screen.getByRole('button', { name: '暂停自动切换实验方法' });
    fireEvent.click(pauseProtocolsBtn);
    expect(screen.queryByTestId('protocols-auto-progress')).toBeNull();
    const resumeProtocolsBtn = screen.getByRole('button', { name: '继续自动切换实验方法' });
    expect(resumeProtocolsBtn).toHaveAttribute('aria-pressed', 'true');

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByText(`2 / ${expectedProtocolPages}`)).toBeInTheDocument();

    fireEvent.click(resumeProtocolsBtn);
    expect(screen.getByTestId('protocols-auto-progress')).toHaveAttribute('data-running', 'true');

    // Off-screen state via IntersectionObserver pauses both cards
    expect(observerCallbacks).toHaveLength(2);
    act(() => {
      for (const cb of observerCallbacks) {
        cb([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
      }
    });
    expect(screen.getByTestId('protocols-auto-progress')).toHaveAttribute('data-running', 'false');
    expect(screen.getByTestId('tools-auto-progress')).toHaveAttribute('data-running', 'false');

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByText(`2 / ${expectedProtocolPages}`)).toBeInTheDocument();

    // prefers-reduced-motion disables auto-advance and hides progress bars completely
    cleanup();
    mockMatchMedia({ reduced: true });
    render(<HomeResourceServices />);
    expect(screen.queryByTestId('protocols-auto-progress')).toBeNull();
    expect(screen.queryByTestId('tools-auto-progress')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(`1 / ${expectedToolPages}`)).toBeInTheDocument();
  });

  it('supports synchronized compact category tabs on both 实验方法 and 公共分析工具 cards', () => {
    mockMatchMedia();
    const { container } = render(<HomeResourceServices />);

    const protocolTabs = screen.getByRole('tablist', { name: '筛选实验方法分类' });
    const toolTabs = screen.getByRole('tablist', { name: '筛选公共工具分类' });
    expect(protocolTabs).toBeInTheDocument();
    expect(toolTabs).toBeInTheDocument();

    const molecularTab = screen.getByRole('tab', { name: '分子与基因' });
    fireEvent.click(molecularTab);
    expect(molecularTab).toHaveAttribute('aria-selected', 'true');

    const cellFlowTools = getUniquePublicTools().filter((tool) => tool.groupId === 'cell-flow');
    expect(cellFlowTools.length).toBeGreaterThan(0);

    const cellFlowTab = screen.getByRole('tab', { name: '细胞流式' });
    fireEvent.click(cellFlowTab);
    expect(cellFlowTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '图像空间' })).toBeInTheDocument();
    expect(screen.getByText(`${cellFlowTools.length} 个开源/免费工具`)).toBeInTheDocument();
    expect(screen.getByText(cellFlowTools[0].label)).toBeInTheDocument();

    // Ensure non-empty unique count matches 99 and ko-fi is excluded globally
    expect(expectedToolCount).toBe(99);
    expect(container.querySelectorAll('a[href*="ko-fi.com"]')).toHaveLength(0);
  });
});
